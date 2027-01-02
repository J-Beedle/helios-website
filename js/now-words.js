/* What the present says in words (app.html?t=now): the sentence, the quiet lines, the card of a place, the strip of time and the
 * opened parts. Numbers in, plain text out: no drawing, no markup, no request, no clock of its own. tools/conditions_check.js
 * holds every text against the numbers it stands for.
 *
 * The state m is js/now-state.js's. The view v is { south: the globe shows the southern side, forecast: what js/now-light.js knows
 * of OVATION's forecast ({ at, obs, reach }) or null, had: a forecast came, but it is too old, away: another view than the globe is
 * in front, far: one that is not of the Earth }. clock(ms) is the reader's own clock ("03:06"), "" where that is UTC; clock(ms, true)
 * has the day with it where it is another one than in UTC ("Dec 25 16:25").
 *
 * Kept to throughout:
 *   - One fact a sentence. Measured, estimated, forecast and modeled are told apart in the words.
 *   - The aurora "may be seen": the rule (js/aurora-now.js) speaks of a clear dark sky, and cloud is not in it. For a chosen place the cloud forecast is said beside it.
 *   - What nobody has answered is not claimed, and never looks like "nothing happens".
 *   - What was measured, read or updated says UTC. What is coming (a forecast's hour, the end of a warning, a change on its way from L1, a CME) stands on the reader's own clock with its zone's
 *     letters, and its hour in UTC in the line's title or in the opened part. m.own is that clock where it is given ({ zone, h12 }), else it is the browser's. Where it goes by UTC, or a browser
 *     does not tell, all of it is in UTC. NOAA's days (a watch's, its outlook's) are days in UTC. NOAA's Kp stands for three hours, and those hours are named.
 *   - A CME has its day. The hour stands only where "give or take 12 hours" (15 before its first model run) stands beside it.
 *
 * In a text, "_z" and "_E" after a letter are subscripts, as in the app: B_z, R_E. A value is a list of parts, each a text or
 * a level of NOAA's scales { scale: "G", level: 3 }, which the page draws as a pill in NOAA's color.
 */
(function (root) {
  "use strict";
  const R = root.NowRules || require("./now-rules.js"), A = root.AURORA_NOW || require("./aurora-now.js");
  const MIN = 60e3, H = 3600e3, DAY = 24 * H;
  const { hm, day, when, upper, thousands, minus, kpLabel, kpG, kpWord, WORD } = R;
  /** "05:42 UTC", kept on one line. */
  const utc = (ms) => `${hm(ms)}\u00a0UTC`;
  /** A signed number as it stands beside B_z: "+3", "−25", "0". */
  const signed = (x) => (isFinite(x) ? R.signed(x, 0) : "—");
  const whole = (x) => (isFinite(x) ? String(Math.round(x)) : "—");
  const side = (lat) => (lat < 0 ? "S" : "N");
  /** How long ago: "3 min", "5 h 32 min". */
  const ago = (ms) => { const n = Math.max(0, Math.round(ms / MIN)); return n < 90 ? `${n} min` : `${Math.floor(n / 60)} h ${String(n % 60).padStart(2, "0")} min`; };
  const FORECAST_OLD = 45 * MIN;                               // OVATION comes every five minutes
  const old = (m, g) => !!g && m.t - g.obs > FORECAST_OLD;
  /** NOAA's Kp and the hours it stands for: "Kp 4− from 21 to 00 UTC", "Kp 5 so far since 18 UTC" while they run, "estimated" where NOAA has
   *  not listed the ended hours yet. run: the running hours' own { t, k }, said too where the full ones before them stand higher. */
  function kpHours(q, run = null) {
    if (q.so) return `Kp ${kpLabel(q.kp)} so far since ${hm(q.from).slice(0, 2)}\u00a0UTC`;
    return `Kp ${kpLabel(q.kp)} from ${R.hours(q.from)}${q.by === "estimate" ? " (estimated)" : ""}${run && run.t === q.to ? `, ${kpLabel(run.k)} so far since` : ""}`;
  }
  /** "a" or "an" before a whole number: an 8, an 11, an 18, an 80. */
  const an = (n) => (/^(8|11$|18$)/.test(String(n)) ? "an" : "a");
  /** A word of the state in the middle of a sentence: "active", but "Kp" and "NOAA" keep their capitals. */
  const lower = (s) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

  // ───────────────────────── the sentence ─────────────────────────
  /** What the forecast gives for the side of the globe in front, or null: { low, top, any } (js/aurora-now.js, reach). */
  const reachOf = (v) => (v.forecast ? v.forecast.reach[v.south ? -1 : 1] : null);
  /** The present in one sentence for its state and one for the aurora. The first that fits is used.
   *  waited: ms since the page was opened. v.away: another view than the globe is in front, so nothing is said of what the globe shows.
   *  v.far: beside the Sun or a planet the sentence says whose state it is. */
  function sentence(m, v, waited = Infinity) {
    const s = stateNow(m, v, waited);
    return v.far && !m.asking && !m.silent ? `At Earth: ${lower(s)}` : s;
  }
  function stateNow(m, v, waited) {
    const drawn = v.away ? "" : " The globe shows the night side and a typical oval.", r = reachOf(v);
    if (m.asking) return waited < 8000 ? "Asking NOAA for the present." : `NOAA has not answered yet.${drawn}`;
    if (m.silent) return `NOAA does not answer.${drawn}`;
    const seen = r && r.low !== null && !old(m, v.forecast) ? `The aurora may be seen as far ${v.south ? "north" : "south"} as ${A.degree(r.low)}° ${v.south ? "S" : "N"}.` : "";
    // a level of NOAA's scales leads; flares do nothing for the aurora
    const st = R.state({ kp: m.kp, G: m.G || null, S: m.S, R: m.R, answered: true });
    if (st.level) return [`${[st.head, ...st.same].join(" and ")}.`, st.kind === "R" ? "" : seen].filter(Boolean).join(" ");
    const word = isFinite(m.kp) ? `${st.head}.` : m.kpLast ? R.kpOld(m.kpLast, m.t) : m.kpWait ? "Asking NOAA for Kp." : "NOAA's Kp does not answer.";
    // else what is on its way from L1
    if (m.front) {
      const f = m.front, south = f.bz <= -5;
      if (f.kind === "turn" && again(m)) return `${word} The magnetic field turns south again about ${dueAt(m, f.arr)} and may brighten the aurora.`;
      const what = f.kind === "turn" ? "A southward magnetic field" : south ? "Faster wind with a southward field" : "Faster wind";
      return `${word} ${what} reaches Earth about ${dueAt(m, f.arr)}${south ? " and may brighten the aurora" : ""}.`;
    }
    // no line: the aurora is too faint for one, or it stands where the sky is not dark. An old forecast says nothing of now
    if (old(m, v.forecast)) return word;
    const lit = r && r.top.p < A.AURORA_AT && r.any.p >= A.AURORA_AT;
    return `${word} ${seen || (!r ? "" : lit ? "The aurora is in daylight." : r.top.p >= DIM ? "The aurora is faint." : `The aurora is faint and stays far ${v.south ? "south" : "north"}.`)}`.trim();
  }
  /** Percent, where it is dark: from here on a faint aurora is not said to stay in the far north. */
  const DIM = 10;
  /** Percent: less than this is a stray value of OVATION's grid, and no aurora. */
  const SOME = 3;
  /** Whether a southward turn on its way finds the field at Earth southward already. */
  const again = (m) => !!m.wind && m.wind.bz <= -2;
  /** The sentence for another time of the strip. kp: { kp, what } of that time, or null. m: { t: the present, own }: a time that is still to come stands on the reader's own clock. (The strip's flag has both.) */
  function sentenceAt(ms, kp, v = {}, m = {}) {
    const at = `${upper(shownTime(ms, m.t, m.own))}.`;
    if (!kp) return `${at} Kp is not known for this time.`;
    const said = `${kpWord(kp.kp)}${kp.what === "forecast" ? " in NOAA's forecast" : ""}, Kp ${kpLabel(kp.kp)}${kp.what === "estimated" ? " (estimated)" : ""}.`;
    return `${at} ${v.far ? `At Earth: ${said}` : upper(said)}`;
  }

  // ───────────────────────── the quiet lines ─────────────────────────
  /** A dash while a feed is asked for (the sentence says so, once), and that it does not answer. */
  const WAIT = "–", waiting = (m, feed) => (m.asked(feed) ? WAIT : "no answer");
  const FILE = { field: "NOAA's file of the field", aurora: "NOAA's aurora forecast", rtsw: "NOAA's wind from L1", kpFc: "NOAA's Kp forecast", kp: "NOAA's Kp", xray: "NOAA's X-rays from GOES", prot: "NOAA's protons from GOES", dst: "NOAA's copy of Kyoto's Dst", scales: "NOAA's scales and chances", regions: "NOAA's list of active regions" };
  const atTime = (s) => s.replace(/^(?=\d)/, "at ");   // "at 8:15 PM AKST", and "tomorrow 12:15 AM EST" without it
  /** A coming time in a line: on the reader's own clock. Once it has passed (an old forecast's hour), as u has it. */
  const dueAt = (m, t, u = utc(t)) => (t > m.t ? soonTime(t, m.t, m.own) : u);
  /** Under it: which file is not there, once that takes long, and when it is asked for again (js/now-state.js, lack). */
  function lacking(m, feed) {
    const q = m.lack ? m.lack(feed) : null;
    return !q ? "" : q.late ? `waiting for ${FILE[feed]}` : `${FILE[feed]} did not come. ${q.next - m.t > MIN ? `Asked again ${atTime(dueAt(m, q.next))}` : "Asking again"}`;
  }
  /** The title of a line that names a coming time: the same in UTC. None where the line has it in UTC itself. */
  const inTitle = (m, ...a) => { const s = a.filter(Boolean).join(". "); return s && !byUTC(m) ? { title: s } : {}; };
  /** Whether the reader's clock goes by UTC, for all of the days that the page speaks of. */
  const byUTC = (m) => { const c = ownClock(m.own); return asUTC(c, m.t) && asUTC(c, m.t + 5 * DAY); };
  /** A line whose file is not there: it keeps the room of the words that come (wait: js/now-globe.js). */
  const awaited = (m, feed, more = "") => ({ value: [waiting(m, feed)], small: [lacking(m, feed), more].filter(Boolean).join(". "), wait: true, ...againAt(m, feed) });
  const againAt = (m, feed) => { const q = m.lack ? m.lack(feed) : null; return q && q.next - m.t > MIN ? inTitle(m, `Asked again at ${utc(q.next)}`) : {}; };
  function auroraLine(m, v, said) {
    const g = v.forecast, r = reachOf(v);
    if (!g) {
      const oval = v.away || (!v.had && m.asked("aurora")) ? "" : lacking(m, "aurora") ? "The typical oval is drawn" : "the typical oval is drawn";
      return v.had ? { value: ["forecast is old"], small: oval } : awaited(m, "aurora", oval);
    }
    // the highest chance where it is dark; else the highest there is, which then stands in daylight
    const lit = r.top.p < SOME, top = lit ? r.any : r.top, no = top.p < SOME, town = !no ? A.townNear(top.lat, top.lon, 500) : null;
    const where = no ? "" : town ? `near ${town.name}` : `near ${Math.abs(top.lat)}° ${side(top.lat)}, ${Math.abs(Math.round(top.lon))}° ${top.lon < 0 ? "W" : "E"}`;
    const late = old(m, g);
    const dark = !lit && r.any.p - top.p >= 5 ? ", in the dark" : "";   // (a higher chance stands in daylight)
    const small = [where && `${where}${dark}.`, r.low !== null && !late && !/as far/.test(said) ? `In sight from ${A.degree(r.low)}° ${v.south ? "S" : "N"}.` : "", `${late ? "Old forecast, for" : "Forecast for"} ${dueAt(m, g.at)}`];
    return { value: [no ? "none forecast" : lit ? "only in daylight" : `up to ${top.p}\u00a0% chance overhead`], small: small.filter(Boolean).join(" "), warn: late, ...inTitle(m, g.at > m.t && `Forecast for ${utc(g.at)}, from the wind measured at ${utc(g.obs)}`) };
  }
  function windLine(m) {
    if (m.wind && m.windOK) {
      const f = m.front, small = !f ? `now at Earth, measured at L1${isFinite(m.wind.t) ? ` at ${utc(m.wind.t)}` : ""}`
        : `${f.kind === "turn" ? `${again(m) ? "south again" : "turning south"}, to ${signed(f.bz)} nT,` : `faster, ${whole(f.v)} km/s,`} about ${dueAt(m, f.arr)}, an estimate`, field = isFinite(m.wind.bz) ? "" : lacking(m, "field");
      return { value: [`${whole(m.wind.v)} km/s, B_z ${signed(m.wind.bz)} nT`], small: [small, field && field[0].toUpperCase() + field.slice(1)].filter(Boolean).join(". "), ...inTitle(m, f && `About ${utc(f.arr)}`) };
    }
    if (m.comes) return { value: [`${whole(m.l1.v)} km/s, B_z ${signed(m.l1.bz)} nT`], small: `at L1 at ${utc(m.l1.t)}. The first of it reaches Earth about ${dueAt(m, m.comes.arr)}`, ...inTitle(m, `About ${utc(m.comes.arr)}`) };
    if (m.untimed === "asked") return { value: [WAIT], small: "", wait: true };
    if (m.untimed) return { value: [`${whole(m.l1.v)} km/s, B_z ${signed(m.l1.bz)} nT`], small: `at L1 at ${utc(m.l1.t)}. ${m.untimed === "speed" ? "Its speed is missing, so when" : "When"} it reaches Earth is not known` };
    if (m.l1) return { value: ["old data"], small: `the last minute from L1 is ${ago(m.t - m.l1.t)} old`, warn: true };
    return awaited(m, "rtsw");
  }
  /** What is on its way from L1, for the opened part: with its hour on both clocks. "" where nothing is. */
  function windSays(m) {
    const at = (t) => `reaches Earth about ${bothMinutes(t, m.t, m.own)}`, f = m.wind && m.windOK ? m.front : null;
    if (f) return f.kind === "turn" ? `A magnetic field that turns ${again(m) ? "south again" : "south"}, to ${signed(f.bz)} nT, ${at(f.arr)}, an estimate.` : `Faster wind, ${whole(f.v)} km/s, ${at(f.arr)}, an estimate.`;
    return !(m.wind && m.windOK) && m.comes ? `The first of the wind measured at L1 at ${utc(m.l1.t)} ${at(m.comes.arr)}, an estimate.` : "";
  }
  /** NOAA's forecast reaches three days; a CME of DONKI's list may be due up to five days ahead (js/cme.js, AHEAD). */
  const aheadName = (m) => (m.cmes.some(x => x.arrival > m.t + 3 * DAY) ? "Next five days" : "Next three days");
  /** "The forecast has no value for 9 hours"; empty where it has them all. */
  const forecastLacks = (m) => (m.kpNext && m.kpLacks ? `The forecast has no value for ${m.kpLacks} hours` : "");
  /** The CMEs on their way with the days on which they may come, on the reader's own clock: "A CME may arrive tomorrow", "2 CMEs may arrive on Thursday and Friday". */
  const cmesComing = (m) => R.cmesText(m.cmes, m.t, (times, past) => ownDays(times, m.t, m.own, past));
  /** The same on the strip of time, whose axis has the days in UTC. Where the reader's are other ones, or "tomorrow" is not the day after the axis's today, the axis's own stand with them: "A CME may arrive on Thursday
   *  (Dec 25 UTC)". → [the sentence, its days alone] */
  function cmesOnStrip(m) {
    const c = ownClock(m.own), late = m.cmes.every(x => x.arrival <= m.t), times = m.cmes.map(x => (late ? x.arrival : Math.max(x.arrival, m.t))), list = (of) => [...new Set(times.map(of))].sort().join();   // (one that is overdue beside one still to come counts as today's: ownDays)
    let on = ""; const say = R.cmesText(m.cmes, m.t, (t, past) => (on = ownDays(t, m.t, m.own, past)));
    const other = c && (list(t => dayOf(c, t)) !== list(t => dayOf(null, t)) || (/today|tomorrow/.test(on) && dayOf(c, m.t) !== dayOf(null, m.t))) ? ` (${R.days(times).replace(/ /g, "\u00a0")}\u00a0UTC)` : "";
    return [`${say}${other}`, `${on.replace(/^(on|from) /, "")}${other}`];
  }
  /** The day of a watch: NOAA's, which begins at 00 UTC. That is said where the reader's day is another one. */
  const watchDay = (m, t) => `${day(t)}${byUTC(m) ? "" : "\u00a0UTC"}`;
  /** NOAA's warning, else its watch, else a storm in its forecast, else a radiation storm it warns of, else the CMEs on their way. A watch has NOAA's day, which is one in UTC. */
  function aheadLine(m) {
    const c = R.chip({ now: m.t, watches: m.watches, warnings: m.warnings }), cmes = cmesComing(m), p = m.kpNext, g = p ? kpG(p.k) : 0, w = m.protonWarning, lacks = forecastLacks(m);
    const until = (ms) => `until ${ms > m.t ? ownTime(ms, m.t, m.own) : `${when(ms, m.t)}\u00a0UTC`}`, till = (ms) => `until ${nearUTC(ms, m.t)}`, S = w ? `Radiation storm (S${w.s} or more) expected ${until(w.until)}` : "";
    const small = (...a) => a.filter(Boolean).join(". "), first = m.cmes.find(x => x.arrival > m.t) || m.cmes[0];
    // the same in UTC, in the order in which the line has it
    const title = inTitle(m, c && !c.day ? `The storm: ${till(c.until)}` : "", !c && g ? `Kp ${kpLabel(p.k)}: ${threeHours(p.t)}` : "", w ? `The radiation storm: ${till(w.until)}` : "", first && `${m.cmes.length > 1 ? "The first CME" : "The CME"}: about ${inUTC(first.arrival)}`);
    if (c) return { value: [{ scale: "G", level: c.level }, c.day ? `possible ${watchDay(m, c.day)}` : `${c.more ? "or more" : "expected"} ${until(c.until)}`],
      small: small(`${upper(WORD[c.level])} storm${c.more ? " or stronger" : ""}, NOAA's ${c.by.toLowerCase()}`, S, cmes), ...title };
    if (g) return { value: [{ scale: "G", level: g }, `forecast ${ownHours(p.t, m.t, m.own).replace(/–/, "–\u2060")}`], small: small(`Kp ${kpLabel(p.k)}, NOAA`, lacks, S, cmes), ...title };
    const none = p ? small(`No geomagnetic storm in NOAA's forecast, Kp at most ${kpLabel(p.k)}`, lacks) : "";
    if (w) return { value: [{ scale: "S", level: w.s }, `or more ${until(w.until)}`], small: small(`${upper(WORD[w.s])} radiation storm or stronger, NOAA's warning`, none, cmes), ...title };
    if (cmes) return { value: [cmes], small: small(m.cmes.every(x => !x.runs) ? "NASA DONKI, by its speed and drag" : "NASA DONKI, a model's estimate", none), ...title };
    return p ? { value: [`no geomagnetic storm${lacks ? " in the known hours" : ""}`], small: small(`in NOAA's forecast, Kp at most ${kpLabel(p.k)}`, lacks) } : awaited(m, "kpFc");
  }
  /** looked: when this page was last looked at [ms], NaN where that is not a visit of the last day. */
  function dayLine(m, looked) {
    const k = m.kpMax, said = [];
    if (k) said.push(kpG(k.k) ? `Kp reached ${kpLabel(k.k)}` : `Kp at most ${kpLabel(k.k)}${k.whole ? "" : k.from > m.t - DAY ? ` since ${when(k.from, m.t)}\u00a0UTC` : ` until ${when(k.to, m.t)}\u00a0UTC`}`);
    if (m.flaresKnown) said.push(m.flare ? `${m.flare.max} flare` : "no flare listed");
    const more = isFinite(looked) ? m.events.filter(e => e.t > looked).length : 0, now = m.kpHours ? kpHours(m.kpHours, m.kpRun) : "";
    if (!said.length) return awaited(m, "kp");
    return { value: [said.join(", ")], small: [now || (k ? "" : lacking(m, "kp")), isFinite(looked) ? `${more || "nothing"} new since you looked, ${utc(looked)}` : ""].filter(Boolean).join(". ") };
  }
  function sunLine(m) {
    const x = m.xray, p = m.protons;
    if (!x && !p) return awaited(m, "xray");
    const blackout = { scale: "R", level: m.R }, storm = { scale: "S", level: m.S };
    const value = m.R && m.S ? [blackout, "blackout", storm, "storm"] : m.R ? [blackout, `${WORD[m.R]} blackout`] : m.S ? [storm, `${WORD[m.S]} radiation storm`]
      : [x && p ? "both quiet" : x ? "no radio blackout" : "no radiation storm"];
    const by = Math.min(...[x, p].filter(q => q && isFinite(q.t)).map(q => q.t));
    return { value, small: `${[x ? `X-rays ${R.flareClass(x.v)}` : "X-rays not known", p ? `protons ${p.v < 10 ? p.v.toFixed(1) : whole(p.v)}\u00a0pfu` : "protons not known"].join(", ")}${isFinite(by) ? `, ${utc(by)}` : ""}` };
  }
  /** The satellites at 6.6 R_E, by the model magnetopause's nose. Others (MMS, those at L1) can be outside at any time. */
  function craftLine(m) {
    if (!isFinite(m.standoff)) {
      const no = m.wind ? R.noPressure(m.wind) : m.untimed === "speed" ? "speed" : "";
      return { value: [(m.asked("rtsw") && !m.l1) || m.untimed === "asked" ? WAIT : no ? `not known without the wind's ${no}` : m.comes ? "not known until the wind arrives" : "not known without the wind"], small: "", wait: !m.l1 || m.untimed === "asked" };
    }
    const inside = m.standoff < m.geo, nose = `${m.standoff.toFixed(1)} R_E`, noBz = m.wind && !isFinite(m.wind.bz) ? ". B_z is missing: 0 is used" : "";
    if (!m.windOK) return { value: ["not known now"], small: `model magnetopause at ${nose} for the last wind measured${noBz}`, warn: true };
    return { value: [inside ? "some may be outside the magnetosphere" : "inside the magnetosphere"], warn: inside, small: `model magnetopause at ${nose}, these satellites at ${m.geo}${noBz}` };
  }
  /** The six lines, in the order of the questions they answer: [{ key, name, value: [parts], small, warn, wait }].
   *  said: the sentence, so that the line of the aurora does not repeat it. */
  function lines(m, v, said, looked = NaN) {
    return [
      { key: "aurora", name: "Aurora", ...auroraLine(m, v, said) },
      { key: "wind", name: "Solar wind", ...windLine(m) },
      { key: "ahead", name: aheadName(m), ...aheadLine(m) },
      { key: "day", name: "Last 24 hours", ...dayLine(m, looked) },
      { key: "sun", name: "Radio, radiation", ...sunLine(m) },
      { key: "craft", name: "Geosynchronous", ...craftLine(m) },
    ];
  }

  /** When NOAA last answered. */
  const updated = (m) => (isFinite(m.updated) ? `updated ${utc(m.updated)}` : "");

  // ───────────────────────── one place: its weather forecast ─────────────────────────
  const SKYIS = { clear: "clear", partly: "partly cloudy", cloudy: "cloudy", high: "high cloud", fog: "fog", unknown: "cloud not known" }, C = () => root.NowClouds || require("./now-clouds.js");
  /** "a", "a and b", "a, b and c". */
  const listed = (L) => (L.length > 1 ? `${L.slice(0, -1).join(", ")} and ${L[L.length - 1]}` : L.join(""));
  /** For which hours a forecast has no numbers: "from 18:00 to 20:30 and from 22:30 to 02:00 UTC", with the reader's clock; more than three parts are counted. G: [{ from, to }]. */
  function missingHours(G, clock) {
    const all = { from: G[0].from, to: G[G.length - 1].to }, own = (L) => (clock(all.from) ? ` (${listed(L.map(x => `${sayOn(clock, x.from)} to ${sayOn(clock, x.to)}`))} on your clock)` : "");
    return G.length <= 3 ? `${listed(G.map(x => `from ${hm(x.from)} to ${hm(x.to)}`))}\u00a0UTC${own(G)}`
      : `for about ${Math.round(G.reduce((s, g) => s + g.to - g.from, 0) / H)} hours in all, between ${hm(all.from)} and ${hm(all.to)}\u00a0UTC${own([all])}`;
  }
  /** The cloud forecast for a place in one sentence, for the hours in which it is dark there: those of the night that runs or comes, or, where it does not get
   *  dark, the next twelve. sky: { state, hours, read } of js/now-clouds.js, or null where nothing is asked; night: js/aurora-now.js's nightOf() for t, the
   *  time shown; now: the present; clock(ms).
   *  → { say, fell: what falls in those hours, or "", now: the kind of cloud forecast at t, or null, also for what is past, during(a, b): the kind that most of those hours have, "mixed" where some of
   *  them are cloudy, "part" where it has no numbers for some of them or ends before them, "none" where it has none for all, or null; and where there is a forecast for them, for glance(), row() and best() below: night: { F: all hours, R: their stretches, from, to, span, past, present, cut: it ends before
   *  they do, gaps: when it has no numbers (js/now-clouds.js) }, else null }, or null where nothing is asked */
  function clouds(sky, { t, now, night, clock = () => "" }) {
    if (!sky) return null;
    const none = (say, asked = false) => ({ say, fell: "", night: null, now: null, during: () => null, asked });
    if (sky.state === "asked") return none("Asking Open-Meteo for the cloud forecast.", true);
    if (!sky.hours) return none("The cloud forecast did not come.");
    const F = sky.hours, dark = night ? [night.from, night.to] : null, [a, b] = dark || [t, t + 12 * H], all = C().between(F, a, b), gaps = C().gaps(F, a, b), end = C().spanOf(F)[1] + H / 2, past = t < now - H;
    const near = C().at(F, t), is = near && !past ? (C().falling(F, t).falls ? "cloudy" : near.kind) : null, during = (from, to) => { const Q = C().between(F, from, to), of = (k) => Q.filter(q => q.kind === k).length / Q.length; const no = C().gaps(F, from, to).length; return !Q.length ? (no ? "none" : null) : no || end < to - MIN ? "part" : Object.keys(SKYIS).find(k => of(k) > 0.7) || (of("cloudy") + of("fog") > 0.15 ? "mixed" : of("high") > of("partly") ? "high" : "partly"); };
    if (!all.length) return { ...none(`The cloud forecast ${gaps.length ? "has no numbers for" : "does not reach"} ${near ? "the next night" : "this time"}.`), now: is };
    const R = C().stretches(all), localDay = (ms) => (clock(ms) ? (/^[A-Z][a-z]{2} \d+/.exec(clock(ms, true)) || [day(ms)])[0] : day(ms)), present = Math.abs(t - now) < H;
    const hours = (n) => (present ? `for the next ${n} hours` : `in the ${n} hours that follow`), span = !night ? hours(12) : night.now && night.all ? hours(24) : night.now ? "" : !present ? "in the night that follows" : localDay(night.from) === localDay(t) ? "tonight" : "in the next night";
    const word = (r) => SKYIS[r.kind], then = (r) => (r.kind === "clear" ? "clearing" : r.kind === "high" ? "only high cloud" : word(r)), lead = past ? "By the forecast model:" : "Forecast";
    // (a number of hours stands only beside one kind of sky, and nothing is said up to dawn where the forecast ends before it)
    const cut = end < b - H, counted = !night || (night.now && night.all), with_ = span && !(counted && (cut || gaps.length || R.length > 1)) ? ` ${span}` : "", light = with_ || counted || cut ? with_ : " until it gets light";
    const own = (...ms) => (clock(ms[0]) ? ` (${ms.map(x => sayOn(clock, x)).join(" and ")} on your clock)` : ""), span2 = (a, b) => own(a, b).replace(" and ", " to ");
    /** "from 18:00 to 20:30 and from 22:30 to 02:00 UTC", with the reader's clock. L: [{ from, to, is: the sky then }]. */
    const times = (L, first = "") => `${listed(L.map((x, i) => `${x.is ? `${x.is}${i ? "" : with_} ` : ""}from ${i ? "" : first}${hm(x.from)} to ${hm(x.to)}`))}\u00a0UTC${clock(L[0].from) ? ` (${listed(L.map(x => `${sayOn(clock, x.from)} to ${sayOn(clock, x.to)}`))} on your clock)` : ""}`;
    let say;
    if (gaps.length) {                                         // each stretch with its own hours: none of them goes on over a gap
      const S = R.map((r, i) => ({ is: word(r), from: i && C().meet(R[i - 1], r) ? r.from : Math.max(a, r.from - H / 2), to: i < R.length - 1 && C().meet(r, R[i + 1]) ? R[i + 1].from : Math.min(b, r.from + (r.n - 0.5) * H), hid: r.hid }));
      if (S.every(s => s.is === S[0].is)) say = `${lead} ${S[0].is}${with_}, as far as it has numbers${R[0].kind === "high" ? ", with little below it. Bright aurora can show through" : ""}.`;
      else if (S.length <= 3) say = `${lead} ${times(S, "about ")}.`;
      else { const k = S.reduce((x, s) => (s.hid < x.hid ? s : x)); say = `${lead} changeable${with_}, ${k.is === SKYIS.high ? "with only high cloud" : "clearest"} ${times([{ from: k.from, to: k.to }], "about ")}.`; }
      say += ` The cloud forecast has no numbers ${missingHours(gaps, clock)}.`;
    } else if (R.length === 1) say = R[0].kind === "high" ? `${lead} high cloud${light}, with little below it. Bright aurora can show through.` : `${lead} ${word(R[0])}${light}.`;
    else if (R.length === 2) say = `${lead} ${word(R[0])}${with_} until about ${utc(R[1].from)}${own(R[1].from)}, then ${then(R[1])}.`;
    else if (R.length === 3) say = `${lead} ${word(R[0])}${with_} until about ${hm(R[1].from)}, ${word(R[1])} until about ${utc(R[2].from)}, then ${then(R[2])}${own(R[1].from, R[2].from)}.`;
    else {                                                     // the stretch with the least cloud, from when to when
      const k = R.reduce((x, r, i) => (r.hid < R[x].hid ? i : x), 0), from = k > 0 && R[k].from, to = k < R.length - 1 && R[k + 1].from;
      say = `${lead} changeable${with_}, ${R[k].kind === "high" ? "with only high cloud" : "clearest"} ${from && to ? `from about ${hm(from)} to ${utc(to)}${span2(from, to)}` : from ? `from about ${utc(from)}${own(from)}` : `until about ${utc(to)}${own(to)}`}.`;
    }
    if (cut) say += ` The forecast ends at ${utc(end - H / 2)}, ${day(end - H / 2)}.`;
    // what falls in those hours, from its first hour to its last (what falls stands with the hour after it: js/now-clouds.js)
    const wet = F.filter(q => q.falls && q.t > a && q.t - H < b), first = wet.length && Math.max(wet[0].t - H, a), last = wet.length && Math.min(wet[wet.length - 1].t, b), snow = wet.filter(q => q.falls === "snow").length * 2 >= wet.length;
    // (over a gap nobody knows whether it goes on: what falls before it and after it is told apart)
    const bouts = []; for (const q of wet) { const x = bouts[bouts.length - 1]; if (x && !C().gaps(F, x.to, q.t).length) x.to = q.t; else bouts.push({ from: q.t - H, to: q.t }); }
    const some = bouts.length > 1 && bouts.length <= 3 ? bouts.map(x => [Math.max(x.from, a), Math.min(x.to, b)]) : null;
    const fell = !wet.length ? "" : `${snow ? "Snow" : "Rain"} ${past ? "fell by that model" : "is forecast"} ${some ? `${some.map(x => `between ${hm(x[0])} and ${hm(x[1])}`).join(" and ")}\u00a0UTC${clock(a) ? ` (${listed(some.map(x => `${sayOn(clock, x[0])} to ${sayOn(clock, x[1])}`))} on your clock)` : ""}` : `${bouts.length > 1 ? "at times " : ""}between ${hm(first)} and ${utc(last)}${own(first, last)}`}.`;
    return { say, fell, now: is, during, asked: false, night: { F, R, from: a, to: Math.min(b, end), span: !night ? "half" : night.all && night.now ? "all" : night.now ? "now" : localDay(night.from) === localDay(t) ? "today" : "next", dark: !!night, past, present, cut, gaps, wet: wet.length ? { snow, share: wet.length * H / (b - a) } : null } };
  }
  /** A time on the reader's own clock, or in UTC where that is it, and from one time to another. The card's row and its short lines are on that clock, for it is the one by which a reader goes outside; every
   *  other text has UTC with it. */
  /** An hour "on your clock" in a sentence of the card's Details and on the strip: in the reader's own habit, "5:10 AM" or "05:10", where the page's clock has one (clock.say). */
  const sayOn = (clock, ms, withDay) => (clock.say || clock)(ms, withDay);
  const hour = (ms, clock) => (clock(ms) ? clock(ms).replace(/^24/, "00") : utc(ms)), span = (a, b, clock) => (clock(a) ? `${clock(a)}–${clock(b)}` : `${hm(a)}–${utc(b)}`);
  const SHORT = { clear: "Clear", partly: "Some cloud", cloudy: "Cloudy", high: "High cloud", fog: "Fog", rain: "Rain", snow: "Snow" };
  /** The full hours from one time to another, each for the hour that it begins: [{ a, b: the part of it that counts, is: the kind of sky, or what falls, hid, k: 2 clear, 1 with some or with high cloud, 0 cloudy, fog, rain or snow, null not
   *  known }]. An hour that a gap or the end of the forecast lies in comes in its parts. Both the short words (glance) and the hours that are best (best) go by them. */
  function hoursOf(F, from, to) {
    const out = [], end = F.length ? C().spanOf(F)[1] + H / 2 : to, gaps = [...C().gaps(F, from, to), ...(end < to ? [{ from: Math.max(end, from), to }] : [])];
    for (let h = Math.floor(from / H) * H; h < to; h += H) {
      const L = [Math.max(h, from), ...gaps.flatMap(g => [g.from, g.to]).filter(x => x > Math.max(h, from) && x < Math.min(h + H, to)), Math.min(h + H, to)];
      for (let i = 1; i < L.length; i++) {
        const a = L[i - 1], b = L[i], q = gaps.some(g => g.from < b && g.to > a) ? null : C().at(F, L.length > 2 ? (a + b) / 2 : a), is = q && (C().falling(F, Math.max(h + H / 2, from)).falls || q.kind);
        out.push({ h, a, b, is, hid: q ? q.hid : NaN, k: !q ? null : is === "clear" ? 2 : is === "partly" || is === "high" ? 1 : 0 });
      }
    }
    return out;
  }
  /** The longest stretch of hours one after another for which ok(hour) is true: { a, b, L: its hours }, or null. */
  function longest(L, ok) {
    let run = null, top = null;
    for (const q of L) { if (!ok(q)) { run = null; continue; } if (run && q.a - run.b < MIN) { run.b = q.b; run.L.push(q); } else run = { a: q.a, b: q.b, L: [q] }; if (!top || run.b - run.a > top.b - top.a) top = run; }
    return top;
  }
  /** What stands for a stretch of hours: what falls or the fog where at least half of them have it, else the kind that most have. */
  function mostly(L) {
    const n = (...k) => L.filter(q => k.includes(q.is)).length;
    if (n("rain", "snow") * 2 >= L.length) return n("snow") * 2 >= n("rain", "snow") ? "snow" : "rain";
    return n("fog") * 2 > L.length ? "fog" : L.every(q => q.k === 0) ? "cloudy" : ["clear", "partly", "high", "cloudy"].reduce((x, k) => (n(k) > n(x) ? k : x), "partly");
  }
  /** The longest stretch that is worth going out for: 40 minutes of it, or all that is left of the night; else what is left of the hour that runs, 10 minutes at least. */
  function worth(L, ok, from, to) {
    const top = longest(L, ok), q = L[0];
    return top && top.b - top.a >= Math.min(40 * MIN, Math.max(to - from - MIN, MIN)) ? top : q && ok(q) && q.a <= from + MIN && q.b - q.a >= 10 * MIN ? { a: q.a, b: q.b, L: [q] } : null;
  }
  /** Whether the forecast has no numbers for most of those hours. */
  const mostGone = (n) => n.gaps.reduce((s, g) => s + g.to - g.from, 0) * 2 > n.to - n.from;
  /** What the night brings, in a sign (js/now-weather.js) and four words at most: { sign, say, title: the whole sentence, with UTC }. w: clouds(). rep: an airport's report for t: where it does not agree
   *  with the forecast, it is what stands here. */
  function glance(w, { t, clock = () => "", rep = null, present = true }) {
    const told = reads(rep), n = w && w.night;
    if (!n) return told ? { sign: rep.falls || told, say: `${rep.falls ? (rep.falls === "snow" ? "Snow" : "Rain") : SHORT[told]} ${present ? "now" : "then"}`, title: cloud(rep) } : { sign: null, say: w && w.asked ? "Asking for the weather" : "No cloud forecast", title: w ? w.say : "" };
    // (what the Sun never leaves or never reaches is "today" and "all day"; the whole sentence has the hours)
    const title = [w.say, w.fell].filter(Boolean).join(" "), is = (sign, say) => ({ sign, say, title });
    if (contradict(told, w.now)) return is(rep.falls || told, `${SHORT[rep.falls || told]} now`);   // (that the forecast has it otherwise is a sentence of the card: place()'s differ)
    const when_ = !n.present ? (n.dark ? "that night" : "in these hours") : { half: "today", all: "all day", now: n.to - t < 5 * H ? "until dawn" : "tonight", today: "tonight", next: "next night" }[n.span];
    // (where it has gaps no word stands for all of the night, and no stretch that ends at one is said to go "until" or "after")
    const gone = n.gaps.length > 0, most = mostGone(n), edge = (ms) => n.gaps.some(g => Math.abs(g.from - ms) < MIN || Math.abs(g.to - ms) < MIN);
    const L = hoursOf(n.F, n.from, n.to).filter(q => q.k !== null), late = (r) => r.b >= n.to - 20 * MIN, whole = (r, k) => (gone ? L.every(q => q.k >= k) : r.a <= n.from + MIN && late(r)), all = (sign, word) => (gone ? is(most ? "unknown" : sign, most ? "Most hours unknown" : `${word}, part unknown`) : is(sign, `${word} ${n.cut ? "at first" : when_}`));
    if (!L.length) return is(null, "No cloud forecast");
    const part = (word, r) => (edge(r.a) || edge(r.b) ? `${word} ${span(r.a, r.b, clock)}` : r.a <= n.from + MIN ? `${word} until ${hour(r.b, clock)}` : late(r) && !n.cut ? `${word} after ${hour(r.a, clock)}` : `${word} ${span(r.a, r.b, clock)}`);
    // the clear hours first, for they are what one looks for; then those with less cloud; then what there is
    const good = worth(L, q => q.k === 2, n.from, n.to);
    if (good) return whole(good, 2) ? all("clear", L.reduce((s, q) => s + q.hid, 0) / L.length > 0.12 ? "Mostly clear" : "Clear") : is("clear", part("Clear", good));
    const fair = longest(L, q => q.k > 0), kind = fair && mostly(gone && whole(fair, 1) ? L : fair.L);
    if (!fair || (fair.b - fair.a < 90 * MIN && !whole(fair, 1))) { const k = mostly(L.filter(q => q.k === 0)); return all(k, SHORT[k]); }
    if (whole(fair, 1)) return all(kind, SHORT[kind]);
    const after = L.filter(q => q.a >= fair.b - MIN);
    if (fair.a <= n.from + MIN && after.every(q => q.k === 0) && !n.cut && !gone) return is(mostly(after), `${SHORT[mostly(after)]} after ${hour(fair.b, clock)}`);
    return is(kind, part("Less cloud", fair));
  }
  const degrees = (c, us) => (us ? `${minus(c * 9 / 5 + 32, 0)}\u00a0°F` : `${minus(c, 0)}\u00a0°C`);
  /** The coldest of those hours, in a word, on the scale of the reader's language region (us: Fahrenheit), and the range in both. Or null, also where most of them have no numbers. */
  function cold(w, us = false) {
    const n = w && w.night, T = n && !mostGone(n) ? C().between(n.F, n.from, n.to).map(q => q.temp).filter(isFinite) : [];
    if (!T.length) return null;
    const a = Math.min(...T), b = Math.max(...T), both = (u) => (Math.round(a) === Math.round(b) ? degrees(a, u) : `${degrees(a, u)} to ${degrees(b, u)}`);
    return { say: `low ${degrees(a, us)}`, title: `The air at 2 m in ${n.gaps.length ? "those of these hours that have numbers" : "these hours"}, ${n.past ? "by the forecast model" : "forecast"}: ${both(false)} (${both(true)})` };
  }
  /** The row of signs from the time shown to the end of those hours, where the forecast has no numbers with a sign that says so: { cells: [{ from, to, sign, day, label, title }], about: the row in words, with UTC }, or null. sun(ms): whether the Sun is up there. */
  function row(w, { t, now, clock = () => "", sun = () => false, us = false, rep = null }) {
    const n = w && w.night;
    if (!n) return null;
    // (one fewer where there is a gap: it begins and ends at a half hour, and "21:30" needs more room under its sign than "21")
    const S = C().steps(n.F, Math.max(n.from, n.dark && !n.present ? n.from : t), n.to, 8, 7), told = reads(rep), moment = Math.abs(t - now) < 20 * MIN;
    const cells = S.map((c, i) => {
      // ("now" is the sky of this moment, as it is drawn above; the hours that follow in the same step are in the text of the row alone where they differ, and so is that they are not known)
      const here = i === 0 && c.from - t < 20 * MIN && c.from <= t + MIN, no = c.kind === "unknown", wet = here ? C().falling(n.F, t) : null, q = here && (!no || c.part) ? C().at(n.F, t) : null, seen = here && told ? { kind: told, falls: rep.falls || null } : q ? { kind: q.kind, falls: wet.falls, thunder: wet.thunder } : c, sign = seen.falls || seen.kind;
      const word = seen.falls ? (seen.thunder ? "thunderstorm" : seen.falls) : SKYIS[seen.kind], first = no && seen !== c, say = first ? `${word} now, then cloud not known,` : word, T = c.temp ? (c.temp[0] + c.temp[1]) / 2 : NaN, at = (ms) => (clock(ms) ? `${clock(ms)}` : hm(ms)), tell = (ms) => sayOn(clock, ms) || hm(ms);
      const near = Math.round(c.from / H) * H, label = here && moment ? "now" : at(i && c.from % H ? c.from : !i && S[1] && S[1].from === near ? near - H : near).replace(/^24/, "00").replace(/:00$/, "");   // (a night begins between two hours: the title has the minute, and the hour here is the nearest that is not the next sign's; a gap has the minute here too)
      return { from: c.from, to: c.to, sign, say, here, day: sun((c.from + c.to) / 2), label, title: `${tell(c.from)} to ${tell(c.to)}${clock(c.from) ? ` on your clock (${hm(c.from)} to ${utc(c.to)})` : "\u00a0UTC"}: ${word}${first ? " now" : ""}${here && told ? ", by the airport's report" : ""}${no ? `. The forecast has no numbers for ${c.part ? "some of these hours" : "this time"}` : ""}${isFinite(T) ? `, ${degrees(T, us)}${us ? ` (${degrees(T, false)})` : ""}` : ""}` };
    });
    if (!cells.length) return null;
    const about = `The weather by the hour, ${n.past ? "by the forecast model" : "forecast"}: ${cells.map(c => `${c.say} from ${utc(c.from)}${clock(c.from) ? `, ${sayOn(clock, c.from)} on your clock` : ""}`).join("; ")}; to ${utc(cells[cells.length - 1].to)}.`;
    return { cells, about };
  }
  /** The hours that are best for looking up, 40 minutes of them or more: dark, with the least cloud in the forecast and nothing falling, while aurora may be overhead or in sight. That is by NOAA's Kp for the night (night: js/aurora-now.js's
   *  tonight()), and for the present by OVATION (soon: the time until which its forecast has aurora there, or NaN). Where NOAA's Kp forecast lacks hours of the night, that is said: they are not told as hours without aurora.
   *  → { from, to, fair: with some cloud, say } or { say } alone: why there are none, or null where nothing is asked of the night (another time of the strip). */
  function best(w, { t, night, soon = NaN, clock = () => "", rep = null }) {
    if (!night) return null;
    const n = w && w.night, kp = night.best, name = night.all && night.now ? "in the next 24 hours" : night.now || localOf(night.from, clock) === localOf(t, clock) ? "tonight" : "in the next night";
    const from = Math.max(t, night.from), told = reads(rep), half = H / 2, gone = night.gaps || [], most = gone.reduce((s, g) => s + g.to - g.from, 0) * 2 > night.to - night.from;
    const far = gone.length ? ", as far as NOAA's Kp has numbers" : "", lack = !gone.length ? "" : !kp ? " NOAA's Kp forecast does not reach that night." : night.none ? " NOAA's Kp forecast is missing." : ` NOAA's Kp forecast has no numbers for ${most ? "most" : "part"} of the night.`;
    /** When in the hour from h it may be so: [from, to], or null. */
    const may = (h) => { const T = night.hours.filter(x => x >= h && x < h + H && x + half > from).map(x => [Math.max(x, from), Math.floor(x / half) * half + half]); if (from <= soon && h <= soon) T.push([Math.max(h, from), Math.min(h + H, Math.max(soon, from + half))]); return T.length ? [Math.min(...T.map(x => x[0])), Math.min(night.to, Math.max(...T.map(x => x[1])))] : null; };
    const end = (ms) => (ms > night.to - 20 * MIN && !night.all && !gone.some(g => g.to > ms) && !(n && C().gaps(n.F, ms, night.to).length) ? "dawn" : hour(ms, clock)), words = (a, b) => (a <= t + MIN ? `now until ${end(b)}` : end(b) === "dawn" ? `${hour(a, clock)} to dawn` : `${hour(a, clock).replace(/\u00a0UTC$/, "")} to ${end(b)}`);
    const Q = hoursOf(n ? n.F : [], from, night.to).map(q => ({ ...q, at: may(q.h) })).filter(q => q.at).map(q => ({ ...q, a: Math.max(q.a, q.at[0]), b: Math.min(q.b, q.at[1]), k: q.k !== null && q.h <= t && told === "cloudy" ? 0 : q.k })).filter(q => q.b >= q.a);
    if (!Q.length) return { say: !kp ? "NOAA's Kp forecast does not reach that night." : gone.length && (most || night.none) ? lack.trim() : kp.state === "faint" ? `At most a faint aurora ${name}${far || ", by NOAA's Kp"}.` : night.kp >= STRONG ? `Far from the typical oval ${name}${far}. ${FARTHER}` : `No aurora expected ${name}${far || ", by NOAA's Kp"}.` };
    const run = (k) => worth(Q, q => q.k === k, from, night.to), good = run(2), fair = good || run(1), open = fair || run(null);
    if (good) return { from: good.a, to: good.b, fair: false, say: `Best time to look: ${words(good.a, good.b)}.${lack}` };
    if (fair) return { from: fair.a, to: fair.b, fair: true, say: `Best chance: ${words(fair.a, fair.b)}, ${fair.L.filter(q => q.is === "high").length * 2 > fair.L.length ? "through high cloud" : "between clouds"}.${lack}` };
    if (open) return { say: `If the sky is clear: ${words(open.a, open.b)}.${lack}` };
    // (where it is cloudy all night the signs have said so)
    return { say: `Little chance ${name}${far}${n && worth(hoursOf(n.F, from, night.to), q => q.k > 0, from, night.to) ? ": cloudy while aurora may be in sight" : ""}.` };
  }
  const localOf = (ms, clock) => (clock(ms) ? (/^[A-Z][a-z]{2} \d+/.exec(clock(ms, true)) || [day(ms)])[0] : day(ms));
  /** Whose the forecast is, when it was read, and what was sent for it. */
  const cloudsBy = (sky) => `The weather is Open-Meteo.com's forecast, read ${utc(sky.read)}. Sent to it: ${A.degText(sky.sent.lat, sky.sent.lon, 2)}, rounded.`;
  /** For the card's Details: what the line under the row marks, and what the drawn cloud says and what not. */
  /** What the drawn sky shows, for those who do not see it. drawn: js/now-weather.js's sky(), or null. */
  const skySays = (drawn, t, { now = t, own } = {}) => `The sky of this place ${atTime(coming(t, now, own) ? bothMinutes(t, now, own) : utc(t))}, drawn, not a picture: ${!drawn ? "its cloud is not known" : `${SKYIS[drawn.fog ? "fog" : C().kindOf(drawn.near, drawn.high)]}${drawn.falls ? `, with ${drawn.falls}` : ""}`}`;
  const MARKED = "The line under the row marks the hours with the least cloud in the forecast while aurora may be overhead or in sight.", DRAWN = "Its clouds show how much of the sky is covered, not where. It reaches from the ground to 72° up.";
  /** The small line under the card's short part: whose the weather is, and whose clock its hours are on: [before the link, the link's text, after it], or one text without a link.
   *  drawn: whose cloud stands in the sky above, "report", "forecast" or null; w: clouds(); own: the row is on the reader's own clock; hours: the line over it names hours, which then need their clock also without a row. (That the sky is a drawing stands on it, js/sky-from.js.) */
  function smallLine(drawn, w, { own = false, hours = false } = {}) {
    const by = drawn === "report" ? "Sky by the airport's report. " : drawn ? "" : "The sky is drawn without cloud. ";
    return w && w.night ? [`${by}${by ? "Forecast by" : "By"} `, "Open-Meteo.com", own ? ". Hours on your clock." : ". Hours in UTC."] : [`${by}${own && hours ? "Hours on your clock." : ""}`.trim()];
  }
  /** The time that stands on the drawn sky: "now" where the signs under it are those of a night to come, the hour where another time than the present is shown, one that is still to come on the reader's own clock (its day is in skySays), else nothing. */
  const drawnAt = (w, { t, now, own }) => (Math.abs(t - now) > H ? (coming(t, now, own) ? ownTime(t, t, own) : utc(t)) : w && w.night && w.night.from > t + 20 * MIN ? "now" : "");
  /** What is clear or cloudy by an airport's report, on the forecast's scale; none for a report that leaves higher cloud out. */
  const REPORTED = { clear: "clear", few: "clear", sct: "partly", bkn: "cloudy", ovc: "cloudy", hidden: "cloudy" };
  /** That of a report, "" for one that says too little: a station that does not see high cloud has not said that the sky is clear. */
  const reads = (rep) => { const is = rep && REPORTED[rep.state]; return !is ? "" : is !== "clear" ? is : rep.limit ? "" : rep.falls ? "partly" : is; };   // (out of a sky without a cloud nothing falls)
  /** Whether a report and the forecast for the same time cannot both be right. */
  const contradict = (said, fc) => (said === "clear" && (fc === "cloudy" || fc === "fog")) || (said === "cloudy" && fc === "clear");

  // ───────────────────────── one place ─────────────────────────
  /** From this Kp on (G3) the typical oval says too little: NOAA's storm scale names places far beyond it. No place is told then that none is in sight by Kp alone. */
  const STRONG = 6.66, FARTHER = "In a strong storm it can reach farther.";
  /** A distance on the ground, no finer than the forecast's grid: "120 km", "1,400 km". */
  const distance = (km) => { const d = Math.round(km / 10) * 10; return `${d >= 1000 ? thousands(Math.round(km / 100) * 100) : d} km`; };
  /** What an airport near the place reports of its sky, { sky, limit: what its station cannot see, station, km, t }, or that nobody has said (null): of the
   *  place, or of this time alone (then). */
  function cloud(rep, then = false) {
    return rep ? `${upper(rep.sky)} at ${utc(rep.t)}, reported by ${rep.station}, ${rep.km < 1 ? "less than 1" : Math.round(rep.km)} km away.${rep.limit ? ` ${rep.limit}` : ""}` : `Cloud is not known here${then ? " for this time" : ""}.`;
  }
  /** What the sky holds for a place. q: js/aurora-now.js's place(); at: the forecast's time, or null without one; t: the time shown;
   *  clock(ms); now and own: the present and the reader's clock as in m, for the forecast's time; rep: as cloud(). Without a forecast typical = { kp, what, o: js/aurora-now.js's ovalPlace } speaks, by Kp alone.
   *  night: js/aurora-now.js's tonight(), at the present. sky: clouds() of the cloud forecast, or null. aurora: false where no aurora is on the globe (the lens Weather, js/lens.js): then the place's weather,
   *  its daylight and its Moon are told, and nothing of the aurora.
   *  → { head, look: when to look up, best: those hours { from, to, fair } or null, where, cloud (a report alone), differ: that the report and the forecast do not agree, light, moon, tonight, note, toward }: a
   *  sentence or two each, and the way to look [degrees east of north] */
  function place(q, { at, t, now = t, own, clock = () => "", rep = null, then = false, typical = null, night = null, sky = null, aurora = true }) {
    if (!aurora) { at = typical = night = null; q = { ...q, near: null, aurora: null }; }
    const pole = q.lat < 0 ? "south" : "north", o = at === null && typical ? typical.o : null, state = o ? o.state : at === null ? null : q.aurora, some = at !== null && q.chance >= SOME;
    const high = (h) => (h < 1 ? "on the horizon" : `up to ${Math.round(h)}° above the horizon`);
    const time = (ms) => `${utc(ms)}${Math.abs(ms - t) > 18 * H ? `, ${day(ms)}` : ""}${clock(ms) ? `, ${sayOn(clock, ms)} on your clock` : ""}`;
    const out = {}, bright = q.light === "bright", lit = bright || q.light === "day", but = q.light === "day" ? "but in daylight" : "but the sky is too bright";
    const moon = !lit && q.moon.lit > 0.7 && q.moon.height > 10;   // its light hides a faint aurora
    if (state === null) out.head = q.light === "day" ? "Daylight." : "";
    else if (o && state === "far" && typical.kp >= STRONG) out.head = "Far from the typical oval.";
    else if (lit) out.head = state === "over" ? `Aurora above, ${but}.` : state === "sight" ? `Aurora near, ${but}.` : some ? `A faint aurora is possible, ${but}.` : "No aurora in sight.";
    else out.head = state === "over" ? "Aurora may be overhead." : state === "sight" ? "Aurora may be in sight." : some ? `A faint aurora is possible${moon ? ", but the Moon is bright" : ""}.` : "No aurora in sight.";
    // whether cloud is in the way: by the airport's report, else by the forecast. Where the two do not agree neither is taken into the judgment
    const possible = !lit && (state === "over" || state === "sight" || (some && state !== null)), said = reads(rep), fc = sky && sky.now;
    out.differ = contradict(said, fc) ? `The airport reports ${said === "clear" ? "little cloud" : "a cloudy sky"}, but the forecast has ${fc === "clear" ? "a clear one" : fc === "fog" ? "fog" : "a cloudy sky"}.` : "";
    if (possible && !out.differ && (said || fc)) {
      // ("likely" and "should" where it is forecast, neither where it is reported)
      const what = said ? { clear: ", and the sky is clear", partly: ", between clouds", cloudy: ", behind cloud" }[said]
        : { clear: ", and the sky should be clear", partly: ", likely between clouds", cloudy: ", likely behind cloud", high: ", behind high cloud", fog: ", likely behind fog" }[fc];
      out.head = `${out.head.replace(/, but the Moon is bright(?=\.$)/, (x) => ((said || fc) === "clear" ? x : "")).replace(/\.$/, "")}${/Moon is bright\.$/.test(out.head) && (said || fc) === "clear" ? "" : what}.`;
    }
    if (o) out.where = `For Kp ${kpLabel(typical.kp)}${typical.what === "forecast" ? ", NOAA's forecast," : ""} the typical oval ${o.state === "over" ? "is overhead" : `has its edge ${distance(o.km)} to the ${o.toward}${o.state === "sight" ? `, ${high(o.high)}` : ""}`}.${o.state === "faint" ? " At so low a Kp it is faint." : typical.kp >= STRONG ? ` ${FARTHER}` : ""}`;
    else if (at === null) out.where = "Kp is not known for this time.";
    else if (some) out.where = `OVATION gives ${an(Math.round(q.chance))} ${Math.round(q.chance)} % chance overhead.`;
    else if (q.near) out.where = q.aurora === "sight" ? `Its edge is ${distance(q.near.km)} to the ${q.near.toward}, ${high(q.near.high)}.` : `A chance of ${A.AURORA_AT} % or more begins ${distance(q.near.km)} to the ${q.near.toward}.`;
    else out.where = `The forecast aurora is faint and far to the ${pole}.`;
    const n = q.next, dark = n && n.down ? ` Dark from ${time(n.ms)}.` : "";
    out.light = q.light === "dark" ? (n ? `Dark until ${time(n.ms)}.` : "Dark all day.")
      : q.light === "day" && !dark ? "It does not get dark there in the next two days." : `${{ dusk: "Twilight.", bright: "Bright twilight.", day: "Daylight." }[q.light]}${dark}`;
    // (by day the Moon does not matter; low over the horizon its light is weak)
    out.moon = lit ? "" : q.moon.height > 0 ? `The Moon is ${Math.round(q.moon.height)}° up, ${Math.round(q.moon.lit * 100)} % lit.${moon && (state === null || state === "over" || state === "sight") ? " Faint aurora is lost in its light." : ""}` : "The Moon is below the horizon.";
    out.tonight = night ? tonight(night, clock, t, sky) : "";
    const b = then ? null : best(sky, { t, night, soon: !lit && at !== null && (q.aurora === "over" || q.aurora === "sight") ? at : NaN, clock, rep });
    out.best = b && b.from ? b : null;
    out.look = b ? b.say : !then && lit && !dark ? "It does not get dark there in the next two days." : "";
    out.note = `The sky above is drawn from ${at !== null ? `the forecast for ${bothMinutes(at, now, own)}` : o ? `the typical oval for Kp ${kpLabel(typical.kp)}` : "the stars and the Moon alone"}, not a picture.${rep || (sky && sky.night) ? "" : ` ${cloud(null, then)}`}`;
    out.cloud = rep ? cloud(rep) : "";
    if (!aurora) Object.assign(out, { head: "", where: "", look: "", best: null, moon: out.moon.replace(" Faint aurora is lost in its light.", "") });
    const look = o || (q.near && { state: q.aurora, km: q.near.km, bearing: q.near.bearing });
    out.toward = look && look.state !== "far" && look.km > 150 ? look.bearing : q.lat < 0 ? 180 : 0;
    return out;
  }
  /** The night that runs or comes, by NOAA's Kp forecast and the typical oval alone, with the cloud forecast for its hours (sky: clouds()). n: js/aurora-now.js's tonight(); none: no forecast of NOAA's is there at all. It is "tonight" where it begins
   *  on the day the reader's own clock has now (the clock's UTC day where that is the reader's). Hours without a Kp are named, and nothing is said of them. */
  function tonight(n, clock, t, sky = null) {
    const localDay = (ms) => (clock(ms) ? (/^[A-Z][a-z]{2} \d+/.exec(clock(ms, true)) || [day(ms)])[0] : day(ms));
    const name = n.all && n.now ? "In the next 24 hours" : n.now ? "Until it gets light" : localDay(n.from) === localDay(t) ? "Tonight" : "Next night";
    if (!n.best) return `${name}: NOAA's Kp forecast does not reach there.`;
    const gone = n.gaps || [], far = gone.length ? ", as far as it has numbers" : "", lack = !gone.length ? "" : n.none ? " NOAA's Kp forecast is missing." : ` NOAA's Kp forecast has no numbers ${missingHours(gone, clock)}.`;
    // no Kp is "too little" for a place: near the auroral zone the hour decides as much as Kp
    if (n.best.state === "far" && n.kp >= STRONG) return `${name}, by NOAA's Kp alone (${kpLabel(n.kp)}): far from the typical oval${far}. ${FARTHER}${lack}`;
    if (n.best.state === "faint" || n.best.state === "far") return `${name}, by NOAA's Kp alone (${kpLabel(n.kp)}): ${n.best.state === "faint" ? "at most a faint aurora" : "no aurora in sight"}${far}.${lack}`;
    // (a stretch that ends at a gap is not said to go "until" then)
    const kp = `${name}, by NOAA's Kp alone (${kpLabel(n.best.kp)}):`, near = Math.abs(n.best.a - n.best.b) < 30 * MIN, on = n.now && n.best.a === n.from && !near && !gone.some(g => g.from > n.best.b && g.from <= n.best.b + 30 * MIN);
    const hours = near ? `about ${utc(n.best.a)}` : on ? `until about ${utc(n.best.b)}` : `between ${hm(n.best.a)} and ${utc(n.best.b)}`;
    const own = clock(n.best.a) ? ` (${near ? sayOn(clock, n.best.a) : on ? sayOn(clock, n.best.b) : `${sayOn(clock, n.best.a)} to ${sayOn(clock, n.best.b)}`} on your clock)` : "";
    const k = sky && sky.during(n.best.a, n.best.b), cloudy = k ? { clear: ", and the sky is forecast clear then", partly: ", but the sky is forecast partly cloudy then", cloudy: ", but the sky is forecast cloudy then", fog: ", but fog is forecast then", high: ", but high cloud is forecast then", mixed: ", but part of that time is forecast cloudy", part: ", but the cloud forecast has no numbers for part of that time", none: ", but the cloud forecast has no numbers for that time" }[k] : "";
    return `${kp} it may ${n.best.state === "over" ? "stand overhead" : "come in sight"} ${hours}${own}${cloudy}.${lack}`;
  }

  // ───────────────────────── the opened parts ─────────────────────────
  /** The Aurora part. towns: names of towns in the dark within sight; power: OVATION's hemispheric power { n, s, tf } or null;
   *  ahead: { t, kp } of the line for NOAA's highest forecast Kp, where there is one; other: where the globe shows another time, { ms, kp, forecast: whether OVATION's still stands for it }. */
  function auroraPart(m, v, towns, power, other = null, ahead = null) {
    const g = v.forecast, r = reachOf(v), first = towns.slice(0, 8), rest = towns.length - first.length;
    return {
      time: !other ? "" : `The present, ${utc(m.t)}. The globe shows ${coming(other.ms, m.t, m.own) ? bothTimes(other.ms, m.t, m.own) : inUTC(other.ms)}${other.forecast ? "" : `: the typical oval for ${other.kp ? `Kp ${kpLabel(other.kp.kp)}` : "an assumed Kp 2"}`}.`,
      sight: !g ? `${v.had ? "The last OVATION forecast is too old." : m.asked("aurora") ? "Asking NOAA for OVATION's forecast." : "NOAA's OVATION forecast does not answer."} The oval drawn is the typical one for ${isFinite(m.kp) ? "the Kp" : "an assumed Kp 2"} (Starkov 1994).`
        : r.low === null ? (!r.top.p ? "OVATION gives no aurora where it is dark on this side." : r.top.p < A.AURORA_AT ? `OVATION gives at most ${r.top.p} % where it is dark on this side, too little for the line.`
          : `OVATION gives ${r.top.p} % where it is dark on this side, but it is not dark where the line would run.`)
        : `In sight of it, dark or in twilight: ${first.length ? `${first.join(", ")}${rest ? ` and ${rest} more of the page's towns` : ""}` : "none of the towns drawn"}.`,
      power: power ? `OVATION puts ${whole(power.n)} GW into the northern aurora and ${whole(power.s)} GW into the southern ${atTime(bothMinutes(power.tf, m.t, m.own))}.` : "",
      ahead: !ahead ? "" : `Dotted line: from about where the aurora may be seen ${bothHours(ahead.t, m.t, m.own)}, when NOAA's Kp forecast is highest (Kp ${kpLabel(ahead.kp)}, G${kpG(ahead.kp)}). It comes ${v.south ? "up" : "down"} to about ${A.degree(ahead.low)}° ${v.south ? "S" : "N"}. It lies ${A.SIGHT_DEG}° from the edge of the oval typical for that Kp. It goes by Kp alone, and can be off by several hundred kilometers.${ahead.kp >= STRONG ? ` ${FARTHER}` : ""}`,
      green: g ? `Green: the chance of aurora overhead, NOAA SWPC's OVATION model, made from the wind measured at ${utc(g.obs)} for ${bothMinutes(g.at, m.t, m.own)}.` : "Green: that oval, brighter for a higher Kp. It is not a forecast.",
    };
  }
  /** The hours of the highest Kp in NOAA's forecast on both clocks: what a line says on the reader's alone. */
  function peakSays(m, own = m.own) {
    const p = m.kpNext, g = p ? kpG(p.k) : 0;
    return p ? `The highest Kp in NOAA's forecast is ${kpLabel(p.k)}${g ? ` (G${g})` : ""}, ${bothHours(p.t, m.t, own)}.${m.kpNextOld ? ` This is its old forecast, of ${when(m.kpNextRead, m.t)}\u00a0UTC.` : ""}` : "";
  }
  /** What is known of a CME whose time has passed. it: what the sentence calls it. */
  const passed = (x, t, it = "it") => (x.jump ? `The wind at L1 jumped at ${when(x.jump.t, t)}\u00a0UTC, so ${it} may be here` : "DONKI lists no shock at L1 yet");
  /** The CMEs on their way: [{ text, runs, link }], and a sentence about them. Each has its hour on the reader's own clock, and in UTC. */
  function cmePart(m, own = m.own) {
    const list = m.cmes.slice(0, 5).map(x => ({
      text: `The CME of ${day(x.cme.start)}, ${thousands(x.cme.analysis.speed)} km/s, ${x.arrival <= m.t ? "was due at" : x.glancing ? "may graze" : "may reach"} Earth ${about(bothTimes(x.arrival, m.t, own), true)}, give or take ${x.band_h} hours${x.arrival <= m.t ? `. ${passed(x, m.t)}` : ""}`,
      runs: x.runs > 1 ? `${x.runs} WSA–Enlil runs` : x.runs ? "a WSA–Enlil run" : "no WSA–Enlil run yet, timed by its speed and drag", link: x.cme.link || null }));
    const read = isFinite(m.donkiRead) ? ` DONKI, read at ${when(m.donkiRead, m.t)}\u00a0UTC.` : "";
    const note = list.length ? `Of the CMEs that came, two in three came within those hours. Many never arrive, glancing ones most of all.${read}` : m.donki === "ready" ? `No CME that DONKI has measured is due at Earth in the next five days.${read}`
      : m.donki === "unreachable" ? "NASA's DONKI does not answer, so CMEs on their way are not known here." : "Asking NASA's DONKI for CMEs.";
    return { list, note };
  }
  /** A day without a line. Only what somebody has answered for is said to be absent. */
  function quietDay(m) {
    const no = [m.kpKnown && "no geomagnetic storm", m.flaresKnown && "no flare", m.windKnown && "no marked change in the wind"].filter(Boolean);
    if (!no.length) return m.asked("kp") ? "Asking NOAA for the last day." : "NOAA does not answer, so the last day is not known here.";
    const list = no.length > 1 ? `${no.slice(0, -1).join(", ")} and ${no[no.length - 1]}` : no[0];
    return `${upper(list)} in these 24 hours.${m.donki === "ready" ? ` DONKI lists no shock at L1 in them${m.cmes.length ? "" : " and no CME due at Earth"}.` : ""}`;
  }
  /** Where the last look falls in the list of the day. */
  const lookedText = (looked, t) => `You looked at ${when(looked, t)}\u00a0UTC`;

  // ───────────────────────── the strip of time ─────────────────────────
  /** Whether wind that L1 has measured is still on its way, far enough ahead for a part of the strip: as js/now-strip.js's scale has it, also where L1 sends nothing new
   *  (until 2026-12-29 the head then said "Next hour" over the half hour that was left). */
  const onItsWay = (m) => m.ahead > 10 * MIN;
  /** The hours that the bands of these CMEs give or take: "12", "12 to 15". */
  const give = (list) => [...new Set(list.map(x => x.band_h))].sort((a, b) => a - b).filter((h, i, a) => !i || i === a.length - 1).join(" to ");
  /** The heads of its three parts and the texts of its empty rows; each in full and, where there is no room for that, short. */
  function strip(m) {
    const by = m.cmes, [come, days] = by.length ? cmesOnStrip(m) : [], since = m.l1 ? hm(m.l1.t) : "", still = !!m.comes && m.fresh("rtsw");   // still: none is at Earth, and what L1 measures now is on its way
    return {
      past: ["Measured, the last 24 hours", "Last 24 hours"],
      next: onItsWay(m) ? [`Measured at L1, reaching Earth in the next ${Math.round(m.ahead / MIN)} min`, `Measured at L1, at Earth within ${Math.round(m.ahead / MIN)} min`, `On its way from L1, ${Math.round(m.ahead / MIN)} min`, `From L1, ${Math.round(m.ahead / MIN)} min`, "On its way", "From L1"] : ["Next hour"],
      days: ["NOAA's forecast, the next three days", "Forecast, next three days", "Next three days"],
      kp: m.asked("kp") || m.asked("kpEst") ? [""] : ["NOAA's Kp does not answer", "no Kp"], fc: m.asked("kpFc") ? [""] : ["NOAA's Kp forecast does not answer", "no forecast"], ahead: "forecast",
      bz: ["Bz is missing from the L1 data", "Bz is missing"],
      wind: m.rows.length && (m.windOK || !m.l1 || still) ? null : m.untimed === "speed" ? ["no wind speed from L1", "no speed"] : m.untimed === "none" ? ["wind from L1 not timed", "not timed"] : m.rows.length ? (onItsWay(m) ? [`L1 data end at ${since} UTC`, "L1 data end"] : [`no wind since ${since} UTC`, "no wind"]) : m.asked("rtsw") ? [""] : ["NOAA's L1 wind does not answer", "no wind"],
      cmes: by.length ? [come, `${by.length > 1 ? `${by.length} CMEs` : "CME"}, ${days}`, by.length > 1 ? `${by.length} CMEs` : "CME"]
        : m.donki === "ready" ? ["none"] : m.donki === "unreachable" ? ["DONKI does not answer", "no answer"] : [""],
      cmeHead: by.length ? [`Estimated arrival of CMEs, NASA DONKI, ± ${give(by)} hours`, `Estimated CME arrival, ± ${give(by)} hours`, `CMEs, ± ${give(by)} h`, "CMEs"] : ["CMEs due at Earth, NASA DONKI", "CMEs due at Earth", "CMEs"],
      cmeAll: by.length ? [`${come}, ± ${give(by)} hours`, `${by.length > 1 ? `${by.length} CMEs` : "CME"}, ± ${give(by)} hours`, `${by.length > 1 ? `${by.length} CMEs` : "CME"}, ± ${give(by)} h`, by.length > 1 ? `${by.length} CMEs` : "CME"] : null,
      end: ["forecast ends"],
    };
  }
  /** The B_z that reaches Earth at a time: that of the last minute to have arrived by then, within ten minutes of it, or NaN. */
  function bzAt(m, ms) {
    let best = null;
    for (const r of m.rows) if (isFinite(r.bz) && r.arr <= ms + R.HERE && ms - r.arr < 10 * MIN && (!best || r.arr > best.arr)) best = r;
    return best ? best.bz : NaN;
  }
  /** A line of the last day's list in two or three words, beside its mark on the strip. */
  function eventShort(e) {
    const s = e.text, of = (re) => (re.exec(s) || [])[0];
    if (e.kind === "storm") return /radiation/.test(s) ? `S${e.level} radiation storm` : `G${e.level} storm`;
    if (e.kind === "flare") return of(/^\d+ more flares|^\S+ flare/) || "flare";
    if (e.kind === "cme") return `${of(/^\d+ CMEs/) || "CME"} left the Sun`;
    if (e.kind === "watch") return `${of(/G\d/)} watch`;
    if (e.kind === "shock") return "shock at L1";
    if (e.kind === "wind") return /^Bz/.test(s) ? "Bz turned south" : "faster wind";
    if (e.kind === "mp") return "magnetopause inside 6.6 Rₑ";
    return s;
  }
  /** The same line with its time. */
  const eventTime = (e) => `${e.time}${/UTC$/.test(e.time) ? "" : " UTC"}`, eventLine = (e) => `${e.text} · ${eventTime(e)}`;
  const spokenKp = (k) => `Kp ${kpLabel(k).replace("−", " minus").replace("+", " plus")}`, spokenBz = (bz) => `${minus(bz, 0).replace("−", "minus ")} nanotesla`;
  /** One time of the strip, whose axis is in UTC: a measured one in UTC with the reader's clock behind it, a coming one on the reader's clock with UTC behind it. → [in full, for a phone, for a screen reader, and for a
   *  narrow phone, where a coming one has two clocks: with its day's name, and without] */
  function timeAt(m, ms, clock, zoned) {
    if (coming(ms, m.t + MIN, m.own)) {
      const both = upper(bothTimes(ms, m.t, m.own)), c = ownClock(m.own), bare = `${ownTime(ms, ms, m.own)} (${utc(ms)})`, week = dayOf(c, ms) === dayOf(c, m.t) ? "" : `${c.at(ms).week} `;
      return [both, upper(`${ownTime(ms, m.t, m.own)} (${utc(ms)})`), both, week ? [`${week}${bare}`, bare] : [bare]];
    }
    const at = `${day(ms)} ${hm(ms)}`;
    return [`${at} UTC${clock(ms) ? ` (${sayOn(clock, ms, true)} your time)` : ""}`, zoned ? `${at} UTC` : at, `${day(ms)}, ${hm(ms)} UTC`, []];
  }
  /** One time of the strip: on the flag under the pointer, and in full words for a screen reader. kp as sentenceAt's. */
  function stripAt(m, ms, kp, clock = () => "") {
    const bz = bzAt(m, ms), forecast = kp && kp.what === "forecast", now = Math.abs(ms - m.t) < MIN, ahead = ms > m.t + MIN, g = kp ? kpG(kp.kp) : 0;
    const lacks = !isFinite(bz) && m.rows.length > 0 && ms <= m.t + m.ahead;   // (later than that, no B_z is known to anyone)
    const said = (long) => [kp ? `Kp ${kpLabel(kp.kp)}${g ? ` (G${g})` : ""}${forecast ? " forecast" : ""}` : "no Kp", isFinite(bz) ? `Bz ${signed(bz)} nT${ahead && long ? ", on its way" : ""}` : lacks && "no Bz"], join = (a) => a.filter(Boolean).join(" · ");
    const [full, brief, aloud, tight] = timeAt(m, ms, clock, false), flag = join([full, ...said(true)]), short = join([brief, ...said(false)]), kpIs = kp ? `Kp ${kpLabel(kp.kp)}` : "", bzIs = isFinite(bz) ? `Bz ${signed(bz)} nT` : "";
    const less = tight.length ? [join([tight[0], ...said(false)]), join([tight[0], kpIs, bzIs]), join([tight[0], bzIs || kpIs]), ...tight] : [];   // (on a narrow phone: the sentence over the strip has the forecast's Kp too)
    const words = kp ? kpWord(kp.kp).replace(/ \((G\d)\)/, ", $1") : "", k = m.events.findIndex(e => Math.abs((e.look ?? e.t) - ms) <= 7.5 * MIN);
    const spoken = [`${now ? "Now, " : ""}${aloud}.`, kp ? `${spokenKp(kp.kp)}${forecast ? " in NOAA's forecast" : ""}, ${words}.` : "Kp is not known.",
      isFinite(bz) ? `Bz ${spokenBz(bz)}${ahead ? ", measured at L1 and on its way" : ""}.` : lacks ? "Bz is not known." : "", k >= 0 ? `Event ${k + 1}: ${m.events[k].text}.` : ""].filter(Boolean).join(" ");
    return { flag, short, less, spoken };
  }
  /** One time of the thin line that stands for the strip where its charts are away (js/now-strip.js, paintLine): as stripAt, without readings. */
  function lineAt(m, ms, clock = () => "") {
    const [flag, short, aloud, less] = timeAt(m, ms, clock, true);
    return { flag, short, less, spoken: `${Math.abs(ms - m.t) < MIN ? "Now, " : ""}${aloud}.` };
  }
  const LINE_ABOUT = "The line begins 24 hours ago and ends three days from now. The present is marked on it. The layers on the globe show the time that is picked here, where they have data for it.";
  /** The whole strip in words, for a screen reader: what each part is and what stands in it. */
  function stripAbout(m) {
    const range = (a, b) => { const v = m.rows.filter(r => r.arr > a && r.arr <= b && isFinite(r.bz)).map(r => r.bz); return v.length ? `between ${spokenBz(v.reduce((x, y) => Math.min(x, y))).replace(" nanotesla", "")} and ${spokenBz(v.reduce((x, y) => Math.max(x, y)))}` : ""; };
    const past = range(m.t - DAY, m.t), next = onItsWay(m) ? range(m.t, m.t + m.ahead) : "", k = m.kpMax, p = m.kpNext, by = m.cmes, level = (q) => (kpG(q.k) ? `, ${kpWord(q.k).replace(/ \((G\d)\)/, ", $1")}` : "");
    return ["Kp from 0 to 9, and Bz in nanotesla in GSM coordinates, southward below 0.", `Measured, the last 24 hours: ${k ? `Kp at most ${kpLabel(k.k).replace("−", " minus").replace("+", " plus")}${level(k)}` : "Kp is not known"}; ${past ? `Bz ${past}` : "Bz is not known"}.`,
      next && `Measured at L1, reaching Earth in the next ${Math.round(m.ahead / MIN)} minutes: Bz ${next}.`,
      `NOAA's forecast for the next three days: ${p ? `Kp at most ${kpLabel(p.k).replace("−", " minus").replace("+", " plus")}${level(p)}, ${bothHours(p.t, m.t, m.own)}` : "none here"}.`, forecastLacks(m) && `${forecastLacks(m)}.`,
      by.length ? `${cmesOnStrip(m)[0]}, give or take ${give(by)} hours, NASA DONKI.` : m.donki === "ready" ? "No CME is due at Earth, NASA DONKI." : "",
      m.events.length ? `Events: ${m.events.map((e, i) => `${i + 1}, ${e.text} (${eventTime(e)})`).join("; ")}. Keys 1 to ${m.events.length} go to their moments. The buttons after the strip say what each of them is.` : ""].filter(Boolean).join(" ").replace(/\u00a0/g, " ");
  }

  // ───────────────────────── the lines on the globe ─────────────────────────
  const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], two = (n) => String(n).padStart(2, "0");
  /** "Thu 03–06 UTC": three hours of the next three days. */
  const threeHours = (t) => `${WEEK[new Date(t).getUTCDay()]} ${two(new Date(t).getUTCHours())}–${two(new Date(t + 3 * H).getUTCHours())}\u00a0UTC`;
  /** "today 12–3 PM AKST": the same hours on the reader's own clock, for a reader who does not think in UTC. Zone and kind of clock (12 or 24 hours) are the browser's, or given: { zone, h12 }.
   *  now: for "today", "tonight" (from 6 PM) and "tomorrow". On a clock that goes by UTC, and where a browser does not tell its zone: the hours in UTC. */
  const ZONES = ["en-US", "en-CA", "en-GB", "en-AU", "en-NZ", "en-IN", "en-ZA"], clocks = new Map();   // (a zone has its letters only in the English of its own part of the world: CET is GMT+1 in en-US)
  /** That clock: { h12, at(ms): { h, m, week, day: the number of its day }, zero(ms): whether it shows UTC then, name(ms): the zone's letters }, or null where it always goes by UTC and where the browser does not tell. */
  let here = null, asked = -Infinity;                          // the browser's own, asked for every ten seconds at most: the strip wants it several times a frame while it is dragged
  const browsers = () => { const t = Date.now(); if (!here || Math.abs(t - asked) > 1e4) { const o = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions(); here = { zone: o.timeZone, h12: !!o.hour12 }; asked = t; } return here; };
  function ownClock(own = {}) {
    try {
      const zone = own.zone || browsers().zone, h12 = own.h12 ?? browsers().h12;
      if (!zone || /^(Etc\/)?(UTC|GMT|UCT|Zulu|Universal)$/.test(zone)) return null;
      if (!clocks.has(zone)) clocks.set(zone, { f: new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", weekday: "short", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }), z: ZONES.map(l => new Intl.DateTimeFormat(l, { timeZone: zone, timeZoneName: "short" })) });
      const { f, z } = clocks.get(zone), at = (ms) => { const p = Object.fromEntries(f.formatToParts(ms).map(x => [x.type, x.value])); return { h: +p.hour % 24, m: +p.minute, week: p.weekday, day: Date.UTC(+p.year, p.month - 1, +p.day) / DAY }; };
      const zero = (ms) => { const a = at(ms); return a.day * DAY + a.h * H + a.m * MIN === Math.floor(ms / MIN) * MIN; };   // (London, Dublin and Lisbon in winter. Chrome calls that "GMT+0" in every English)
      const name = (ms) => { if (zero(ms)) return "UTC"; const names = z.map(x => x.formatToParts(ms).find(y => y.type === "timeZoneName").value); return names.find(n => !/^(GMT|UTC)[+\-\u2212]/.test(n)) || names[0]; };
      return at(Date.now()) && { h12, at, zero, name };
    } catch (e) { return null; }
  }
  /** Whether what stands for this time on that clock is UTC itself: then it is written once, as UTC. */
  const asUTC = (c, t) => !c || c.zero(t);
  function ownHours(t, now = Date.now(), own = {}) {
    const c = ownClock(own);
    if (asUTC(c, t) && asUTC(c, t + 3 * H)) return threeHours(t);
    const { h12, at } = c, a = at(t), b = at(t + 3 * H), days = a.day - at(now).day;
    const part = (x) => (x.h < 12 ? "AM" : "PM"), hour = (x) => (h12 ? `${x.h % 12 || 12}${x.m ? `:${two(x.m)}` : ""}` : `${two(x.h)}:${two(x.m)}`);
    const [za, zb] = [t, t + 3 * H].map(c.name), turns = za !== zb;   // (the clocks are changed within these hours: each end has its own letters)
    if (t <= now && now < t + 3 * H) return `now until ${hour(b)}${h12 ? `\u00a0${part(b)}` : ""}\u00a0${zb}`;   // (they can have begun yesterday: "Mon 10 PM–1 AM" would be next Monday's)
    return `${days === 0 ? (a.h >= 18 ? "tonight" : "today") : days === 1 ? "tomorrow" : a.week} ${hour(a)}${h12 && (turns || part(a) !== part(b)) ? `\u00a0${part(a)}` : ""}${turns ? `\u00a0${za}` : ""}–${hour(b)}${h12 ? `\u00a0${part(b)}` : ""}\u00a0${zb}`;
  }
  /** The number of the day that a time lies in, on that clock or in UTC; and its date, "Jan 19". */
  const dayOf = (c, t) => (c ? c.at(t).day : Math.floor(t / DAY)), dateOf = (n) => day(n * DAY).replace(" ", "\u00a0");
  const ownDate = (t, own = {}) => dateOf(dayOf(ownClock(own), t));
  /** One time on that clock: "7:53 PM AKST", and where it is another day there "tomorrow 1 PM AKST", "Sun 1 PM AKST", and from a week on "Jan 19, 11 PM AKST". On a clock that goes by UTC: "04:53 UTC",
   *  "tomorrow 22:00 UTC". hour: to the full hour, for what is known to some hours only. Not where that lies on another day than the time itself, nor, for a time that has passed, where it is still to come. */
  function ownTime(t, now = Date.now(), own = {}, hour = false) {
    const c = ownClock(own), full = Math.round(t / H) * H, ms = hour && dayOf(c, full) === dayOf(c, t) && !(t <= now && full > now) ? full : t, a = c ? c.at(ms) : null;
    const on = dayOf(c, ms), days = on - dayOf(c, now), day_ = days === 0 ? "" : days === 1 ? "tomorrow " : days === -1 ? "yesterday " : days > 1 && days < 7 ? `${WEEK[new Date(on * DAY).getUTCDay()]} ` : `${dateOf(on)}, `;
    return `${day_}${asUTC(c, ms) ? utc(ms) : c.h12 ? `${a.h % 12 || 12}${a.m || !hour ? `:${two(a.m)}` : ""}\u00a0${a.h < 12 ? "AM" : "PM"}\u00a0${c.name(ms)}` : `${two(a.h)}:${two(a.m)}\u00a0${c.name(ms)}`}`;
  }
  /** The same for what comes within hours, the next minute from L1 or an hour of a forecast: "12:19 AM AKST" a few minutes before midnight, for "tomorrow 12:19 AM" sounds like the night after. The day stands with it from six hours on. */
  const soonTime = (t, now = Date.now(), own = {}) => (t > now && t - now < 6 * H ? ownTime(t, t, own) : ownTime(t, now, own));
  /** "about" before the hour and after its day: "tomorrow about 1 PM AKST", "Dec 30, about 16:40 UTC". s: a text that begins with a time of these. sentence: "on Sunday about 1 PM AKST" in place of "Sun about 1 PM AKST". */
  const about = (s, sentence = false) => s.replace(/^(?:(?:yesterday|today|tonight|tomorrow|(Sun|Mon|Tue|Wed|Thu|Fri|Sat)) |[A-Z][a-z]{2}[ \u00a0]\d+, )?/, (day_, week) => `${sentence && week ? `on ${LONG[WEEK.indexOf(week)]} ` : day_}about `);
  /** The day on that clock, in a sentence: "today", "tomorrow", "on Sunday", and from a week on "about Jan 19". */
  function ownDay(t, now = Date.now(), own = {}) {
    const c = ownClock(own), on = dayOf(c, t), days = on - dayOf(c, now);
    return days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : days > 1 && days < 7 ? `on ${LONG[new Date(on * DAY).getUTCDay()]}` : `about ${dateOf(on)}`;
  }
  /** The days of several times on that clock, in a sentence: "tomorrow", "on Thursday and Friday", "from today to Friday". A time that has passed counts as today, for what is said of it is that it may still come; past: it
   *  does not. */
  function ownDays(times, now = Date.now(), own = {}, past = false) {
    const D = [...new Map(times.map(t => (past ? t : Math.max(t, now))).sort((a, b) => a - b).map(t => [dayOf(ownClock(own), t), t])).values()].map(t => ownDay(t, now, own)), bare = (s) => s.replace(/^(on|about) /, "");
    return D.length < 2 ? D.join("") : D.length === 2 ? `${D[0]} and ${bare(D[1])}` : `from ${bare(D[0])} to ${bare(D[D.length - 1])}`;
  }
  /** Whether a time is still to come, and the reader has a clock of his own for it. */
  const coming = (t, now, own) => t > now && !asUTC(ownClock(own), t);
  /** The time that the globe or a view shows: one that is still to come "tonight 7:30 PM AKST", "tomorrow 1:10 AM AKST", a past one "Dec 22, 21:00 UTC". */
  function shownTime(t, now, own) {
    if (!coming(t, now, own)) return inUTC(t);
    const c = ownClock(own), s = ownTime(t, now, own);
    return dayOf(c, t) === dayOf(c, now) ? `${c.at(t).h >= 18 ? "tonight" : "today"} ${s}` : s;
  }
  /** One time on both clocks, for an opened part: "Thu 1:10 PM AKST (Dec 24, 22:10 UTC)". To the minute on both: a full hour on one of them would look like a wrong conversion. In UTC alone where that is the reader's. */
  const bothTimes = (t, now, own) => { const mine = ownTime(t, now, own), u = inUTC(t); return /UTC$/.test(mine) ? u : `${mine} (${u})`; };
  const inUTC = (t) => `${day(t)}, ${utc(t)}`;
  /** The same without the day where that is today's in UTC. */
  const nearUTC = (t, now) => (Math.floor(t / DAY) === Math.floor(now / DAY) ? utc(t) : inUTC(t));
  /** One near time on both clocks, to the minute: "8:18 PM AKST (05:18 UTC)", with the day in UTC where that is not today's there. u: what stands where the reader's clock goes by UTC, and once the time has passed.
   *  dayed: with the reader's day also within six hours, as a warning's end has it. */
  const bothMinutes = (t, now, own, u = utc(t), dayed = false) => (coming(t, now, own) ? `${(dayed ? ownTime : soonTime)(t, now, own)} (${nearUTC(t, now)})` : u);
  /** Both: "today 12–3 PM AKST (Fri 21–00 UTC)". */
  const bothHours = (t, now, own) => { const mine = ownHours(t, now, own), utcs = threeHours(t); return mine === utcs ? utcs : `${mine} (${utcs})`; };
  /** The name of a line on the globe (js/now-light.js), about five words, and what it says in full where the pointer is on it. The solid one says how far the aurora comes down. From where
   *  it may be seen the sentence of the day says in degrees, so the dashed one has no number. what: "over", "sight" or "ahead"; low: the |latitude| to which it comes down where it is
   *  dark; typical: that of the oval for a Kp, not of OVATION's forecast; kp; t: the hours of "ahead" begin. */
  const to = (low, south, about) => `${about ? "about " : ""}${A.degree(low)}°\u00a0${south ? "S" : "N"}`;
  function lineName({ what, typical = false, low, south, kp = NaN, t = NaN, now, own }) {
    if (what === "ahead") return `may be seen ${ownHours(t, now, own)}`;
    if (what === "over") return typical ? `typical oval for Kp ${kpLabel(kp)}` : `aurora may reach ${to(low, south)}`;
    return typical ? "may be seen from about here" : "may be seen from here";
  }
  function lineSays({ what, typical = false, low, south, kp = NaN, t = NaN, now, own }) {
    const down = south ? "as far north as" : "down to";
    if (what === "ahead") return `NOAA forecasts a G${kpG(kp)} storm ${bothHours(t, now, own).replace(/^(?!now )/, "for ")}. Aurora may then be seen ${kp >= STRONG ? "at least from here" : "from about here"}. It is dark here then.`;
    if (what === "over") return typical ? `The oval that is typical for Kp ${kpLabel(kp)}. It comes ${down} ${to(low, south, true)}.` : `Aurora may be overhead ${down} ${to(low, south)}, by the forecast.`;
    return typical ? "Aurora may be seen from about here. This line goes by Kp alone." : "Aurora may be seen from here under a clear sky.";
  }

  // ───────────────────────── the key of the globe ─────────────────────────
  /** What the light on the globe is. oval: { kp, assumed } of the statistical oval where it stands in; m: { t: the present, own }. title: its hour in UTC; both: on both clocks. */
  const HOLLOW = "no picture";                                 // an open mark among the cameras', in the key
  const keyText = (v, oval, m = {}) => (v.forecast ? { chance: "chance of aurora overhead, ", time: `forecast for ${dueAt(m, v.forecast.at)}`, short: `green: chance of aurora, ${dueAt(m, v.forecast.at)}`, both: `forecast for ${bothMinutes(v.forecast.at, m.t, m.own)}`, ...inTitle(m, v.forecast.at > m.t && `Forecast for ${utc(v.forecast.at)}`) }
    : { oval: `typical oval for ${oval.assumed ? "an assumed " : ""}Kp ${kpLabel(oval.kp)}` });

  /** The cameras whose picture is still to come (q: js/leo-sky.js, comingOf), in the key; "" where all are there. any: some picture is on show. */
  const camerasText = (q, any) => (!q ? "" : q.n > 0 && any ? `${q.n} more camera${q.n > 1 ? "s" : ""} to come` : q.n > 0 ? `${q.n} camera picture${q.n > 1 ? "s" : ""} to come`
    : q.lists === "wait" ? "asking for camera pictures" : q.lists === "failed" ? "the cameras' server does not answer, asking again" : "");

  /** The rings round the cameras in the key: what they are, and the words of their signs (js/airsky.js KEY). */
  const RINGS = { what: "cloud, by airports:", clear: "clear", few: "few", sct: "scattered", bkn: "broken", ovc: "overcast", hidden: "sky hidden", low: "none below 1,500 m", snow: "snow", rain: "rain" };

  const api = { lineName, lineSays, threeHours, ownHours, bothHours, ownClock, ownTime, soonTime, about, ownDay, ownDays, ownDate, shownTime, coming, asUTC, byUTC, watchDay, passed, bothTimes, bothMinutes, inUTC, RINGS, HOLLOW, utc, ago, an, kpHours, updated, tonight, sentence, sentenceAt, stateNow, lines, windLine, windSays, craftLine, awaited, again, aheadName, place, cloud, clouds, glance, cold, row, best, reads, smallLine, drawnAt, skySays, dueAt, MARKED, DRAWN, cloudsBy, distance, auroraPart, cmePart, peakSays, quietDay, lookedText, strip, stripAt, stripAbout, lineAt, LINE_ABOUT, eventShort, eventLine, bzAt, keyText, camerasText, FORECAST_OLD };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.NowWords = api;
})(typeof window !== "undefined" ? window : globalThis);

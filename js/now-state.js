/* The state of the present (app.html?t=now) as one plain object, read from the feeds' answers: Kp and its storm level, the
 * wind at Earth and on its way, the Sun's X-rays and protons, what is forecast, and what the last day did.
 *
 *   NowState.read({ N, sun, CME, t }) → m
 *     N    js/hso-now.js's HSO_NOW: its answers (data), the state of each feed, and the wind by the time it reaches Earth
 *     sun  js/cme.js's model of DONKI's CMEs and shocks, or null before there is one; CME: that file's functions
 *     t    the present [ms]
 *
 * No drawing, no request, no text and no clock of its own, so tools/conditions_check.js can run it in node on the same
 * answers the page gets. The numbers' levels and the list of the day are js/now-rules.js's; the words are js/now-words.js's.
 */
(function (root) {
  "use strict";
  const R = root.NowRules || require("./now-rules.js");
  const MIN = 60e3, H = 3600e3, DAY = 24 * H;
  const last = (a) => (a && a.length ? a[a.length - 1] : null);
  const highest = (a, of) => a.reduce((b, q) => (!b || of(q) > of(b) ? q : b), null);

  /** NOAA's S level of the last six hours' protons, and when: the minute that level was reached. A storm that was already on
   *  when the file begins has no such minute here, so it stands where it was highest, with that value. null: no storm. */
  function radiation(protons) {
    const top = highest(protons || [], q => q.v), level = top ? R.protonS(top.v) : 0;
    if (!level) return null;
    const first = protons.findIndex(q => R.protonS(q.v) >= level);
    return first > 0 ? { level, t: protons[first].t, src: "NOAA, GOES" } : { level, t: top.t, flux: top.v, src: "NOAA, GOES" };
  }

  /** Minutes missing between two of the wind for which the model magnetopause is taken to have stayed on its side of the orbit. Past that nothing is known of it. It is a
   *  gap in the measurement that counts: wind that slows down by 150 km/s from one minute to the next reaches Earth with seven minutes between the two, and none is missing. */
  const GAP = 5 * MIN;
  /** When the model magnetopause lay inside geosynchronous orbit in the last 24 hours: the longest run with ten minutes or more inside, { from, to, more }, `to` null
   *  while it still lies there; more: a gap in the wind bounds the run, so it may have lasted longer. rows: the wind by its arrival. standoff(row) → R_E.
   *  measured: all minutes by their time at L1, also those that faster wind caught on the way. Without them a gap is told from the arrivals alone.
   *  A minute counts where its pressure and its B_z are measured. A few minutes outside do not end a run, and do not add to its ten; nor does the time since its last minute. */
  function insideGeo(rows, standoff, limit, t, measured = []) {
    const runs = [], known = (q) => isFinite(q.dp) && isFinite(q.bz), part = new Map();   // part: the minutes at L1 → which unbroken part of the measurement they are of
    measured.filter(known).forEach((q, i, l) => part.set(q.t, i && q.t - l[i - 1].t <= GAP ? part.get(l[i - 1].t) : i));
    const unbroken = (a, b) => part.has(a) && part.get(a) === part.get(b);
    let run = null, was = null, next = null;                   // was: the last minute that is known, { t, r, l1 }; next: the first still on its way
    const end = (more) => { if (run) runs.push({ ...run, more: run.more || more }); run = null; };
    for (const q of rows) {
      if (!known(q)) continue;
      if (q.arr > t + R.HERE) { next = q; break; }
      const r = standoff(q);
      if (!isFinite(r)) continue;
      const gap = !was || (q.arr - was.t > GAP && !unbroken(was.l1, q.t));
      if (gap) end(!!was && was.r < limit);
      if (r < limit) {
        if (!run) run = { from: q.arr, to: q.arr, in: 0, more: gap };
        else { if (was.r < limit) run.in += q.arr - was.t; run.to = q.arr; }
      } else if (run && q.arr - run.to > 10 * MIN) end(false);
      was = { t: q.arr, r, l1: q.t };
    }
    const now = !!was && (t - was.t <= GAP || (!!next && unbroken(was.l1, next.t))), still = now && was.r < limit ? run : null;
    if (!still && was) end(!now && was.r < limit);
    const out = runs.map(({ from, to, in: n, more }) => ({ from, to, n, more })).concat(still ? { from: still.from, to: null, n: still.in, more: still.more } : []);
    const top = highest(out.filter(q => q.n >= 10 * MIN), q => (q.to ?? t) - q.from);
    return top && { from: top.from, to: top.to, more: top.more };
  }

  function read({ N, sun, CME, t }) {
    const D = N.data, state = (k) => N.state[k];
    /** Still asked for: no answer yet, and none refused. */
    const asked = (k) => !state(k) || !state(k).fails;
    const age = (k) => { const s = state(k); return s && isFinite(s.newest) ? t - s.newest : Infinity; };
    /** An answer whose newest sample is not older than that feed may be. */
    const fresh = (k) => !!state(k) && !!state(k).fetched && age(k) <= N.feeds[k].stale;
    /** What a line says of a file that is not in: null while it has only just been asked for; { late } once that takes long; { next } where it did not
     *  come: when it is asked for again [ms], NaN while it is. */
    const lack = (k) => {
      const s = k === "field" ? N.days && { ...N.days.mag, loading: N.days.mag.asked } : state(k);   // (field: the wind's own file of its magnetic field)
      if (!s || (!s.fails && !(s.loading && t - s.since > N.SLOW))) return null;
      return s.fails ? { next: s.loading ? NaN : s.next } : { late: true };
    };
    const m = { t, asked, fresh, lack };

    // ── whether NOAA answers at all ──
    const main = ["rtsw", "kp", "kpEst", "scales", "aurora"];
    m.silent = !main.some(k => state(k) && state(k).fetched);
    m.asking = m.silent && main.some(asked);

    // ── NOAA's three scales now ──
    const kp = N.kpNow(t);                                    // the last full three hours, or the running ones once they are as high
    m.kp = kp ? kp.kp : NaN;
    m.kpHours = kp;                                           // { from, to, so: they still run, by: NOAA's list or its estimate }
    // why there is none: the newest that NOAA has, too long ago for the present; or an answer still to come
    m.kpLast = kp ? null : N.kpLast(t);
    m.kpWait = !kp && !m.kpLast && ["kp", "kpEst"].some(k => asked(k) && !(state(k) && state(k).fetched));
    m.xray = fresh("xray") ? last(D.xray) : null;
    m.protons = fresh("prot") ? last(D.prot) : null;
    // (NOAA's own G level follows its 1-minute Kp, which starts again with every three hours: the higher of the two holds)
    Object.assign(m, R.levels({ kp: m.kp, scaleG: fresh("scales") && D.scales ? D.scales.now.G : 0, xray: m.xray ? m.xray.v : NaN, protons: m.protons ? m.protons.v : NaN }));
    // when NOAA last answered: what the page says of its own age (CCMC's model run is not NOAA's)
    m.updated = Math.max(...Object.entries(N.state).map(([k, s]) => (k !== "swmf" && s && s.fetched) || -Infinity));

    // ── the wind: at Earth now, and on its way from L1 ──
    const rows = m.rows = N.rows(), here = N.atNose(t), l1 = N.newestRow();
    m.l1 = l1;                                                // the newest minute at L1
    // the wind is measured, what times its way to Earth is not in: its "speed", or the spacecraft's position, still "asked" for or not to be had ("none")
    m.untimed = l1 && fresh("rtsw") ? N.untimed() : null;
    m.wind = here ? { t: here.row.t, v: here.v, n: here.n, bz: here.bz } : null;
    const arrived = !!here && here.row.arr + 30e3 > t - 10 * MIN;
    m.windOK = fresh("rtsw") && arrived;
    // none has arrived yet, or none since a gap at L1: the first minute that will
    m.comes = arrived ? null : rows.find(r => r.arr > t + R.HERE) || null;
    m.lag = l1 && isFinite(l1.arr) ? (l1.arr - l1.t) / MIN : NaN;                       // minutes from L1 to Earth
    m.ahead = rows.length ? Math.max(0, rows[rows.length - 1].arr - t) : 0;             // how far ahead the wind is measured [ms]
    // the changes that matter (js/now-rules.js, fronts): those of the last day, and the next one on its way
    const fronts = R.fronts(N.minutes(), t, DAY);
    m.windKnown = rows.some(r => r.arr < t - 12 * H);         // enough of the day to speak of it
    m.front = m.windOK ? fronts.find(q => q.arr > t) || null : null;
    // the model magnetopause (Shue et al. 1998) for the wind at Earth
    const standoff = (n, v, bz) => N.shueR0(Math.max(N.flowPressure(n, v), 0.01), isFinite(bz) ? bz : 0);
    m.standoff = here && isFinite(here.n) && isFinite(here.v) ? standoff(here.n, here.v, here.bz) : NaN;
    m.geo = N.GEO_RE;

    // ── what is forecast ──
    m.kpNext = highest((D.kpFc || []).filter(b => b.t + 3 * H > t && b.t < t + 3 * DAY), b => b.k);   // with the hours that run
    m.watches = (D.alerts || []).filter(a => a.kind === "watch" && a.gDays).map(a => ({ issued: a.issued, days: a.gDays }));
    m.warnings = (D.alerts || []).filter(a => a.kind === "warning" && a.k >= 5 && isFinite(a.until)).map(a => ({ k: a.k, more: a.kMore, until: a.until }));
    m.protonWarning = highest((D.alerts || []).filter(a => a.kind === "warning" && a.s > 0 && a.until > t), a => a.s);
    m.donki = !sun ? "idle" : sun.status === "loading" && isFinite(sun.read) ? "ready" : sun.status;   // idle, loading, ready or unreachable; asked again, the last list holds
    m.donkiRead = sun && isFinite(sun.read) ? sun.read : NaN; // when DONKI's list was read
    m.cmes = sun && CME ? CME.toEarth(sun.cmes, sun.shocks, t) : [];

    // ── what the last day did ──
    const day = (q) => q > t - DAY && q <= t;
    m.flaresKnown = !!D.flares;
    const flares = R.flaresOf(D.flares, D.flare, t);           // with the one that NOAA's list of the week does not have yet
    m.flare = highest(flares.filter(q => day(q.maxT)), q => R.classFlux(q.max));
    const blocks = N.kpBlocks(t);
    m.kpRun = blocks.find(b => b.running) || null;
    m.kpMax = R.kpHighest(blocks, t);
    m.kpKnown = !!m.kpMax && m.kpMax.whole;
    const inside = insideGeo(rows, (q) => N.shueR0(Math.max(q.dp, 0.01), q.bz), N.GEO_RE, t, N.minutes());
    const left = m.cmes.map(x => ({ start: x.cme.start, speed: x.cme.analysis.speed, arrival: x.arrival, glancing: x.glancing }));
    const all = R.happened({ now: t, fronts: fronts.filter(q => q.arr <= t), watches: m.watches, kp: blocks, reached: D.kpReached || [], flares, left,
      shocks: sun ? sun.shocks : [], inside: inside ? [inside] : [], sMax: radiation(D.prot) }).past;
    // six at most: the heaviest, then in the order of time, the newest first
    m.events = all.slice().sort((a, b) => b.w - a.w || b.t - a.t).slice(0, 6).sort((a, b) => b.t - a.t);
    return m;
  }

  const api = { read, radiation, insideGeo };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.NowState = api;
})(typeof window !== "undefined" ? window : globalThis);

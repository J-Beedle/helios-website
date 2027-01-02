/* Helios Live in real time (app.html?t=now): the HSO screen at the present, following the clock, for people watching
 * space weather and for mission operations.
 *
 * What it adds to the any-moment page (which it leaves alone when the address names a moment):
 *   - NOAA SWPC's real-time solar wind (RTSW, 1-minute, the active L1 source), carried to the bow-shock nose, as the
 *     wind that sizes the drawn magnetopause and bow shock (hso-live.js asks HSO_NOW.wind() in place of OMNI);
 *   - NOAA's Kp (3-hour planetary and the 1-minute estimate) and the NOAA G/S/R scales;
 *   - CCMC's real-time SWMF run's magnetopause standoff (a model), for comparison;
 *   - the Now panel: the read-out, the model's region for each drawn spacecraft, what is and is not available now,
 *     and when each feed was last fetched and how old its newest sample is.
 *
 * A polite client: one request per feed per refresh (the solar wind's full-day pair excepted, two files every 10 min, and
 * the last hour's file beside them where one of the two failed or is late), and no feed that answers more often than once a
 * minute. One that failed is asked again after 5 s, then after pauses that double, to 30 min (RETRY); after a refusal that
 * asks for less (HTTP 403, 429) not before a minute, nor before the time it names, whoever asks (HELD). A request that has no answer after 10 s has
 * a second one beside it (getText). Nothing is fetched while the tab is hidden. Everything downloaded is treated as untrusted: numbers are range-checked, names pattern-checked, and
 * nothing from a feed is put into the page as markup.
 *
 * Runs after app-page.js and before hso-live.js; hso.js hands it the drawn view (window.HSO_STAGE) once it is up.
 */
(function () {
  "use strict";

  const q = new URLSearchParams(location.search);
  if ((q.get("t") || "").trim().toLowerCase() !== "now" || window.HSO_GATED) return;
  const SOLO = q.has("solo");

  // ── the moment the page opened on, to the minute; the view's clock runs two hours either side of it ──
  const AT = window.HSO_NOW_AT || Math.floor(Date.now() / 60000) * 60000;
  const HALF = 7200, SPAN = 2 * HALF, T0 = AT - HALF * 1000;
  const RE_KM = 6371.2, MIN = 60e3, STALE = 15 * MIN;
  const SWPC = "https://services.swpc.noaa.gov";
  const ISWA = "https://iswa.ccmc.gsfc.nasa.gov/hapi/data";
  let only = null, onlyTitle = "";                              // with the globe view (js/now-globe.js): the sections asked for
  let panel = null, open = true, stage = null, failed = false;   // the Now panel; the drawn view, once hso.js has it up

  // ───────────────────────── small helpers ─────────────────────────
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const pad = (n) => String(n).padStart(2, "0");
  const hm = (ms) => { const d = new Date(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const hms = (ms) => { const d = new Date(ms); return `${hm(ms)}:${pad(d.getUTCSeconds())}`; };
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = (ms) => { const d = new Date(ms); return `${d.getUTCDate()} ${M[d.getUTCMonth()]}`; };
  /** "3 min", "1 h 05 min": how long ago (or ahead, for a negative age). */
  function age(ms) {
    const s = Math.round(Math.abs(ms) / 1000), sign = ms < 0 ? "in " : "";
    if (s < 90) return `${sign}${s} s`;
    const m = Math.round(s / 60);
    return m < 90 ? `${sign}${m} min` : `${sign}${Math.floor(m / 60)} h ${pad(m % 60)} min`;
  }
  /** A number from an untrusted feed: finite and inside [lo, hi], else NaN. */
  const num = (x, lo, hi) => { const v = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN; return isFinite(v) && v >= lo && v <= hi ? v : NaN; };
  /** An ISO time from a feed ("2026-11-12T14:03:00", with or without Z), as ms; anything else NaN. */
  const tagMs = (s) => (typeof s === "string" && /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?Z?$/.test(s.trim()) ? Date.parse(s.trim().replace(" ", "T").replace(/Z?$/, "Z")) : NaN);
  const name = (s) => (typeof s === "string" && /^[A-Za-z0-9 _-]{1,20}$/.test(s) ? s : null);
  const f = (v, d) => (isFinite(v) ? v.toFixed(d) : "—");
  const sg = (v, d) => (isFinite(v) ? `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}` : "—");
  /** Kp in NOAA's thirds: 0.67 → "1−", 1.33 → "1+". */
  const kpThirds = (k) => { if (!isFinite(k)) return "—"; const r = Math.round(k * 3) / 3, n = Math.round(r); const d = Math.round((r - n) * 3); return `${n}${d > 0 ? "+" : d < 0 ? "−" : "o"}`; };

  /** One GET as text: no credentials, revalidated with the server (the files say max-age=60), 25 MB at most. Its answer has 30 s to begin, and 30 s more to
   *  come in. Where none has begun after SECOND, it is asked for once more beside it, and the first whole answer is taken. The second goes past
   *  the browser's store: Chrome lets one request at a time write an address there, and held the second back for 20 s, until the first was given up. (Until 2026-12-29 a request that
   *  hung as the page opened left its line empty for 30 s, and then for the 2 to 60 minutes to the next try.) */
  const SECOND = 10e3;
  /** The addresses that refused, each with the time before which nothing asks for it again: { until [ms], said }. getText keeps to it for every caller, at the opening
   *  too: it is kept with the browser, for the page opens afresh every two hours. The time a refusal names is kept to for HELD_MOST at most. That is longer than
   *  a server asks for in earnest, and a header that is wrong ("in the year 2099") does not leave the page without a file for longer than a quarter of a day. */
  const { HELD_MOST, retryAfter } = window.NowRules, HELD_KEY = "helios-now-held", HELD = new Map();
  try {
    const kept = JSON.parse(localStorage.getItem(HELD_KEY) || "{}");
    for (const k of Object.keys(kept).slice(0, 50)) { const u = kept[k] && kept[k].until; if (u > Date.now() && u <= Date.now() + HELD_MOST) HELD.set(k, { until: u, said: /^HTTP \d{3}$/.test(kept[k].said) ? kept[k].said : "refused" }); }
  } catch (e) { /* none kept */ }
  const address = (url) => url.split("?")[0], heldFor = (url) => {
    const h = HELD.get(address(url)), left = h ? h.until - Date.now() : 0;
    if (left > HELD_MOST) HELD.delete(address(url));           // (the computer's clock was set back: the time is no longer a time to wait for)
    return left > HELD_MOST ? 0 : Math.max(0, left);
  };
  function hold(url, rest, said) {
    const until = Date.now() + rest, was = HELD.get(address(url));
    if (was && was.until >= until) return;
    HELD.set(address(url), { until, said });
    for (const [k, h] of HELD) if (h.until <= Date.now()) HELD.delete(k);
    try { localStorage.setItem(HELD_KEY, JSON.stringify(Object.fromEntries(HELD))); } catch (e) { /* this visit only */ }
  }
  async function once(url, stop, begun, cache) {
    let timer = setTimeout(() => stop.abort(new Error("no answer")), 30e3);
    try {
      const r = await fetch(url, { cache, credentials: "omit", signal: stop.signal });
      begun(); clearTimeout(timer); timer = setTimeout(() => stop.abort(new Error("the answer broke off")), 30e3);
      if (r.status === 404) return { status: 404, text: await r.text().catch(() => "") };
      if (!r.ok) {
        const less = r.status === 429 || r.status === 403, rest = Math.max(less ? MIN : 0, retryAfter(r.headers, Date.now())), said = `HTTP ${r.status}`;
        if (rest) hold(url, rest, said);
        throw Object.assign(new Error(said), { rest });
      }
      const text = await r.text();
      if (text.length > 25e6) throw new Error("answer too large");
      return { status: r.status, text };
    } finally { clearTimeout(timer); }
  }
  /** What a caller is told while an address is held: the refusal, and how long it still holds. */
  const refusal = (url) => Object.assign(new Error(HELD.get(address(url)).said), { rest: heldFor(url) });
  async function getText(url) {
    if (heldFor(url)) throw refusal(url);
    const stops = [], go = () => { const stop = new AbortController(); stops.push(stop); return once(url, stop, () => clearTimeout(late), stops.length > 1 ? "no-store" : "no-cache"); };
    let late = 0;
    // (never where the first has begun to answer: the race is then the first's; nor where the tab is hidden by then, or the address refused elsewhere)
    const second = new Promise((r) => { late = setTimeout(() => { if (document.visibilityState !== "hidden" && !heldFor(url)) r(go()); }, SECOND); });
    second.catch(() => {});
    const first = go();
    try {
      return await Promise.race([first.catch((e) => { if (stops.length < 2) throw e; return second; }), second.catch(() => first)]);
    } catch (e) { throw heldFor(url) ? refusal(url) : e; }     // (both failed: a refusal of either holds, whichever came last)
    finally { clearTimeout(late); for (const s of stops) s.abort(); }
  }
  /** The pause after the nth failure in a row [ms]: 5, 10, 20, 40 s and so on, to 30 minutes; and no shorter than the refusal asks for, also beyond those. */
  const RETRY = 5e3, pause = (n, e, from = RETRY) => Math.max(Math.min(from * 2 ** (n - 1), 30 * MIN), (e && e.rest) || 0);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const getJSON = async (url) => { const { status, text } = await getText(url); if (status === 404) throw new Error("HTTP 404"); return JSON.parse(text); };

  // ───────────────────────── the boundary formulas the view draws (hsoview.js, MagnetosphereModel.swift) ─────────────────────────
  /** OMNI's flow pressure, nPa: 2×10⁻⁶ n V² (n in cm⁻³, V in km/s; the factor allows for ~4% alphas). */
  const flowPressure = (n, v) => (n > 0 && v > 0 ? 2e-6 * n * v * v : NaN);
  /** Shue et al. (1998) standoff, R_E. */
  const shueR0 = (dp, bz) => (10.22 + 1.29 * Math.tanh(0.184 * (bz + 8.14))) * Math.pow(dp, -1 / 6.6);
  /** Jelínek et al. (2012) bow-shock nose, R_E. */
  const jelinekR0 = (dp) => 15.02 * Math.pow(dp, -1 / 6.55);
  const GEO_RE = 6.6;

  // ───────────────────────── the real-time solar wind: NOAA SWPC RTSW ─────────────────────────
  /* What NOAA gives, each value with whose it is. By the minute at L1, the plasma (wind) and the field (mag) apart, for SWPC may take the two from two monitors;
   * and by the product they came in: `day`, the day's two files, which name the monitor of each row, and `hour`, the last hour's file, which names none and has SWPC's
   * own propagated time. Nothing is written over by another product, so the order in which they come does not matter. And `bad`: what the day's files flag
   * (overall_quality: 0 = normal, 1 = suspect, 2 = error, as NOAA's archive describes the column). A part of it: { srcs: whose rows were flagged, of }.
   * A part: { its quantities, src: the monitor, tSwpc: SWPC's propagated time for these very values [ms], of: the newest minute of the answer it came in }. */
  const minutes = new Map(), PART = { wind: ["v", "vx", "n", "temp"], mag: ["bx", "by", "bz", "bt"] };
  // the rows made of them, by their time at L1 (propagate): { t, v, vx, n, temp, bx, by, bz, bt (nT, GSM; Bx is the same in GSE), dp, rbs, arr (arrival at the
  // bow-shock nose, ms), src, how, xL1, tSwpc: the plasma's (the field's where it is alone), srcB: whose field it is, tB, xB: where another monitor's: when it measured it, and where;
  // lent, lentB: { by: the monitor } whose speed the minute, or its field, travels at where its own monitor measured none about then }
  let rows = [], activeSrc = null;
  const minuteOf = (t) => { let m = minutes.get(t); if (!m) minutes.set(t, m = { day: {}, hour: {}, bad: {} }); return m; };
  /** One part of a minute from one product. A later answer of the same product replaces it (NOAA corrects its values), an older copy of the file does not. Nor does an
   *  older copy bring back what a newer one has flagged. */
  function put(t, product, part, q, of) {
    const m = minuteOf(t), b = product === "day" && m.bad[part];
    if (b && b.of > of && b.srcs.includes(q.src)) return;
    if (!m[product][part] || of >= m[product][part].of) m[product][part] = { ...q, of };
  }
  /** The rows of one answer, one a minute, whatever their order in it (#35). An answer can hold a minute twice: NOAA's day of plasma of 2026-12-29 has 03:44 once measured and
   *  once empty, both SOLAR1's, active, of quality 0 and of one sample, so that nothing of NOAA's own tells the two apart. The first is, in this order: the row that has what the
   *  page needs (lead: the speed, Bz); the monitor that has more such minutes in the answer, then its name; the row with more quantities; with more samples; and of two that still
   *  contradict each other the one with the lower values, from the first quantity on. That last step is a rule and no judgment: it makes every reading of the file the same.
   *  What the first lacks is taken from the other rows of its monitor that agree with it in all that both have. A row that contradicts it, or another monitor's, adds nothing.
   *  got: [t, its quantities with src and samples] of each row. */
  function settle(got, keys, lead) {
    const by = new Map(), often = new Map(), has = (q, k) => isFinite(q[k]), count = (q, of) => of.filter(k => has(q, k)).length;
    for (const [t, q] of got) { if (by.has(t)) by.get(t).push(q); else by.set(t, [q]); if (count(q, lead)) often.set(q.src, (often.get(q.src) || 0) + 1); }
    const order = (a, b) => count(b, lead) - count(a, lead) || (often.get(b.src) || 0) - (often.get(a.src) || 0) || (a.src === b.src ? 0 : String(a.src) < String(b.src) ? -1 : 1)
      || count(b, keys) - count(a, keys) || b.samples - a.samples || keys.reduce((d, k) => d || (has(a, k) && has(b, k) ? a[k] - b[k] : has(b, k) - has(a, k)), 0);
    return [...by].map(([t, list]) => {
      const [first, ...more] = list.sort(order), q = { ...first };
      for (const o of more) if (o.src === q.src && keys.every(k => !has(o, k) || !has(q, k) || o[k] === q[k])) for (const k of keys) if (!has(q, k)) q[k] = o[k];
      return [t, q];
    });
  }
  /** The full day (rtsw_wind_1m + rtsw_mag_1m, either of them or both): the active source's rows only, flagged rows
   *  (overall_quality ≠ 0) left out. Which they were is kept: the last hour's file has the same values without the flag (partOf). → how many rows were taken. */
  function takeDay(wind, mag) {
    let n = 0;
    for (const [part, list, read] of [
      ["wind", wind, (r) => ({ samples: num(r.proton_sample_size, 0, 1e6) || 0, v: num(r.proton_speed, 50, 3500), vx: num(r.proton_vx_gse, -3500, 500), n: num(r.proton_density, 0, 1000), temp: num(r.proton_temperature, 0, 1e9) })],
      ["mag", mag, (r) => ({ samples: num(r.sample_size, 0, 1e6) || 0, bx: num(r.bx_gsm, -1000, 1000), by: num(r.by_gsm, -1000, 1000), bz: num(r.bz_gsm, -1000, 1000), bt: num(r.bt, 0, 1000) })]]) {
      const got = [], flagged = []; let of = -Infinity;
      for (const r of Array.isArray(list) ? list : []) {
        const t = tagMs(r && r.time_tag); if (!isFinite(t)) continue;
        of = Math.max(of, t);
        if (r.active !== true) continue;
        if ((r.overall_quality ?? 0) !== 0) { flagged.push([t, name(r.source)]); continue; }
        got.push([t, { ...read(r), src: name(r.source), tSwpc: NaN }]);
      }
      const day = new Map(settle(got, PART[part], part === "wind" ? ["v"] : ["bz"]));
      // a minute held from an earlier answer that NOAA has flagged since: this answer is the newer one, and it has no value of it
      for (const [t, src] of flagged) { const m = minutes.get(t); if (!day.has(t) && m && m.day[part] && m.day[part].src === src) day.set(t, { ...Object.fromEntries(PART[part].map(k => [k, NaN])), src, tSwpc: NaN }); }
      for (const [t, q] of day) put(t, "day", part, q, of);
      for (const [t, src] of flagged) { const m = minuteOf(t), b = m.bad[part]; if (!b || of > b.of) m.bad[part] = { srcs: [src], of }; else if (of === b.of && !b.srcs.includes(src)) b.srcs.push(src); }
      n += got.length;
    }
    propagate();
    return n;
  }
  /** The last hour (products/geospace/propagated-solar-wind-1-hour.json): the active source's values, B in GSM, with
   *  SWPC's own propagated time. Its columns are found by their header names. */
  function takeHour(tab) {
    if (!Array.isArray(tab) || !Array.isArray(tab[0])) throw new Error("not a table");
    const H = tab[0].map(String), c = (k) => H.indexOf(k);
    const need = ["time_tag", "speed", "density", "temperature", "bx", "by", "bz", "bt", "vx", "propagated_time_tag"];
    if (need.some(k => c(k) < 0)) throw new Error("columns changed");
    const got = tab.slice(1).filter(r => Array.isArray(r) && isFinite(tagMs(r[c("time_tag")]))).map(r => [tagMs(r[c("time_tag")]), {
      v: num(r[c("speed")], 50, 3500), vx: num(r[c("vx")], -3500, 500), n: num(r[c("density")], 0, 1000), temp: num(r[c("temperature")], 0, 1e9),
      bx: num(r[c("bx")], -1000, 1000), by: num(r[c("by")], -1000, 1000), bz: num(r[c("bz")], -1000, 1000), bt: num(r[c("bt")], 0, 1000),
      src: null, samples: 0, tSwpc: tagMs(r[c("propagated_time_tag")]) }]), of = got.reduce((a, [t]) => Math.max(a, t), -Infinity);
    for (const [t, q] of settle(got, [...PART.wind, ...PART.mag, "tSwpc"], ["v", "bz"])) for (const part of ["wind", "mag"]) put(t, "hour", part, { ...Object.fromEntries(PART[part].map(k => [k, q[k]])), src: null, tSwpc: q.tSwpc }, of);
    propagate();
  }
  // the L1 spacecraft's positions (rtsw_ephemerides_1h.json: hourly, GSE, km), of all that it has, the active one or not
  const eph = [], ephOf = new Map();                         // (and by monitor)
  function takeEph(list) {
    const got = [];
    for (const r of Array.isArray(list) ? list : []) {
      const t = tagMs(r && r.time_tag), x = num(r && r.x_gse, 5e5, 3e6), src = name(r && r.source);
      if (isFinite(t) && isFinite(x) && src) got.push({ t, x: x / RE_KM, src, active: r.active === true });
    }
    if (!got.length) throw new Error("no position");
    got.sort((a, b) => a.t - b.t);
    eph.length = 0; eph.push(...got); ephOf.clear();
    for (const e of got) { const l = ephOf.get(e.src); if (!l) ephOf.set(e.src, [e]); else if (last(l).t < e.t) l.push(e); }
    propagate();
  }
  /** The row of the ephemeris for the monitor `src` at t: its nearest within 3 h, the earlier of two as near, or null. */
  function ephAt(src, t) {
    const list = ephOf.get(src) || [];
    let lo = 0, hi = list.length;                              // lo: its first row not before t
    while (lo < hi) { const k = (lo + hi) >> 1; if (list[k].t < t) lo = k + 1; else hi = k; }
    const p = list[lo - 1], q = list[lo], e = p && !(q && q.t - t < t - p.t) ? p : q;
    return e && Math.abs(e.t - t) <= 3 * 3600e3 ? e : null;
  }
  /** The X [R_E] at which SWPC's propagated time says a minute was measured, NaN where it does not say. */
  const cameFrom = (t, vx, tSwpc) => (vx < 0 ? 32 + (tSwpc - t) / 1000 * -vx / RE_KM : NaN);
  /** Whose a row of the last hour's file is. It names no monitor, but its propagated time tells where it was measured: SWPC makes it of the way from the monitor to
   *  X = 32 R_E at |Vx| (checked on its file of 2026-12-29: all 58 rows give SOLAR1's X to within the whole second they are written in, 600 km). So it is the
   *  monitor's whose position that is, to 1 R_E; of two so close together the active one's. null where it is nobody's: then its own propagated time is all there is. x: cameFrom's. */
  function monitorOf(t, x) {
    if (!isFinite(x)) return null;
    const near = [...ephOf.keys()].map(src => ephAt(src, t)).filter(e => e && Math.abs(e.x - x) <= 1);
    near.sort((a, b) => b.active - a.active || Math.abs(a.x - x) - Math.abs(b.x - x));
    return near.length ? near[0].src : null;
  }
  /** The plasma or the field of a minute, with where it is carried from: `via`, the monitor's name, x its X [R_E]; or `via` "SWPC", its own propagated time alone; or `via` null.
   *  The day's files come first: they name the monitor and its quality. The last hour's stand where the day's have nothing, or nothing that can be placed, and add a
   *  quantity that is missing where they are the same monitor's. They do not stand in for what the day's files flag: a flagged minute is a gap, whichever file came first,
   *  until a newer day's file has it without the flag. Another monitor's value for that minute is not what was flagged.
   *  SWPC's time is given to the day's values where it is theirs: the numbers agree, and it does not lead back to another monitor. The numbers alone do not tell: two monitors can measure the same (#33). (Without a V_x the speed tells where a time leads, a few R_E less well.)
   *  SWPC works its time out from the speed: with that flagged, it tells where the minute was measured, and no longer when it arrives.
   *  at: where the last hour's says it was measured [R_E], for a monitor that has no name. */
  function partOf(m, t, k) {
    const has = (q) => !!q && PART[k].some(x => isFinite(q[x])), same = (a, b) => PART[k].every(x => a[x] === b[x] || !(isFinite(a[x]) && isFinite(b[x])));
    const hw = m.hour.wind, x = hw ? cameFrom(t, isFinite(hw.vx) ? hw.vx : -hw.v, hw.tSwpc) : NaN, whose = hw ? monitorOf(t, x) : null;
    const bad = (part) => { const b = m.bad[part], d = m.day[part]; return !!b && !(d && d.of > b.of) && (!whose || b.srcs.some(s => !s || s === whose)); }, noTime = bad("wind");
    const placed = (q) => { const e = q.src ? ephAt(q.src, t) : null; return e ? { ...q, via: q.src, x: e.x } : noTime && isFinite(q.at) ? { ...q, via: "SWPC", x: q.at } : { ...q, via: isFinite(q.tSwpc) ? "SWPC" : null, x: NaN }; };
    const h = has(m.hour[k]) && !bad(k) ? placed({ ...m.hour[k], src: whose, at: x, tSwpc: noTime ? NaN : m.hour[k].tSwpc }) : null;
    const theirs = (src) => { const e = src ? ephAt(src, t) : null; return e ? !isFinite(x) || Math.abs(e.x - x) <= 1 : !src || !h.src || h.src === src; };
    if (!has(m.day[k])) return h;
    const d = { ...m.day[k] };
    if (h && same(d, h) && theirs(d.src)) { d.tSwpc = h.tSwpc; if (noTime) d.at = x; }
    if (h && h.src && h.src === d.src) for (const q of PART[k]) if (!isFinite(d[q])) d[q] = h[q];
    const D = placed(d);
    return D.via || !h || !h.via ? D : h;
  }
  /** Each minute carried from L1 to the bow-shock nose: a flat front moving along GSE X, from its spacecraft's X to Jelínek's
   *  nose for the row's own pressure: Δt = (X_L1 − R_BS) · 6371.2 km / V. V is the median of the five minutes around the row,
   *  as in the app (js/now-rules.js, speeds), and a minute that faster wind behind it catches before the nose is left out
   *  (dropCaught): kept in, slow and fast minutes took turns in the drawn boundaries. Where the spacecraft's position is missing,
   *  SWPC's own propagated time (to X ≈ 32 R_E) is carried on from 32 R_E the same way. A row without a density goes to the nose of the row before it, and
   *  where none had one, to that of the 2 nPa then drawn: what is not known of the nose, a few R_E, is a minute of the way, no reason to leave the wind out.
   *  A row that is left without a time says why: lacks, "speed" or "place".
   *  Plasma and field of two monitors: each is carried from its own, and a minute of plasma has the field that reaches the nose within a minute of it, the nearest;
   *  where none does, it has none. Each travels at the speed its own monitor measured; a field whose monitor measures no plasma then has the other's, and says so (lentB). */
  function propagate() {
    for (const t of minutes.keys()) if (t < Date.now() - 26 * 3600e3) minutes.delete(t);   // a day kept: nothing older is wanted
    const none = Object.fromEntries(Object.values(PART).flat().map(k => [k, NaN])), cut = (q, k) => (q ? Object.fromEntries(PART[k].map(x => [x, q[x]])) : {});
    const list = [...minutes.keys()].sort((a, b) => a - b).map(t => { const m = minutes.get(t), P = partOf(m, t, "wind"), F = partOf(m, t, "mag"); return { t, P, F, ...none, ...cut(P, "wind"), ...cut(F, "mag") }; });
    // whose speed it is: the monitor's name, or for one without a name the place its minutes were measured at, to 1 R_E: two of those are two (#33)
    const spots = [], who = (q) => { if (!q) return null; if (q.src || !isFinite(q.at)) return q.src ?? null; let s = spots.find(o => Math.abs(o.x - q.at) <= 1); if (!s) spots.push(s = { x: q.at }); return s; };
    const flow = list.map(({ t, v, vx, P }) => ({ t, v, vx, src: who(P) })), ofP = list.map(({ P, F }) => who(P || F)), ofF = list.map(({ F }) => who(F));
    const speeds = (of) => { const by = [], u = window.NowRules.speeds(flow, of, by); return { u, by, of }; }, VP = speeds(ofP), VF = speeds(ofF);
    /** Whether a monitor measured this one minute and none within ten of it: that can be a wrong row, and it takes nothing of another monitor's away. */
    const alone = (of, i) => { for (const d of [-1, 1]) for (let k = i + d; list[k] && Math.abs(list[k].t - list[i].t) <= 10 * MIN; k += d) if (of[k] === of[i] && (of !== ofP || isFinite(list[k].v))) return false; return true; };
    let rbs = jelinekR0(2); const all = [], tracks = new Map(), vias = new Set();
    for (const [i, { P, F, ...r }] of list.entries()) {
      if (!P && !F) continue;
      r.dp = flowPressure(r.n, r.v);
      if (isFinite(r.dp)) rbs = jelinekR0(Math.max(r.dp, 0.01));
      r.rbs = rbs;
      const one = !P || !F || (P.via === F.via && (P.via || P.src === F.src));
      for (const [from, o] of one ? [[P || F, r]] : [[P, { ...r, ...cut(none, "mag") }], [F, { ...r, ...cut(none, "wind"), dp: NaN }]]) {
        o.src = P && from === P ? P.src : null; o.srcB = F && (one || from === F) ? F.src : null; o.tSwpc = from.tSwpc;
        const V = from === P || one ? VP : VF, u = V.u[i]; o.lent = u > 50 && V.by[i] !== V.of[i] ? { by: typeof V.by[i] === "string" ? V.by[i] : null } : null;
        o.arr = NaN; o.how = null; o.caught = false; o.lacks = u > 50 ? null : "speed";
        if (!o.lacks) {
          if (isFinite(from.x)) { o.arr = o.t + (from.x - rbs) * RE_KM / u * 1000; o.how = "eph"; o.xL1 = from.x; }
          else if (isFinite(from.tSwpc)) { o.arr = from.tSwpc + (32 - rbs) * RE_KM / u * 1000; o.how = "swpc"; }
          else o.lacks = "place";
        }
        all.push(o); o.via = from.via; vias.add(o.via); tracks.set(o, { on: [`of ${o.via}`, from === P ? "plasma" : "field"], ahead: [`of ${o.via}`, ...(from === P && !alone(ofP, i) ? ["plasma"] : []), ...((from === F || (one && F)) && !alone(ofF, i) ? ["field"] : [])] });
      }
    }
    // Plasma catches plasma and field catches field, whoever measured them: where NOAA changes to another monitor in faster wind, or to a nearer one, the last minutes of the
    // one before are caught, else slow and fast took turns at Earth (until 2026-12-30). The plasma of one monitor does not catch the field of another: those two are joined.
    window.NowRules.dropCaught(all, (r) => tracks.get(r));
    if (vias.size > 1) join(all);
    rows = all.filter(r => !r.joined);
    const newest = (k) => rows.reduce((a, r) => (r[k] && (!a || r.t >= a.t) ? r : a), null), p = newest("src"), b = newest("srcB");
    activeSrc = p && b && p.src !== b.srcB ? `${p.src} (plasma) and ${b.srcB} (field)` : p ? p.src : b ? b.srcB : null;
    return rows;
  }
  /** Gives the plasma that has no field of its own monitor the field of another: that of the minute nearest to it at the nose, within a minute. Each minute of the field goes to one
   *  minute of plasma, the nearest pair first: what counts measured minutes or takes their mean (js/now-rules.js, fronts) counts none twice (#33). No pair goes across another,
   *  or two minutes of the field would change places at Earth. A minute of plasma that is left over has no field, as one of a single monitor whose field is missing.
   *  (A field may arrive up to a minute after its plasma: both are means over a minute.) */
  function join(all) {
    const isB = (r) => PART.mag.some(k => isFinite(r[k])), isP = (r) => PART.wind.some(k => isFinite(r[k])), at = all.filter(r => isFinite(r.arr));
    const up = (a, b) => a.arr - b.arr, fields = at.filter(r => isB(r) && !isP(r)).sort(up), plasma = at.filter(r => isP(r) && !isB(r)).sort(up), pairs = [], its = [];   // (its: which field each plasma has)
    for (const [i, r] of plasma.entries()) {
      let lo = 0, hi = fields.length;
      while (lo < hi) { const k = (lo + hi) >> 1; if (fields[k].arr < r.arr - MIN) lo = k + 1; else hi = k; }
      for (let k = lo; k < fields.length && fields[k].arr <= r.arr + MIN; k++) if (fields[k].via !== r.via) pairs.push([Math.abs(fields[k].arr - r.arr), i, k]);
    }
    pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    /** Whether a pair would go across the one next to it on the side d. (The plasma of two that cross is less than two minutes apart.) */
    const crosses = (i, k, d) => { for (let q = i + d; plasma[q] && Math.abs(plasma[q].arr - plasma[i].arr) <= 2 * MIN; q += d) if (its[q] !== undefined) return (its[q] - k) * d < 0; return false; };
    for (const [, i, k] of pairs) {
      const r = plasma[i], f = fields[k];
      if (f.joined || its[i] !== undefined || crosses(i, k, -1) || crosses(i, k, 1)) continue;
      for (const b of PART.mag) r[b] = f[b];
      its[i] = k; r.srcB = f.srcB; r.tB = f.t; r.xB = f.xL1; r.lentB = f.lent; f.joined = true;
    }
  }
  /** The panel's words where a minute, or its field, travels at another monitor's speed. lent: { by } or null; who: whose the minute is. */
  const lentText = (lent, who) => (lent ? ` ${who ? esc(who) : "The monitor of these values"} measured no speed in these minutes: ${lent.by ? `${esc(lent.by)}'s` : "another monitor's"} is used.` : "");
  const usable = (r) => isFinite(r.arr) && (isFinite(r.v) || isFinite(r.bz));
  /** The view's wind (hso-live's OMNI set): t in seconds after T0 is the arrival at the nose. */
  function windSet() {
    const list = rows.filter(usable).sort((a, b) => a.arr - b.arr);
    const F = (k) => Float32Array.from(list, r => r[k]);
    return { t: Float32Array.from(list, r => (r.arr - T0) / 1000), b: F("bt"), bx: F("bx"), by: F("by"), bz: F("bz"), v: F("v"), n: F("n"), p: F("dp"),
             cols: { t: 1, b: 1, bx: 1, by: 1, bz: 1, v: 1, n: 1, p: 1 } };
  }
  /** The sample the view draws at time tMs, picked as hsoview.js's Winds picks it: of the rows that have arrived by then (their own minute allowed:
   *  js/now-rules.js, HERE) the one whose minute's middle (arrival + 30 s) is nearest, each quantity from it or from the last one before it that has it, up
   *  to 30 minutes back. null while all there is is still on its way. (Until 2026-12-25 the nearest row of all: with a gap at Earth, wind that was 44
   *  minutes away stood for the present.) */
  function atNose(tMs) {
    const list = rows.filter(r => usable(r) && r.arr <= tMs + window.NowRules.HERE).sort((a, b) => a.arr - b.arr);
    if (!list.length) return null;
    let k = 0;
    for (let i = 1; i < list.length; i++) if (Math.abs(list[i].arr + 30e3 - tMs) < Math.abs(list[k].arr + 30e3 - tMs)) k = i;
    const r = list[k], out = { row: r };
    for (const key of ["v", "n", "bz", "by", "bt"]) {
      let i = k;
      while (i >= 0 && r.arr - list[i].arr <= 1800e3 && !isFinite(list[i][key])) i--;
      out[key] = i >= 0 && r.arr - list[i].arr <= 1800e3 ? list[i][key] : NaN;
    }
    return out;
  }
  /** Why the newest ten minutes measured at L1 have no time at Earth: "speed" where they have none; where the L1 monitor's position is not in, "asked" while it is
   *  asked for, else "none". null where they have a time, and where nothing is measured. */
  function untimed() {
    let t = -Infinity, place = false;
    const has = (r) => isFinite(r.v) || isFinite(r.n) || isFinite(r.bz);
    for (const r of rows) if (has(r) && r.t > t) t = r.t;
    for (const r of rows) if (has(r) && t - r.t < 10 * MIN) { if (isFinite(r.arr)) return null; place = place || r.lacks === "place"; }
    return t === -Infinity ? null : !place ? "speed" : state.eph && !state.eph.fetched && !state.eph.fails ? "asked" : "none";
  }
  /** What the boundaries at tMs are drawn for where something of the wind is missing (js/now-rules.js, assumed), or null. w: the sample they are drawn from. */
  function assumed(tMs, w = atNose(tMs) || {}) {
    if (w.n > 0 && w.v > 0) return window.NowRules.assumed(w);
    let next = Infinity;                                       // where nothing has arrived by then: the first that will
    for (const r of rows) if (usable(r)) next = Math.min(next, r.arr);
    return window.NowRules.assumed(w, { next: next > tMs + window.NowRules.HERE ? next : NaN, untimed: untimed(), asked: !rows.length && !!state.rtsw && !state.rtsw.fetched && !state.rtsw.fails, time: (t) => due(t, tMs) });
  }
  /** The newest L1 minute with both plasma and field (the two files can be a minute or two apart), else the newest with
   *  either. */
  const newestRow = () => {
    let both = null, any = null;
    for (const r of rows) {
      if ((isFinite(r.v) || isFinite(r.bz)) && (!any || r.t > any.t)) any = r;
      if (isFinite(r.v) && isFinite(r.n) && isFinite(r.bz) && (!both || r.t > both.t)) both = r;
    }
    return both && any && any.t - both.t <= 10 * MIN ? both : any;
  };

  /** A GOES flux file's rows as [{ t, v }] by time: the rows keep() picks, each value range-checked. */
  const series = (list, keep, lo, hi) => {
    const out = [];
    for (const r of Array.isArray(list) ? list : []) {
      if (!r || !keep(r)) continue;
      const t = tagMs(r.time_tag), v = num(r.flux, lo, hi);
      if (isFinite(t) && isFinite(v)) out.push({ t, v });
    }
    return out.sort((a, b) => a.t - b.t);
  };
  /** A flare class as NOAA writes it ("C1.0", "M5.2", "X12"), else null. */
  const flareClass = (s) => (typeof s === "string" && /^[ABCMX]\d{1,3}(\.\d{1,2})?$/.test(s) ? s : null);
  /** Whether a feed's answer is older than what is held: a copy of the file that lay somewhere on the way. It does not take its place. One whose newest row
   *  is of the same time does: NOAA corrects its values. */
  const older = (got, held) => !!held && held.length > 0 && got[got.length - 1].t < held[held.length - 1].t;
  // ───────────────────────── the feeds ─────────────────────────
  const state = {};
  /** The full day's two files, plasma and field, each asked for by itself: DAY_EVERY after it came, and after a failure as a feed is (pause). They alone say which
   *  minutes NOAA flags. (Every 30 minutes until 2026-12-31. The two of 2026-12-29 were 4.2 MB of text, which gzip packs to 0.26 MB. Until 2026-12-25 they counted only as a pair: with
   *  the field's refused, the measured speed and density were thrown away and the boundaries drawn for the default.) */
  const DAY_EVERY = 10 * MIN;
  const DAY = { wind: { file: "rtsw_wind_1m.json", what: "the day's plasma file", next: 0, fails: 0 }, mag: { file: "rtsw_mag_1m.json", what: "the day's field file", next: 0, fails: 0 } };
  /** One of the two, used as soon as it is in, without waiting for the other. → whether it had rows. */
  async function dayFile(k) {
    const d = DAY[k];
    d.asked = true; d.since = Date.now();
    const slow = setTimeout(render, SLOW + 50);
    try {
      const list = await getJSON(`${SWPC}/json/rtsw/${d.file}`), n = k === "wind" ? takeDay(list, null) : takeDay(null, list);
      d.fails = 0; d.next = Date.now() + (n || rows.length ? DAY_EVERY : MIN);   // (no row of it, and no wind at all: a minute)
      if (n) {
        const r = newestRow(), st = state.rtsw;             // the feed has answered with it: while the other file is awaited, a minute-old wind was called stale
        if (r && st) { st.newest = r.t; st.fetched = Date.now(); }
        pushWind(); render();
      }
      return n > 0;
    } catch (e) {
      d.fails++; d.next = Date.now() + pause(d.fails, e); d.error = String(e && e.message || e).slice(0, 120);
      console.warn(`Now · Solar wind at L1, ${d.what}:`, e);
      setTimeout(render);                                    // (the wind's row names it)
      setTimeout(() => { if (!d.asked && Date.now() >= d.next && document.visibilityState !== "hidden") dayFile(k); }, d.next - Date.now() + 50);   // (by itself: the feed stands without it)
      return false;
    } finally { d.asked = false; clearTimeout(slow); }
  }
  /** How long the last hour's file waits for the two of the day, and for the position that times the wind's way [ms]. */
  const HOUR_AFTER = 3e3;
  /** key: { label, every (ms), stale (ms, how old the newest sample may be), again (ms, the first pause after a failure
   *  where that is not RETRY: of what the view itself does not show), run () → newest sample time (ms), part () → what of it failed while the rest came } */
  const FEEDS = {
    rtsw: { label: "Solar wind at L1", src: "NOAA SWPC RTSW, 1-min", every: MIN, stale: STALE,
      part: () => Object.values(DAY).filter(d => d.fails).map(d => `${d.what} failed (${esc(d.error)}), retry ${age(Date.now() - d.next)}`).join(" · "),
      async run() {
        // the full day: on opening, then every DAY_EVERY; the last hour, which has plasma and field, in between, and where one of the day's files gave nothing
        // One that is late is not waited for: it is used when it comes. SWPC's own arrival times are in the hour's file: they stand in for a position that is not in
        const day = Object.keys(DAY).filter(k => !DAY[k].asked && Date.now() >= DAY[k].next), got = day.map(() => null), late = sleep(HOUR_AFTER);
        await Promise.race([late, Promise.all(day.map((k, i) => dayFile(k).then((ok) => { got[i] = ok; })))]);
        if (got.includes(true) && !eph.length && first.eph) await Promise.race([late, first.eph]);
        if (got.filter(Boolean).length < 2 || !eph.length) {
          try { takeHour(await getJSON(`${SWPC}/products/geospace/propagated-solar-wind-1-hour.json`)); }
          catch (e) { if (!got.includes(true)) throw e; console.warn("Now · Solar wind at L1, the last hour's file:", e); }
        }
        const n = newestRow();
        if (!n) throw new Error("no active-source rows");
        pushWind();
        return n.t;
      } },
    eph: { label: "L1 spacecraft position", src: "NOAA SWPC RTSW ephemeris, hourly", every: 60 * MIN, stale: 3 * 3600e3,
      async run() { takeEph(await getJSON(`${SWPC}/json/rtsw/rtsw_ephemerides_1h.json`)); pushWind(); return (eph.filter(e => e.active).pop() || last(eph)).t; } },
    kp: { label: "Kp, 3-hour", src: "NOAA SWPC planetary K index", every: 15 * MIN, stale: 4 * 3600e3,
      async run() {
        const list = await getJSON(`${SWPC}/products/noaa-planetary-k-index.json`), now = Date.now();
        const all = [];
        for (const r of Array.isArray(list) ? list : []) {
          const t = tagMs(r && r.time_tag), k = num(r && r.Kp, 0, 9);
          if (isFinite(t) && isFinite(k) && t <= now) all.push({ t, k, n: num(r.station_count, 0, 100) });   // (a block that has not begun has no Kp)
        }
        if (!all.length) throw new Error("no Kp");
        all.sort((a, b) => a.t - b.t);
        if (!older(all, data.kpHist)) { data.kpHist = all.slice(-16); data.kp = last(data.kpHist); }      // the last two days' 3-hour blocks, for the figure
        return data.kp.t + 3 * 3600e3;                                 // a block's value describes its three hours
      } },
    kpEst: { label: "Kp, estimated", src: "NOAA SWPC 1-min estimated Kp", every: 5 * MIN, stale: STALE,
      async run() {
        const list = await getJSON(`${SWPC}/json/planetary_k_index_1m.json`);
        const all = [], soon = Date.now() + window.NowRules.KP_AHEAD;   // the last six hours, a value a minute
        for (const r of Array.isArray(list) ? list : []) {
          const t = tagMs(r && r.time_tag), k = num(r && r.estimated_kp, 0, 9);
          if (isFinite(t) && isFinite(k) && t <= soon) all.push({ t, k });
        }
        if (!all.length) throw new Error("no estimate");
        all.sort((a, b) => a.t - b.t);
        if (!older(all, data.kpMin)) data.kpMin = all;
        return last(data.kpMin).t;
      } },
    scales: { label: "NOAA scales", src: "NOAA SWPC space weather scales", every: 5 * MIN, stale: STALE,
      async run() {
        const s = await getJSON(`${SWPC}/products/noaa-scales.json`);
        const sc = (x) => { const v = num(x && x.Scale, 0, 5); return isFinite(v) ? v : null; };
        const pc = (x) => { const v = num(x, 0, 100); return isFinite(v) ? Math.round(v) : null; };
        const one = (o) => {
          if (!o || typeof o !== "object") return null;
          return { t: tagMs(`${o.DateStamp}T${o.TimeStamp}`), R: sc(o.R), S: sc(o.S), G: sc(o.G) };
        };
        const now = one(s && s["0"]), max = one(s && s["-1"]);
        if (!now || !isFinite(now.t)) throw new Error("no current scales");
        // the forecast for today and the two days after: the chance of R1–R2 and of R3 or more, of S1 or more, and the G expected
        const fc = [];
        for (const k of ["1", "2", "3"]) {
          const o = s[k], t = o && typeof o === "object" ? tagMs(`${o.DateStamp}T00:00:00`) : NaN;
          if (isFinite(t)) fc.push({ t, rMinor: pc(o.R && o.R.MinorProb), rMajor: pc(o.R && o.R.MajorProb), s: pc(o.S && o.S.Prob), g: sc(o.G) });
        }
        data.scales = { now, max, fc };
        return now.t;
      } },
    swmf: { label: "SWMF standoff", src: "CCMC ISWA, real-time SWMF run (a model)", every: 2 * MIN, stale: STALE, again: MIN,
      async run() {
        const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
        const now = Date.now(), url = `${ISWA}?id=SWMF2023_RT_STANDOFF_P1M&time.min=${iso(now - 90 * MIN)}&time.max=${iso(now + 90 * MIN)}&format=csv`;
        const { status, text } = await getText(url);
        const got = [];
        if (status !== 404) for (const ln of text.split("\n")) {     // 404 (HAPI 1406): no rows in the interval
          const c = ln.split(",");
          if (c.length < 5) continue;
          const t = tagMs(c[0]), noon = num(c[1], 1, 40), min = num(c[2], 1, 40), lt = num(c[3], 0, 24);
          if (isFinite(t) && isFinite(noon)) got.push({ t, noon, min, lt });
        }
        if (!got.length) { data.swmf = null; return NaN; }
        got.sort((a, b) => a.t - b.t);
        // the run can be ahead of the clock (it is driven by L1 wind still on its way): the row for now, if it has one
        const upTo = got.filter(r => r.t <= now);
        data.swmf = upTo.length ? upTo[upTo.length - 1] : got[0];
        data.swmfAhead = got[got.length - 1].t > now ? got[got.length - 1].t : null;
        return data.swmf.t;
      } },
    // ── what NOAA SWPC's dashboards lead with (2026-11-13): the Sun's X-rays and the particles at geosynchronous orbit,
    //    the forecast, the alerts in effect, Dst and the aurora's power ──
    xray: { label: "GOES X-ray flux", src: "NOAA SWPC, GOES primary, 0.1–0.8 nm, 1-min", every: 5 * MIN, stale: STALE,
      async run() {
        const list = await getJSON(`${SWPC}/json/goes/primary/xrays-6-hour.json`);
        const pts = series(list, (r) => r.energy === "0.1-0.8nm", 1e-10, 1);
        if (!pts.length) throw new Error("no long-channel rows");
        data.xray = pts;
        data.xrayS = series(list, (r) => r.energy === "0.05-0.4nm", 1e-10, 1);   // the short band, beside it in the figure
        return pts[pts.length - 1].t;
      } },
    flare: { label: "Latest flare", src: "NOAA SWPC, GOES flare list", every: MIN, stale: STALE,
      async run() {
        const list = await getJSON(`${SWPC}/json/goes/primary/xray-flares-latest.json`), r = Array.isArray(list) ? list[0] : null;
        const t = tagMs(r && r.time_tag);
        if (!isFinite(t)) throw new Error("no flare row");
        data.flare = { t, now: flareClass(r.current_class), max: flareClass(r.max_class), maxT: tagMs(r.max_time), endT: tagMs(r.end_time), sat: num(r.satellite, 1, 99) || null };
        return t;
      } },
    prot: { label: "GOES protons", src: "NOAA SWPC, GOES primary, ≥10 MeV, 5-min", every: 10 * MIN, stale: 30 * MIN,
      async run() {
        const pts = series(await getJSON(`${SWPC}/json/goes/primary/integral-protons-6-hour.json`), (r) => r.energy === ">=10 MeV", 1e-4, 1e8);
        if (!pts.length) throw new Error("no ≥10 MeV rows");
        data.prot = pts;
        return pts[pts.length - 1].t;
      } },
    elec: { label: "GOES electrons", src: "NOAA SWPC, GOES primary, ≥2 MeV, 5-min", every: 10 * MIN, stale: 30 * MIN, again: MIN,
      async run() {
        const pts = series(await getJSON(`${SWPC}/json/goes/primary/integral-electrons-6-hour.json`), (r) => r.energy === ">=2 MeV", 1e-2, 1e9);
        if (!pts.length) throw new Error("no ≥2 MeV rows");
        data.elec = pts;
        return pts[pts.length - 1].t;
      } },
    kpFc: { label: "Kp forecast", src: "NOAA SWPC, 3-day planetary K forecast", every: 30 * MIN, stale: 3 * 3600e3, asOf: "fetch",
      async run() {
        const out = [];
        for (const r of await getJSON(`${SWPC}/products/noaa-planetary-k-index-forecast.json`)) {
          const t = tagMs(r && r.time_tag), k = num(r && r.kp, 0, 9);
          // today's blocks still to come are "estimated", the days after "predicted": both are NOAA's forecast
          if (isFinite(t) && isFinite(k) && (r.observed === "predicted" || r.observed === "estimated")) out.push({ t, k });
        }
        if (!out.length) throw new Error("no predicted rows");
        data.kpFc = out.sort((a, b) => a.t - b.t);
        return Date.now();
      } },
    alerts: { label: "Alerts, watches and warnings", src: "NOAA SWPC", every: 5 * MIN, stale: 60 * MIN, asOf: "fetch",
      async run() { const list = await getJSON(`${SWPC}/products/alerts.json`); if (!Array.isArray(list)) throw new Error("not a list"); const m = window.NowRules.messages(list, Date.now()); data.alerts = m.inEffect; data.kpReached = m.reached; return Date.now(); } },
    dst: { label: "Dst", src: "WDC Kyoto's quick-look Dst, via NOAA SWPC, hourly", every: 30 * MIN, stale: 3 * 3600e3,
      async run() {
        const out = [];
        for (const r of await getJSON(`${SWPC}/products/kyoto-dst.json`)) {
          const t = tagMs(r && r.time_tag), v = num(r && r.dst, -3000, 500);
          if (isFinite(t) && isFinite(v)) out.push({ t, v });
        }
        if (!out.length) throw new Error("no Dst rows");
        data.dst = out.sort((a, b) => a.t - b.t).slice(-96);
        return data.dst[data.dst.length - 1].t;
      } },
    hp: { label: "Aurora hemispheric power", src: "NOAA SWPC, OVATION, a 30–90 min forecast", every: 5 * MIN, stale: 45 * MIN, again: MIN,
      async run() {
        const { status, text } = await getText(`${SWPC}/text/aurora-nowcast-hemi-power.txt`);
        if (status === 404) throw new Error("HTTP 404");
        let best = null;
        const all = [];                                             // the UTC day's rows, at their forecast times, for the figure
        for (const ln of text.split("\n")) {
          const m = /^(\d{4}-\d\d-\d\d)_(\d\d:\d\d)\s+(\d{4}-\d\d-\d\d)_(\d\d:\d\d)\s+(\d+)\s+(\d+)$/.exec(ln.trim());
          if (!m) continue;
          const t = tagMs(`${m[1]}T${m[2]}:00`), tf = tagMs(`${m[3]}T${m[4]}:00`), n = num(m[5], 0, 2000), s = num(m[6], 0, 2000);
          if (!isFinite(t) || !isFinite(n) || !isFinite(s)) continue;
          if (isFinite(tf)) all.push({ t: tf, n, s });
          if (!best || t > best.t) best = { t, tf, n, s };
        }
        if (!best) throw new Error("no rows");
        data.hp = best;
        data.hpS = all.sort((a, b) => a.t - b.t);
        return best.t;
      } },
    // ── for the globe (js/now-globe.js): OVATION's forecast on the ground, and the last day's flares ──
    aurora: { label: "Aurora forecast", src: "NOAA SWPC, OVATION, a 30–90 min forecast", every: 5 * MIN, stale: 45 * MIN,
      async run() {
        const g = window.AURORA_NOW.ovation(await getJSON(`${SWPC}/json/ovation_aurora_latest.json`));
        if (!data.aurora || data.aurora.at !== g.at) data.aurora = g;
        return g.obs;
      } },
    flares: { label: "Flares of the week", src: "NOAA SWPC, GOES flare list", every: 10 * MIN, stale: 60 * MIN, asOf: "fetch",
      async run() {
        const out = [];
        for (const r of await getJSON(`${SWPC}/json/goes/primary/xray-flares-7-day.json`)) {
          const t = tagMs(r && r.max_time), c = flareClass(r && r.max_class);
          const sat = num(r && r.satellite, 1, 99);
          if (isFinite(t) && c) out.push({ maxT: t, max: c, sat: isFinite(sat) ? sat : null });
        }
        data.flares = out.sort((a, b) => a.maxT - b.maxT);
        return Date.now();
      } },
    // ── for one view's lines alone (js/now-views.js): asked for while that view is open, and not before ("of") ──
    regions: { label: "Active regions", src: "NOAA SWPC, the day's active regions on the Sun", every: 60 * MIN, stale: 60 * 3600e3, of: "sun",
      async run() {
        const list = await getJSON(`${SWPC}/json/solar_regions.json`);   // (a month of days, about 5 kB on the wire)
        const rows = (Array.isArray(list) ? list : []).filter(r => r && isFinite(tagMs(`${r.observed_date}T00:00:00`)) && isFinite(num(r.region, 1, 1e6)));
        const day = rows.reduce((d, r) => (r.observed_date > d ? r.observed_date : d), ""), t = tagMs(`${day}T00:00:00`);
        if (!isFinite(t)) throw new Error("no regions");
        const n = (v, hi) => { const x = num(v, 0, hi); return isFinite(x) ? x : 0; }, of = rows.filter(r => r.observed_date === day);
        data.regions = { t, list: of.map(r => ({ no: num(r.region, 1, 1e6), at: /^[NS]\d\d[EW]\d\d\d?$/.test(r.location) ? r.location : "", spots: n(r.number_spots, 1000), area: n(r.area, 1e5), mag: /^[ABGD]{1,3}$/.test(r.mag_class) ? r.mag_class : "",
          c: n(r.c_xray_events, 999), m: n(r.m_xray_events, 999), x: n(r.x_xray_events, 999), chance: { m: num(r.m_flare_probability, 1, 100), x: num(r.x_flare_probability, 1, 100) } })) };   // (NOAA gives 1 % or more: 0 stands in a field that is not filled yet, as in every region of a day that has just begun)
        return t;
      } },
    f107: { label: "F10.7", src: "NOAA SWPC, 10.7 cm radio flux", every: 60 * MIN, stale: 36 * 3600e3, again: MIN,
      async run() {
        const list = await getJSON(`${SWPC}/products/summary/10cm-flux.json`), r = Array.isArray(list) ? list[0] : list;
        const t = tagMs(r && r.time_tag), v = num(r && r.flux, 40, 1000);
        if (!isFinite(t) || !isFinite(v)) throw new Error("no value");
        data.f107 = { t, v };
        return t;
      } },
  };
  const data = { kp: null, kpHist: [], kpMin: [], kpReached: [], scales: null, swmf: null, xray: [], xrayS: [], flare: null, prot: [], elec: [], kpFc: [], alerts: null, dst: [], hp: null, hpS: [], f107: null, aurora: null, flares: null, regions: null };
  /** The present's Kp, one value for every place that says or draws it: { kp, from, to, so, by } or null. */
  const kpOf = (now = Date.now()) => ({ blocks: data.kpHist, minutes: data.kpMin, now }), kpNow = (now) => window.NowRules.kpNow(kpOf(now)), kpBlocks = (now) => window.NowRules.kpBlocks(kpOf(now));
  const kpSource = (k) => window.NowRules.kpWhose(k);
  /** Why there is no Kp for the present, in a sentence; and for any time. */
  const kpMissing = (ms) => (Math.abs(ms - Date.now()) <= 5 * MIN ? kpWhyNot() : "Kp is not known for this time.");
  const kpWhyNot = (now = Date.now()) => window.NowRules.kpOld(window.NowRules.kpLast(kpOf(now)), now) || (["kp", "kpEst"].some(k => state[k] && !state[k].fetched && !state[k].fails) ? "NOAA's Kp has not come yet." : "NOAA's Kp did not load.");
  /** The page's list of what was fetched (js/app-page.js) goes by what can be used: a line there that failed, or that lacked something, is put right when a later answer
   *  brings it. (The wind's was, Kp's was not; and wind that no position timed to Earth stood there as loaded.) */
  const KP_LINE = "Kp (NOAA SWPC)", WIND_LINE = "Real-time solar wind (NOAA SWPC RTSW)", PLACE_LINE = "Position of the L1 monitor (NOAA SWPC)";
  function listed() {
    const to = window.HSO_SOURCE && window.HSO_SOURCE.report;
    if (!to) return;
    if (kpNow()) to(KP_LINE, "ok");
    else if (kpOld()) to(KP_LINE, "none", KP_OLD);
    if (state.eph && state.eph.fetched) to(PLACE_LINE, "ok");
    if (rows.length && untimed() !== "asked") to(WIND_LINE, ...windTask());
  }
  /** Both of NOAA's Kp files have answered or failed, and what they gave is too old to count: no failure. */
  const KP_OLD = "too old", kpOld = () => !kpNow() && data.kpHist.length + data.kpMin.length > 0 && ["kp", "kpEst"].every(k => state[k] && (state[k].fetched || state[k].fails));
  /** The wind for the present, as the list has it: ["ok"] where it is at Earth, else the mark and, in a few words, what it lacks: "none" where no minute of it has a time at
   *  Earth yet, "short" where the minute that is there has no speed or no density. */
  function windTask() {
    const w = atNose(Date.now()), why = untimed();
    if (w) { const no = window.NowRules.noPressure(w); return no ? ["short", `${no} missing`] : ["ok"]; }
    return rows.some(usable) ? ["none", "on its way"] : why ? ["none", `${why === "speed" ? "speed" : "position"} missing`] : ["ok"];
  }
  /** After this long without an answer a line of the present names the file it waits for [ms] (js/now-words.js). */
  const SLOW = 6000;
  const timers = {};
  let busy = 0, resting = !SOLO && (/rung=(?!leo)/.test(location.hash) || (!!window.Lens && Lens.quiet(location.search)));   // (resting: js/now-globe.js says so from then on. It knows the views, some of which have no readings, and is a moment behind this file)
  async function runFeed(key) {
    const F = FEEDS[key], s = state[key] = state[key] || { fails: 0 };
    clearTimeout(timers[key]);
    s.loading = true; s.since = Date.now(); busy++; render();
    let fault = null;
    const slow = setTimeout(render, SLOW + 50);              // (its line then says whose answer it is still waiting for)
    try {
      s.newest = await F.run();
      s.fetched = Date.now(); s.fails = 0; s.error = null;
    } catch (e) {
      fault = e; s.fails++; s.error = String(e && e.message || e).slice(0, 120); s.tried = Date.now();
      console.warn(`Now · ${F.label}:`, e);
    } finally { s.loading = false; busy--; clearTimeout(slow); }
    s.next = Date.now() + (s.fails ? pause(s.fails, fault, F.again) : F.every);
    schedule(key);
    render();
  }
  /** What only the readings and their charts are made of. While a lens without them is on the globe none of it is asked for (js/lens.js, js/now-globe.js, "a quiet lens"). The globe and its thin line of
   *  time go by the wind, Kp, NOAA's forecast of Kp and OVATION's of the aurora. */
  const READINGS = ["scales", "swmf", "xray", "flare", "prot", "elec", "alerts", "dst", "hp", "flares", "f107"], waits = (key) => (resting && READINGS.includes(key)) || (!!FEEDS[key].of && FEEDS[key].of !== looking);
  /** The view that is open (js/now-globe.js says so): what its lines alone are made of is asked for from then on, when it is due. Feeds of other views are in no list of the page before they are asked for. */
  let looking = null;
  const inList = () => Object.keys(FEEDS).filter(k => !FEEDS[k].of || state[k]);
  function look(view) {
    if (looking === view) return;
    looking = view;
    for (const k of Object.keys(FEEDS)) if (FEEDS[k].of) { if (waits(k)) clearTimeout(timers[k]); else if (!state[k] || !state[k].loading) schedule(k); }
  }
  function rest(on) {
    if (resting === on) return;
    resting = on;
    for (const k of READINGS) if (FEEDS[k]) { if (on) clearTimeout(timers[k]); else if (!state[k] || !state[k].loading) schedule(k); }   // (back: what is due is asked for, and nothing else)
  }
  function schedule(key) {
    clearTimeout(timers[key]);
    if (document.visibilityState === "hidden" || waits(key)) return;            // nothing while the tab is hidden
    const s = state[key];
    timers[key] = setTimeout(() => runFeed(key), Math.max(0, (s && s.next || 0) - Date.now()));
  }
  /** The page is looked at again: what fell due while away runs now, and what has grown old meanwhile is let go. */
  function back() {
    if (document.visibilityState === "hidden") return;
    for (const k of Object.keys(FEEDS)) if (!state[k] || !state[k].loading) schedule(k);
    recenter(); render();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") for (const k in timers) clearTimeout(timers[k]);
    else back();
  });
  for (const ev of ["pageshow", "focus"]) window.addEventListener(ev, back);

  // ───────────────────────── what hso-live.js asks for ─────────────────────────
  // the first fetch of each feed starts at once, so the scene opens on them
  const first = {};
  if (!window.AURORA_NOW || SOLO) { delete FEEDS.aurora; delete FEEDS.flares; }
  for (const k of Object.keys(FEEDS)) if (!waits(k)) first[k] = runFeed(k);
  window.addEventListener("hso-ready", () => { if (!window.NOW_GLOBE) rest(false); });
  window.HSO_NOW = {
    at: AT,
    /** The wind for the view, once the solar wind and the L1 position are in (or failed); `empty`, with what is missing, where no minute of it has a time at Earth yet. */
    wind: async () => {
      // (the position is waited for no longer than the hour's file is: a wind that it times later comes with pushWind)
      await first.rtsw;
      if (!eph.length) await Promise.race([first.eph, sleep(HOUR_AFTER)]);
      if (!rows.length) throw new Error("NOAA SWPC's real-time solar wind did not load");
      const w = windSet(), [mark, note] = windTask();
      setTimeout(listed);                                   // (what the minute at Earth lacks is on the list too)
      return mark === "none" ? Object.assign(w, { empty: true, note }) : w;
    },
    /** The position that times the wind's way, a line of its own on the page's list. */
    place: async () => { await first.eph; if (!eph.length) throw new Error("NOAA SWPC's position of the L1 monitor did not load"); return eph[eph.length - 1]; },
    /** Kp for T89 and the oval (set when the scene opens): the present's (js/now-rules.js, kpNow), as soon as one of NOAA's two files gives it. The other,
     *  when it comes, is taken into account like every later answer ("hso-now", below). `empty`, with what the list says, where NOAA's last one is too old. */
    kp: () => new Promise((give, fail) => {
      const now = () => { const k = kpNow(); if (k) give({ kp: k.kp, src: kpSource(k) }); };
      first.kpEst.then(now); first.kp.then(now);
      Promise.all([first.kpEst, first.kp]).then(() => { if (kpOld()) give({ empty: true, note: KP_OLD }); else fail(new Error("NOAA SWPC gave no Kp for the present")); });
    }),
    /** The present's Kp from what has come so far, and whose it is (src), or null: also with one of the two files still to come. */
    kpNow: (now) => { const k = kpNow(now); return k && { ...k, src: kpSource(k) }; },
    kpBlocks, kpWhyNot, kpMissing, kpLast: (now) => window.NowRules.kpLast(kpOf(now)),
    /** Kp at any minute the strip of time covers: { kp, what, from, to, src: whose it is, in words } or null where NOAA has given none. The present and the
     *  running three hours before it have the present's own (js/now-rules.js, kpNow); before them NOAA's blocks stand, after them
     *  its forecast. (Its forecast is not taken for the present, nor for what is past: where nothing measured counts, there is no Kp.) */
    kpAt(ms) {
      const H3 = 3 * 3600e3, now = Date.now(), k = kpNow(now), b = kpBlocks(now).find(q => ms >= q.t && ms < q.t + H3);
      const is = (q) => ({ kp: q.kp, what: q.by === "list" ? "observed" : q.by === "estimate" ? "estimated" : "forecast", from: q.from, to: q.to, src: kpSource(q) });
      if (b && !b.running) return is({ kp: b.k, by: b.by, from: b.t, to: b.t + H3 });
      if (ms <= now + 5 * MIN) return k && ms > now - H3 ? is(k) : null;
      const f = (data.kpFc || []).find(q => ms >= q.t && ms < q.t + H3);
      return f ? is({ kp: f.k, by: "forecast", from: f.t, to: f.t + H3 }) : null;
    },
    /** What the boundaries at ms are drawn for where something of the wind is missing: { line, of } or null (js/now-rules.js, assumed). w: the view's sample. */
    assumed, untimed,
    // what js/now-globe.js draws from: the feeds' answers and states, the wind by its arrival, and this page's own words
    data, state, feeds: FEEDS, SLOW, days: DAY, feedClass: (k) => feedClass(k), atNose, newestRow,
    rows: () => rows.filter(usable).sort((a, b) => a.arr - b.arr),
    /** Every measured minute by its time at L1, also those faster wind caught on the way (no arrival of their own). */
    minutes: () => rows.filter(r => isFinite(r.v) || isFinite(r.bz)).sort((a, b) => a.t - b.t),
    source: () => activeSrc, flowPressure, shueR0, jelinekR0, GEO_RE,
    text: { esc, hm, age, f, sg, kpThirds, kpG: (k) => kpG(k), xrayClass: (x) => xrayClass(x), xrayR: (x) => xrayR(x), protS: (x) => protS(x), scaleColor: (v) => scaleColor(v), flareClass },
    /** The Now panel shows these sections only (each open, under `title`), or all of it ("all"), or nothing (null). */
    show(keys, title) { only = keys; onlyTitle = title || ""; render(); if (panel) panel.scrollTop = 0; },
    get shown() { return only; },
    rest, READINGS, look,
    refresh: (k) => { if (FEEDS[k] && !(state[k] && state[k].loading)) return runFeed(k); },
  };
  /** New rows carried to the nose, and on to the drawn view (the boundaries re-drawn from them). */
  function pushWind() { const w = windSet(); if (stage && stage.scene && stage.scene.setWind && w.t.length) stage.scene.setWind(w); }
  /** The view's clock covers two hours either side of the opening; past its last quarter-hour the page opens afresh
   *  on the new present (only while it is being looked at). It waits while the reader is at something: another time, the strip of time, a field
   *  or a dialog. js/now-globe.js hands what is open to the page that comes. */
  function recenter() {
    if (document.visibilityState === "hidden" || Date.now() <= T0 + (SPAN - 15 * 60) * 1000) return;
    const at = document.activeElement;
    if ((stage && stage.scrubbed) || (window.HSO_NOW.busy && window.HSO_NOW.busy()) || (at && at.matches("input:not([type=checkbox]):not([type=radio]), textarea, select")) || document.querySelector("dialog[open]")) return;
    if (window.HSO_NOW.leaving) window.HSO_NOW.leaving();
    location.reload();
  }
  window.addEventListener("hso-ready", () => {
    stage = window.HSO_STAGE || null;
    pushWind();
    render();
  });
  window.addEventListener("hso-failed", () => { failed = true; render(); });
  // the present's Kp comes after the view is up, changes, and grows too old: S keeps it, with whose it is (none that counts: 2, assumed, as the oval has it:
  // js/hso-live.js, presentAt). The view reads Kp as it draws, and is told to draw: standing still, it would show the last one's
  let shownKp = "";
  window.addEventListener("hso-now", () => {
    const S = stage && stage.S, k = S ? kpNow() : null;
    if (!S) return;
    S.kp = k ? +k.kp.toFixed(2) : 2; S.kpSrc = k ? "NOAA" : "assumed"; S.kpSrcNow = k ? kpSource(k) : null;
    const is = [S.kp, S.kpSrcNow, stage.scene && stage.scene.kpWords].join("|");
    if (is !== shownKp && stage.scene) stage.scene.redraw();
    shownKp = is;
  });
  let away = false;                                            // the reader goes to another time, and back: the panel, which speaks of the present, says so at once
  window.addEventListener("hso-time", (e) => { if (away !== !!e.detail.scrub) { away = !away; render(); } });

  // ───────────────────────── the bar and the rail follow the clock ─────────────────────────
  function tickClock() {
    const now = Date.now();
    const rd = $("#rail-day"), ry = $("#rail-year"), rh = $("#rail-hm");
    if (rd) { const d = new Date(now); rd.textContent = `${M[d.getUTCMonth()]} ${d.getUTCDate()}`; ry.textContent = d.getUTCFullYear(); rh.textContent = hm(now); }
    // The bar's year, month and day and its time follow the clock until the visitor starts to change them
    // (app-page.js's HSO_showNow decides, and keeps the three date fields and the calendar's copy together).
    const date = $("#live-date"), time = $("#live-time");
    if (window.HSO_showNow) window.HSO_showNow(now);
    else if (date && time && document.activeElement !== date && document.activeElement !== time && !time.dataset.edited) {
      date.value = new Date(now).toISOString().slice(0, 10); time.value = hm(now);
    }
    document.title = `Helios Live · Now · ${hm(now)} UTC`;
    recenter();
  }

  // ───────────────────────── the Now panel ─────────────────────────
  // Laid out after what NOAA SWPC's dashboards lead with (read 2026-11-13: the enthusiasts', satellite and electric-power
  // pages): the NOAA scales now, their 24-hour maximum and the 3-day forecast first, then the alerts in effect, then
  // the solar wind, the magnetopause, Kp with its forecast, Dst and the aurora's power, the Sun's X-rays and the
  // particles at geosynchronous orbit, and SWPC's latest images. Each section folds; the panel can go two columns wide.
  const LS = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } };
  const LSset = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* this visit only */ } };
  open = LS("helios-now-panel", "open") !== "closed";
  let wide = LS("helios-now-wide", "") === "1", imgBox = null, imgBucket = 0;
  const secOpen = { cond: true, alerts: true, wind: true, mp: true, geo: true, sun: true, craft: true, images: false, more: false };
  try { const saved = JSON.parse(LS("helios-now-sections", "{}")); for (const k of Object.keys(secOpen)) if (typeof saved[k] === "boolean") secOpen[k] = saved[k]; } catch (e) { /* the defaults */ }
  /** A folding section: its heading is the handle, and whether it is open is kept in this browser. */
  const picked = (k) => !!window.NOW_GLOBE && Array.isArray(only) && only.includes(k);
  const sec = (k, title, em, body) => `<details class="np-sec" data-k="${k}"${window.NOW_GLOBE && Array.isArray(only) && !picked(k) ? " hidden" : ""}${secOpen[k] || picked(k) ? " open" : ""}><summary class="np-s"><span>${title}</span>${em ? `<em>${em}</em>` : ""}</summary>${body}</details>`;

  // SWPC's latest images, in a section of its own that is built once and moved back in after each redraw, so a redraw
  // never fetches a picture again. Nothing is fetched until the section is opened; then every 15 minutes while it is
  // open and the tab is looked at (the four come to about 1 MB).
  const IMAGES = [
    { k: "sun", label: "Sun · 195 Å", src: "images/animations/suvi/primary/195/latest.png", href: "https://www.swpc.noaa.gov/products/goes-solar-ultraviolet-imager-suvi", alt: "The Sun in extreme ultraviolet, GOES SUVI 195 Å" },
    { k: "c3", label: "Corona · C3", src: "images/animations/lasco-c3/latest.jpg", href: "https://www.swpc.noaa.gov/products/lasco-coronagraph", alt: "The outer corona, SOHO LASCO C3 coronagraph" },
    { k: "aur", label: "Aurora forecast", src: "images/animations/ovation/north/latest.jpg", href: "https://www.swpc.noaa.gov/products/aurora-30-minute-forecast", alt: "OVATION's aurora forecast, northern hemisphere" },
    { k: "enlil", label: "Solar wind forecast · WSA–Enlil", src: "images/animations/enlil/latest.jpg", href: "https://www.swpc.noaa.gov/products/wsa-enlil-solar-wind-prediction", alt: "WSA–Enlil's solar wind prediction", wide: true },
  ];
  function buildImages() {
    const d = document.createElement("details");
    d.className = "np-sec np-img"; d.dataset.k = "images"; d.open = secOpen.images;
    d.innerHTML = `<summary class="np-s"><span>Sun and aurora</span><em>NOAA SWPC's latest images</em></summary><div class="np-imgs">`
      + IMAGES.map(i => `<a class="${i.wide ? "w" : ""}" href="${i.href}" target="_blank" rel="noopener noreferrer" title="${esc(i.alt)}: open NOAA SWPC's page"><img data-k="${i.k}" alt="${esc(i.alt)}" decoding="async"><span>${esc(i.label)}</span></a>`).join("")
      + `</div><p class="np-n">Refreshed every 15 minutes while this is open. Served by NOAA SWPC: GOES SUVI, SOHO LASCO (ESA and NASA), OVATION and WSA–Enlil.</p>`;
    return d;
  }
  function loadImages() {
    if (!imgBox || !open || !(secOpen.images || picked("images")) || (window.NOW_GLOBE && !only) || (Array.isArray(only) && window.NOW_GLOBE && !picked("images")) || document.visibilityState === "hidden") return;
    const b = Math.floor(Date.now() / (15 * MIN));
    if (b === imgBucket) return;
    imgBucket = b;
    for (const i of IMAGES) { const el = imgBox.querySelector(`img[data-k="${i.k}"]`); if (el) el.src = `${SWPC}/${i.src}?b=${b}`; }
  }
  function build() {
    if (SOLO) return;
    const host = $("#stage-body");
    if (!host) return;
    panel = document.createElement("section");
    panel.className = "now-panel";
    panel.setAttribute("aria-label", "Now: the real-time read-out");
    host.appendChild(panel);
    panel.addEventListener("click", (e) => {
      const b = e.target.closest("[data-now]");
      if (!b) return;
      if (b.dataset.now === "fold") { open = !open; LSset("helios-now-panel", open ? "open" : "closed"); render(); if (stage && stage.scene) stage.scene.redraw(); }   // (the view says what the folded panel no longer does: hsoview.js, windLine)
      if (b.dataset.now === "wide") { wide = !wide; LSset("helios-now-wide", wide ? "1" : ""); render(); }
      if (b.dataset.now === "follow" && stage && stage.home) stage.home();
      if (b.dataset.now === "shut") window.dispatchEvent(new CustomEvent("hso-now-shut"));
    });
    for (const ev of ["pointerdown", "wheel"]) panel.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    panel.addEventListener("toggle", (e) => {                  // a section folded or opened by its heading
      const k = e.target.dataset && e.target.dataset.k;
      if (!k || !(k in secOpen) || secOpen[k] === e.target.open || picked(k)) return;
      secOpen[k] = e.target.open; LSset("helios-now-sections", JSON.stringify(secOpen));
      if (k === "images") loadImages();
    }, true);
    imgBox = buildImages();
    render();
  }
  /** A feed's status line: when it was fetched, how old its newest sample is, stale or failed. */
  function feedLine(key) {
    const F = FEEDS[key], s = state[key], now = Date.now();
    let cls = "ok", txt;
    if (!s || (s.loading && !s.fetched)) { cls = "wait"; txt = "fetching…"; }
    else if (!s.fetched) { cls = "bad"; txt = `failed (${esc(s.error || "no answer")}) · retry ${age(now - s.next)}`; }
    else {
      const old = isFinite(s.newest) ? now - s.newest : Infinity;
      if (F.asOf === "fetch") { if (old > F.stale) cls = "stale"; txt = `fetched ${hms(s.fetched)}${old > F.stale ? " · STALE" : ""}`; }
      else if (!isFinite(s.newest)) { cls = "stale"; txt = `fetched ${hms(s.fetched)} · no rows in the last 90 min`; }
      else {
        if (old > F.stale) cls = "stale";
        txt = `fetched ${hms(s.fetched)} · newest ${key === "kp" ? "block ended" : "sample"} ${hm(s.newest)} (${old >= 0 ? `${age(old)} old` : age(-old) + " ahead"})${old > F.stale ? " · STALE" : ""}`;
      }
      const part = s.error ? `last try failed, retry ${age(now - s.next)}` : F.part ? F.part() : "";
      if (part) { cls = cls === "ok" ? "warn" : cls; txt += ` · ${part}`; }
    }
    return `<li class="${cls}"><span>${esc(F.label)}<small>${esc(F.src)}</small></span><b>${txt}</b></li>`;
  }
  // ── the panel's pictures (2026-11-12: "more visual and less number heavy"). SVG built here from numbers computed here;
  //    nothing a feed sent is put in as markup. ──
  const NOAA_COL = ["#5fd08a", "#f6eb14", "#ffc800", "#ff9600", "#ff3b30", "#c80000"];    // scale level 0–5, NOAA's colors
  const scaleColor = (v) => NOAA_COL[Math.max(0, Math.min(5, v ?? 0))];
  /** NOAA's G level for a Kp in thirds: 4.67 (5−) is G1, 8.67 (9−) still G4. */
  const kpG = (k) => (k >= 8.99 ? 5 : k >= 7.66 ? 4 : k >= 6.66 ? 3 : k >= 5.66 ? 2 : k >= 4.66 ? 1 : 0);
  // The Kp colors change where NOAA's words do: 4− is "active", 5− is G1, 7− is G3 (Kp's thirds: 3.67, 4.67, 6.67).
  // They changed at whole Kp before, so 5− showed the "active" yellow beside "G1 geomagnetic storm".
  const KP_LEVELS = [[0, "#2e9e4f"], [3.66, "#d9a400"], [4.66, "#e8720c"], [6.66, "#d11a1a"]];
  const kpColor = (k) => { if (!isFinite(k)) return "#6c6c74"; let c = KP_LEVELS[0][1]; for (const [m, h] of KP_LEVELS) if (k >= m) c = h; return c; };
  /** A small level dot, in the ToolsKit's way of marking a level beside text. */
  const dot = (c, title) => `<i class="np-dot" style="--c:${c}"${title ? ` title="${esc(title)}"` : ""}></i>`;
  /** A NOAA scale level as a pill: plain at level 0, NOAA's color from level 1. */
  const lvPill = (k, v, title) => `<i class="np-lv${v ? " up" : ""}"${v ? ` style="--c:${scaleColor(v)}${v >= 5 ? ";--lv-ink:#fff" : ""}"` : ""}${title ? ` title="${esc(title)}"` : ""}>${k}${v ?? "–"}</i>`;
  const kpWord = (k) => (!isFinite(k) ? "no Kp" : kpG(k) ? `G${kpG(k)} geomagnetic storm` : k >= 3.66 ? "active" : k >= 2.66 ? "unsettled" : "quiet");
  // ── the figures (2026-11-15): drawn by the data windows' own renderer (hso.js's HSO_FIGURE), white with black axes,
  //    tick marks inside the frame and the legend to the right, as every figure in Helios is. Each is a node built once
  //    and put back after a redraw of the panel, so a redraw neither flickers it nor loses its drawing. ──
  const BZ_BANDS = [[-1e9, "#d90d0d"], [0, "#000000"]];      // B_z drawn red where it is southward
  const LVL = ["#d9a400", "#e8720c", "#d11a1a"];              // guide colors for levels 1–3, as the Kp bands
  const NOW_COL = "#2e9e4f";
  const figs = {};
  /** The figure for slot k, made on first use; null until hso.js has loaded. */
  function figNode(k) {
    const K = window.HSO_FIGURE;
    if (!K) return null;
    if (!figs[k]) {
      const el = document.createElement("div");
      el.className = `np-fig np-fig-${k}`;
      if (k === "mp") {
        el.innerHTML = '<canvas class="np-fc" role="img" aria-label="The dayside: the magnetopause, the bow shock and geosynchronous orbit"></canvas>';
        const cv = el.firstChild, F = figs[k] = { el, o: null, draw: (o) => { if (o) F.o = o; mpFigure(cv, F.o); } };
        new ResizeObserver(() => F.draw()).observe(el);
      } else {
        const f = K.figure(el);
        figs[k] = { el, draw: (spec) => f.draw(spec) };
      }
    }
    return figs[k];
  }
  const figSlot = (k) => `<div class="np-slot np-slot-${k}" data-fig="${k}"></div>`;
  window.addEventListener("hso-figure", () => render());
  /** A value over its name, with its unit and a word for it. */
  const val = (label, value, unit, word, cls = "") => `<p class="np-v ${cls}"><span>${label}</span><b>${value}</b><small>${unit}</small>${word ? `<em>${word}</em>` : ""}</p>`;
  /** The solar wind against the time it reaches the bow-shock nose, from two hours ago to the newest minute still on its
   *  way from L1: what has arrived in black, what is on its way in gray, a line at now; B_z red where southward. */
  function windSpec(now) {
    const a = now - 2 * 3600e3, list = rows.filter(r => isFinite(r.arr) && r.arr >= a - 5 * MIN).sort((p, q) => p.arr - q.arr);
    const b = Math.max(now + 5 * MIN, list.length ? list[list.length - 1].arr : now);
    const split = (key) => {
      const past = [], ahead = [];
      for (const r of list) if (isFinite(r[key])) (r.arr <= now ? past : ahead).push({ t: r.arr, v: r[key] });
      if (past.length && ahead.length) ahead.unshift(past[past.length - 1]);   // the gray line goes on from the black
      return [past, ahead];
    };
    const row = (key, title, label, unit, more = {}) => {
      const [p, q] = split(key);
      return Object.assign({ key: `nw_${key}`, title, label, short: label, unit,
        lines: [Object.assign({ color: "#000000", label, data: p }, more.line), { color: "#9a9ca3", label: "ahead", data: q }] }, more.row);
    };
    return { a, b, marks: [{ t: now, color: NOW_COL, label: "now" }],
             rows: [row("v", "Flow speed", "V", "(km/s)"), row("n", "Proton density", "N_{p}", "(cm⁻³)"),
                    row("bz", "IMF Bz (GSM)", "B_{z}", "(nT)", { row: { zero: true }, line: { bands: BZ_BANDS } })] };
  }
  /** Kp over the last two days and NOAA's forecast past now (3-hour steps; observed colored by the G scale as Helios's
   *  indices window colors Kp, the forecast gray), Dst, and OVATION's hemispheric power at its forecast times. */
  function geoSpec(now) {
    const K = window.HSO_FIGURE, H3 = 3 * 3600e3, a = now - 48 * 3600e3;
    const steps = (blocks) => {
      const out = [];
      for (const k of blocks) { for (let t = k.a; t < k.b; t += 5 * MIN) out.push({ t, v: k.k }); out.push({ t: k.b - 1000, v: k.k }); }
      return out;
    };
    const obs = (data.kpHist || []).map(k => ({ a: Math.max(k.t, a), b: Math.min(k.t + H3, now), k: k.k })).filter(k => k.b > k.a);
    const lastEnd = obs.length ? obs[obs.length - 1].b : a;
    // NOAA's estimate: for the block it has not listed yet, and for the running one once it is as high as the last full one
    const own = kpNow(now);
    for (const q of window.NowRules.kpBlocks({ blocks: data.kpHist, minutes: data.kpMin, now })) if (q.by === "estimate" && q.t >= lastEnd - MIN && (!q.running || (own && own.so))) obs.push({ a: Math.max(q.t, lastEnd), b: q.running ? now : q.t + H3, k: q.k });
    const fc = (data.kpFc || []).filter(k => k.t + H3 > now).map(k => ({ a: Math.max(k.t, now), b: k.t + H3, k: k.k }));
    const b = Math.min(now + 72 * 3600e3, Math.max(now + 6 * 3600e3, fc.length ? fc[fc.length - 1].b : now));
    const hp = (data.hpS || []).filter(q => q.t >= a);
    return { a, b, marks: [{ t: now, color: NOW_COL, label: "now" }], rows: [
      { key: "nw_kp", title: "Kp", label: "Kp", short: "Kp", unit: "", yRange: [0, 9],
        lines: [{ color: "#000000", label: "Kp", data: steps(obs), bands: KP_LEVELS }, { color: "#8a8c94", label: "forecast", data: steps(fc) }] },
      { key: "nw_dst", title: "Dst", label: "Dst", short: "Dst", unit: "(nT)", zero: true, guides: [[-50, LVL[1], "−50"], [-100, LVL[2], "−100"]],
        lines: [{ color: K.COL.x, label: "Dst", data: (data.dst || []).filter(q => q.t >= a - 3600e3) }] },
      { key: "nw_hp", title: "Aurora power", label: "Aurora", short: "HP", unit: "(GW)",
        lines: [{ color: K.COL.x, label: "N", data: hp.map(q => ({ t: q.t, v: q.n })) }, { color: K.COL.z, label: "S", data: hp.map(q => ({ t: q.t, v: q.s })) }] },
    ] };
  }
  /** GOES's X-rays (both bands, the flare classes marked) and its ≥10 MeV protons and ≥2 MeV electrons over six hours,
   *  NOAA's levels marked: SWPC's "overview" plot, drawn as Helios draws a GOES window. */
  function sunSpec(now) {
    const K = window.HSO_FIGURE, a = now - 6 * 3600e3, inW = (pts) => (pts || []).filter(q => q.t >= a - 10 * MIN);
    /** A log axis from a whole decade under the data to a little over its top, reaching at least minHi (so a NOAA level
     *  shows with room for its label) and `span` decades tall. A level at the frame's edge would label the row above. */
    const decades = (pts, minHi, span) => {
      const v = inW(pts).map(q => q.v).filter(x => x > 0);
      if (!v.length) return null;
      const hi = Math.max(Math.log10(Math.max(...v)) + 0.35, minHi);
      return [Math.min(Math.floor(Math.log10(Math.min(...v)) + 1e-9), Math.floor(hi - span)), hi];
    };
    return { a, b: now, rows: [
      { key: "nw_x", title: "X-rays (XRS)", label: "X-rays", short: "X-rays", unit: "(W/m²)", log: true, yRange: [-9, -3],
        guides: [[-6, "#008000", "C"], [-5, "#ff9900", "M"], [-4, "#d90d0d", "X"]],
        lines: [{ color: K.COL.x, label: "1–8 Å", data: inW(data.xray) }, { color: K.COL.z, label: "0.5–4 Å", data: inW(data.xrayS) }] },
      { key: "nw_p", title: "Protons ≥10 MeV", label: "p^{+} ≥10 MeV", short: "p^{+}", unit: "(pfu)", log: true, yRange: decades(data.prot, 1.5, 2.5),
        guides: [[1, LVL[0], "S1"], [2, LVL[1], "S2"], [3, LVL[2], "S3"]], lines: [{ color: "#000000", label: "≥10 MeV", data: inW(data.prot) }] },
      { key: "nw_e", title: "Electrons ≥2 MeV", label: "e^{−} ≥2 MeV", short: "e^{−}", unit: "(pfu)", log: true, yRange: decades(data.elec, 3.5, 2.5),
        guides: [[3, LVL[1], "alert"]], lines: [{ color: "#000000", label: "≥2 MeV", data: inW(data.elec) }] },
    ] };
  }
  /** The dayside in the ecliptic (GSE X and Y, R_E, the Sun to the left), as a Helios figure: geosynchronous orbit
   *  (dashed), the Shue et al. (1998) magnetopause for the wind reaching Earth (solid; red inside GEO) and for the
   *  newest L1 minute (dashed), the Jelínek et al. (2012) bow shock (dotted), CCMC's SWMF standoff (a violet tick on
   *  the Sun–Earth line) and Earth, its night side dark. */
  function mpFigure(cv, o) {
    const K = window.HSO_FIGURE;
    if (!K || !o || !cv.clientWidth) return;
    const { ctx, w, h } = K.sizeCanvas(cv), rich = K.rich, C = K.COL;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
    const L = 30, R = 5, T = 5, B = 27, pw = w - L - R, ph = h - T - B, X0 = 22, X1 = -6, k = pw / (X0 - X1), Yh = ph / 2 / k;
    const px = (x) => L + (X0 - x) * k, py = (y) => T + ph / 2 - y * k;
    const alpha = (bz, q) => Math.max((0.58 - 0.007 * bz) * (1 + 0.024 * Math.log(q)), 0.05);
    const shue = (r0, al) => (t) => r0 * Math.pow(2 / (1 + Math.cos(t)), al);
    const bow = (Rb) => (t) => { const c = Math.cos(t), sn = Math.sin(t), d = c + Math.sqrt(c * c + 1.17 * 1.17 * sn * sn); return d > 1e-6 ? 2 * Rb / d : NaN; };
    const curve = (rOf, color, width, dash) => {
      ctx.beginPath();
      let on = false;
      for (let th = -170; th <= 170; th += 2) {
        const t = th * Math.PI / 180, r = rOf(t);
        if (!isFinite(r) || r > 80) { on = false; continue; }
        const x = px(r * Math.cos(t)), y = py(r * Math.sin(t));
        if (on) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        on = true;
      }
      ctx.save(); ctx.setLineDash(dash || []); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); ctx.restore();
    };
    ctx.save(); ctx.beginPath(); ctx.rect(L, T, pw, ph); ctx.clip();
    ctx.save(); ctx.setLineDash([2, 3]); ctx.strokeStyle = "rgba(0,0,0,0.45)"; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(px(0), py(0), GEO_RE * k, 0, 2 * Math.PI); ctx.stroke(); ctx.restore();
    if (isFinite(o.RB)) curve(bow(o.RB), "#008000", 1.1, [1.5, 2.5]);
    if (isFinite(o.R0L)) curve(shue(o.R0L, alpha(o.bzL, o.pL)), o.R0L < GEO_RE ? "rgba(217,13,13,0.6)" : "rgba(0,26,242,0.55)", 1, [4, 3]);
    if (isFinite(o.R0)) curve(shue(o.R0, alpha(o.bz, o.p)), o.R0 < GEO_RE ? C.z : C.x, 1.6);
    if (isFinite(o.swmf)) { const x = px(o.swmf); ctx.strokeStyle = "#7f33b3"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, py(0) - 5); ctx.lineTo(x, py(0) + 5); ctx.stroke(); }
    const er = Math.max(2.5, k), ex = px(0), ey = py(0);
    ctx.beginPath(); ctx.arc(ex, ey, er, 0, 2 * Math.PI); ctx.fillStyle = "#fff"; ctx.fill();
    ctx.beginPath(); ctx.arc(ex, ey, er, -Math.PI / 2, Math.PI / 2); ctx.closePath(); ctx.fillStyle = "#000"; ctx.fill();   // the night side, away from the Sun
    ctx.beginPath(); ctx.arc(ex, ey, er, 0, 2 * Math.PI); ctx.strokeStyle = "#000"; ctx.lineWidth = 0.8; ctx.stroke();
    rich(ctx, "← Sun", L + 4, ey - 9, { size: 9, color: "#000" });   // on the Sun–Earth line, sunward of the bow shock
    rich(ctx, "GEO", ex, ey + GEO_RE * k + 7, { size: 8, align: "center", color: "rgba(0,0,0,0.55)" });
    ctx.restore();
    // the frame and the axes, as Helios draws them: ticks inside the frame, numbers outside
    ctx.strokeStyle = "#000"; ctx.lineWidth = 1; ctx.strokeRect(L + 0.5, T + 0.5, pw, ph);
    ctx.fillStyle = "#000";
    const num = (v) => String(v).replace("-", "−");
    for (let x = 20; x >= X1; x -= 5) { const X = px(x); ctx.fillRect(X - 0.3, T + ph - 3, 0.6, 3); rich(ctx, num(x), X, T + ph + 9, { size: 9, align: "center", color: "#000" }); }
    for (let y = -Math.floor(Yh / 5) * 5; y <= Yh; y += 5) { const Y = py(y); ctx.fillRect(L, Y - 0.3, 3, 0.6); rich(ctx, num(y), L - 3, Y, { size: 9, align: "right", color: "#000" }); }
    rich(ctx, "X_{GSE} (R_{E})", L + pw / 2, h - 6, { size: 9, align: "center", color: "#000" });
    ctx.save(); ctx.translate(8, T + ph / 2); ctx.rotate(-Math.PI / 2); rich(ctx, "Y_{GSE} (R_{E})", 0, 0, { size: 9, align: "center", color: "#000" }); ctx.restore();
  }
  /** ok / warn / stale / bad / wait, as each feed's status line. */
  function feedClass(key) {
    const F = FEEDS[key], s = state[key], now = Date.now();
    if (!s || (s.loading && !s.fetched)) return "wait";
    if (!s.fetched) return "bad";
    if (!isFinite(s.newest) || now - s.newest > F.stale) return "stale";
    return s.error || (F.part && F.part()) ? "warn" : "ok";
  }
  const sw2 = (sw) => (sw ? ` CCMC's real-time SWMF run (a model): last closed field line at noon ${f(sw.noon, 1)} R<sub>E</sub>, closest ${f(sw.min, 1)} R<sub>E</sub> at ${f(sw.lt, 1)} h LT, model time ${hm(sw.t)} UTC${data.swmfAhead ? ` (run reached ${hm(data.swmfAhead)})` : ""}.` : "");
  // ── the pictures added 2026-11-13 ──
  const SCALE_NAME = { R: "Radio blackouts", S: "Solar radiation storms", G: "Geomagnetic storms" };
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dayHm = (ms) => `${day(ms)} ${hm(ms)}`;
  /** A coming time, on the reader's own clock and in UTC: "8:18 PM AKST (05:18 UTC)" (js/now-words.js). u: how it stands where that clock goes by UTC. */
  const due = (t, now, u = `${hm(t)}\u00a0UTC`) => (window.NowWords ? window.NowWords.bothMinutes(t, now, undefined, u) : u), readers = (t, now) => !!window.NowWords && window.NowWords.coming(t, now);
  /** The NOAA scales as SWPC's dashboards head every page. Columns: now, the highest of the last 24 hours, then
   *  NOAA's forecast for today and the next two days. In the forecast columns the Radio row is the percent chance
   *  of an R1–R2 blackout, the Radiation row the percent chance of an S1 or stronger storm, and the Geomagnetic
   *  row the forecast G level. */
  function condGrid(sc) {
    let own = null, said = "";
    const s = state.scales;
    if (sc && window.NOW_GLOBE) {                              // the levels the page's sentence goes by (js/now-rules.js, levels)
      const now = Date.now(), k = kpNow(now), ok = (key) => state[key] && state[key].fetched && now - state[key].newest <= FEEDS[key].stale, x = ok("xray") ? last(data.xray) : null, p = ok("prot") ? last(data.prot) : null;
      const L = window.NowRules.levels({ kp: k ? k.kp : NaN, scaleG: ok("scales") ? sc.now.G : 0, xray: x ? x.v : NaN, protons: p ? p.v : NaN });
      own = { t: sc.now.t, R: x ? L.R : sc.now.R, S: p ? L.S : sc.now.S, G: k ? L.G : sc.now.G };
      if (k && L.G > (sc.now.G || 0)) said = `<p class="np-key">Geomagnetic now goes by Kp ${kpThirds(k.kp).replace(/o$/, "")} ${k.so ? `since ${hm(k.from)}` : `of ${hm(k.from)}–${hm(k.to)}`} UTC. NOAA's own scale said G${sc.now.G ?? "–"} at ${hm(sc.now.t)} UTC: the Kp behind it starts again from 0 every three hours.</p>`;
      sc = { ...sc, now: own };
    }
    if (!sc) return `<p class="np-n${s && s.fetched === undefined && !s.loading ? " bad" : ""}">${s && s.loading ? "Fetching NOAA's scales…" : "NOAA's scales did not load."}</p>`;
    const lv = (k, v, what) => lvPill(k, v, `${SCALE_NAME[k]}, ${what}: ${k}${v ?? "–"}`);
    const pct = (p, title) => `<i class="np-pc" title="${title}">${p === null ? "–" : `${p}%`}</i>`;
    const fc = sc.fc || [], gap = `<span class="gap"></span>`;
    let g = `<div class="np-cond" style="--n:${fc.length}"><span></span><span class="hd">Now</span><span class="hd" title="The highest in the last 24 hours">24 h</span>${gap}`
      + fc.map((d) => `<span class="hd" title="NOAA's forecast for ${day(d.t)}, from 00 to 24 UTC">${DOW[new Date(d.t).getUTCDay()]}</span>`).join("");
    g += `<span class="lb" title="${SCALE_NAME.R}, from the X-rays of solar flares">Radio</span>${lv("R", sc.now.R, "now")}${lv("R", sc.max ? sc.max.R : null, "the last 24 hours' highest")}${gap}`
      + fc.map(d => pct(d.rMinor, `${day(d.t)}: ${d.rMinor ?? "–"} % chance of R1–R2 (an M-class flare), ${d.rMajor ?? "–"} % of R3 or more (X-class)`)).join("");
    g += `<span class="lb" title="${SCALE_NAME.S}, from energetic protons">Radiation</span>${lv("S", sc.now.S, "now")}${lv("S", sc.max ? sc.max.S : null, "the last 24 hours' highest")}${gap}`
      + fc.map(d => pct(d.s, `${day(d.t)}: ${d.s ?? "–"} % chance of S1 or more (a solar proton event)`)).join("");
    g += `<span class="lb" title="${SCALE_NAME.G}, from Kp">Geomagnetic</span>${lv("G", sc.now.G, "now")}${lv("G", sc.max ? sc.max.G : null, "the last 24 hours' highest")}${gap}`
      + fc.map(d => lv("G", d.g, `forecast for ${day(d.t)}`)).join("") + `</div>`;
    return g + said + (fc.length ? `<p class="np-key">Right side is NOAA's forecast. Radio: chance of an R1–R2 blackout. Radiation: chance of an S1 or stronger storm. Geomagnetic: forecast storm level.</p>` : "");
  }
  const ALERT_TAG = { warning: "Warning", watch: "Watch", alert: "Alert", summary: "Summary" };
  function alertsBlock(now) {
    const s = state.alerts, list = data.alerts;
    if (!list) return `<p class="np-n${s && !s.loading ? " bad" : ""}">${s && !s.loading ? "NOAA's alerts did not load." : "Fetching NOAA's alerts…"}</p>`;
    const link = `<a href="https://www.swpc.noaa.gov/products/alerts-watches-and-warnings" target="_blank" rel="noopener noreferrer">NOAA SWPC's alerts page</a>`;
    if (!list.length) return `<p class="np-n">No watch or warning in effect, and no alert in the last 24 hours. ${link}</p>`;
    return `<ul class="np-al">${list.slice(0, 4).map(a => `<li class="${a.kind}"><b>${ALERT_TAG[a.kind]}</b><span>${esc(a.text)}<small>${
      a.kind === "warning" && isFinite(a.until) ? `in effect until ${due(a.until, now, `${dayHm(a.until)} UTC`)}` : a.kind === "watch" && a.days ? esc(a.days) : `issued ${age(now - a.issued)} ago`}</small></span></li>`).join("")}</ul>`
      + `<p class="np-n">${list.length > 4 ? `${list.length - 4} more on ` : ""}${link}</p>`;
  }
  const last = (a) => (a && a.length ? a[a.length - 1] : null);
  /** A flux in W/m² as a flare class, and NOAA's R level for it (M1 is R1, M5 R2, X1 R3, X10 R4, X20 R5). */
  const xrayClass = (fx) => { if (!(fx > 0)) return "—"; const [c, b] = fx >= 1e-4 ? ["X", 1e-4] : fx >= 1e-5 ? ["M", 1e-5] : fx >= 1e-6 ? ["C", 1e-6] : fx >= 1e-7 ? ["B", 1e-7] : ["A", 1e-8]; return `${c}${(Math.floor(fx / b * 10 + 1e-9) / 10).toFixed(1)}`; };   // truncated, as NOAA writes it: 9.96e-6 is C9.9, not "C10.0"
  const xrayR = (fx) => (fx >= 2e-3 ? 5 : fx >= 1e-3 ? 4 : fx >= 1e-4 ? 3 : fx >= 5e-5 ? 2 : fx >= 1e-5 ? 1 : 0);
  const protS = (v) => (v >= 1e5 ? 5 : v >= 1e4 ? 4 : v >= 1e3 ? 3 : v >= 100 ? 2 : v >= 10 ? 1 : 0);
  /** The newest X-ray class, ≥10 MeV protons and ≥2 MeV electrons, each with NOAA's level for it. */
  function sunVals(now) {
    const x = last(data.xray), p = last(data.prot), e = last(data.elec), fl = data.flare;
    if (!x && !p && !e) return `<p class="np-n">${["xray", "prot", "elec"].some(k => state[k] && state[k].loading) ? "Fetching GOES's X-rays and particles…" : "GOES's X-rays and particles did not load."}</p>`;
    let h = `<div class="np-vals">`;
    if (x) { const cls = fl && fl.now && now - fl.t < STALE ? fl.now : xrayClass(x.v), r = xrayR(x.v); h += val("X-rays", esc(cls), "", r ? `${lvPill("R", r, `${SCALE_NAME.R}: R${r}`)} radio blackout` : "class now"); }
    else h += val("X-rays", "—", "", "");
    if (p) { const sL = protS(p.v); h += val("Protons ≥10 MeV", f(p.v, p.v < 10 ? 2 : 0), "pfu", sL ? `${lvPill("S", sL, `${SCALE_NAME.S}: S${sL}`)} radiation storm` : "background"); }
    else h += val("Protons ≥10 MeV", "—", "", "");
    if (e) { const hot = e.v >= 1000; h += val("Electrons ≥2 MeV", Math.round(e.v).toLocaleString("en-US"), "pfu", hot ? `${dot("#ffc44d", "Above NOAA's alert level of 1,000 pfu")}above alert level` : "below alert level"); }
    else h += val("Electrons ≥2 MeV", "—", "", "");
    h += `</div>`;
    if (fl && fl.max && isFinite(fl.maxT) && now - fl.maxT < 24 * 3600e3) h += `<p class="np-sub">Latest flare ${esc(fl.max)}, peaking ${hm(fl.maxT)} UTC</p>`;
    return h;
  }
  /** Dst and the aurora's power now, in words. */
  function geoLine() {
    const d = last(data.dst), hp = data.hp, bits = [];
    if (d) bits.push(`Dst <b>${sg(d.v, 0)}</b> nT at ${hm(d.t)}\u00a0UTC, ${d.v > -30 ? "quiet" : d.v > -50 ? "weak storm" : d.v > -100 ? "moderate storm" : d.v > -250 ? "intense storm" : "extreme storm"}`);
    if (hp) bits.push(`<span title="OVATION's hemispheric power, forecast for ${hm(hp.tf)} UTC from the wind measured at ${hm(hp.t)}">aurora <b>${f(hp.n, 0)}</b> GW north, <b>${f(hp.s, 0)}</b> south for ${due(hp.tf, Date.now())}</span>`);
    return bits.length ? `<p class="np-sub np-gl">${bits.join(" · ")}</p>` : "";
  }

  function render() {
    listed();
    window.dispatchEvent(new Event("hso-now"));
    if (!panel) return;
    // the panel itself is for a page where js/now-globe.js did not load, which is known once every script had its turn
    if (!window.NOW_GLOBE && document.readyState === "loading") { panel.hidden = true; return; }
    if (!window.NOW_GLOBE) panel.hidden = false;
    if (window.NOW_GLOBE) { panel.hidden = !only; if (!only) return; open = true; }
    const now = Date.now(), st = state.rtsw, fresh = (k) => state[k] && state[k].fetched && isFinite(state[k].newest) && now - state[k].newest <= FEEDS[k].stale;
    const nose = atNose(now), lastRow = newestRow(), view = stage && stage.scene && stage.scene.boundaryAt ? stage.scene.boundaryAt((now - T0) / 1000) : null;
    const scrubbed = stage && stage.scrubbed, sc = data.scales;
    // the header: the clock, and the three scales now, which stay in sight when the panel is folded
    const chips = sc ? ["R", "S", "G"].map(k => lvPill(k, sc.now[k], `${SCALE_NAME[k]} now: ${k}${sc.now[k] ?? "–"}`)).join("") : "";
    const wideButton = `<button data-now="wide" class="np-fold np-wide" aria-pressed="${wide}" title="${wide ? "One column" : "Two columns, side by side"}" aria-label="Two columns"><svg viewBox="0 0 14 14" aria-hidden="true"><rect x="1.5" y="2.5" width="4.5" height="9" rx="1"/><rect x="8" y="2.5" width="4.5" height="9" rx="1"${wide ? "" : ' opacity="0.35"'}/></svg></button>`;
    const head = window.NOW_GLOBE ? `<div class="np-h np-one"><b>${esc(onlyTitle)}</b>${only === "all" ? wideButton : ""}<button data-now="shut" class="np-fold" title="Close (Esc)" aria-label="Close">×</button></div>` : `<div class="np-h"><b>NOW</b><span>${day(now)} · ${hm(now)} UTC</span>`
      + (scrubbed ? '<button data-now="follow" class="np-follow" title="The view was moved off the present: back to it">Back to now</button>' : '<i class="np-live" title="The view follows the clock"></i>')
      + `<span class="np-chips">${chips}</span>`
      + (open ? wideButton : "")
      + `<button data-now="fold" class="np-fold" aria-expanded="${open}" title="${open ? "Fold the panel" : "Open the panel"}">${open ? "–" : "+"}</button></div>`;
    panel.classList.toggle("wide", wide && open && (!window.NOW_GLOBE || only === "all"));
    // Folded, the panel is its header alone. What is drawn is recorded either way: a reopened panel compared itself with
    // the last open drawing, found it unchanged, and stayed a header with a "+" (user report, 2026-11-12).
    if (!open) { if (panel.dataset.html !== head) { panel.innerHTML = head; panel.dataset.html = head; } panel.classList.add("folded"); return; }
    panel.classList.remove("folded");
    let h = head;
    const swOK = fresh("rtsw"), bad = [], lacks = assumed(now), sub = (t) => esc(t).replace(/\bBz\b/g, "B<sub>z</sub>");   // lacks: what the boundaries are drawn for where the wind has a gap
    const ours = (t) => (scrubbed ? t.replace(/\b([Tt])he (boundaries|field lines)\b/, "$1he present's $2") : t);   // (the view stands at another time: what it draws there is not spoken of)
    // ── what must not be missed: stale or missing wind, a boundary held on an old sample ──
    if (lastRow && !swOK) bad.push(`Solar wind is stale: the newest L1 sample is ${age(now - lastRow.t)} old.`);
    if (nose && nose.row.arr + 30e3 < now - 10 * MIN) bad.push(`No measured wind has reached Earth since ${hm(nose.row.arr)} UTC${lacks && window.NowRules.noPressure(nose) ? "" : ours(": the boundaries hold that sample")}.`);
    for (const b of bad) h += `<p class="np-warn">${b}</p>`;
    h += `<div class="np-body">`;

    // ── the NOAA scales: now, the last day's highest, and the forecast ──
    h += sec("cond", "Conditions", "NOAA scales · days in UTC", condGrid(sc));
    const nAl = data.alerts ? data.alerts.length : 0;
    h += sec("alerts", "Alerts", data.alerts ? (nAl ? `${nAl} in effect or new · NOAA SWPC` : "none in effect") : "NOAA SWPC", alertsBlock(now));

    // ── the solar wind reaching Earth: three trend lines, arrived (solid) and still on its way from L1 (dashed) ──
    const lag = lastRow && isFinite(lastRow.arr) ? (lastRow.arr - lastRow.t) / 60e3 : NaN;
    let w;
    if (!nose || !lastRow) {
      w = `<p class="np-n${rows.length ? "" : " bad"} np-nowind">${st && st.loading && !st.fetched ? ours("Fetching NOAA SWPC's real-time solar wind… Until it comes, the boundaries are drawn for Helios's default (2 nPa, B<sub>z</sub> 0).") : !rows.length ? ours("No real-time solar wind: the boundaries are drawn for Helios's default (2 nPa, B<sub>z</sub> 0).") : sub(ours(lacks.line))}</p>`
        + (rows.some(usable) ? `${figSlot("wind")}<p class="np-key">Gray: on its way from L1</p>` : "");
    } else {
      const speedWord = nose.v >= 600 ? "fast" : nose.v >= 450 ? "moderate" : "slow";
      const bzWord = !isFinite(nose.bz) ? "" : nose.bz < -0.5 ? "southward" : nose.bz > 0.5 ? "northward" : "near zero";
      w = `<div class="np-vals">${val("Speed", f(nose.v, 0), "km/s", speedWord)}${val("Density", f(nose.n, 1), "cm⁻³", "")}`
        + `${val("IMF B<sub>z</sub>", sg(nose.bz, 1), "nT", nose.bz < -0.5 ? `${dot("#d90d0d", "Southward: red in the figure")}${bzWord}` : bzWord)}</div>${lacks ? `<p class="np-n np-nowind">${sub(ours(lacks.line))}</p>` : ""}${figSlot("wind")}`
        + `<p class="np-key">Black: arrived at Earth · gray: on its way from L1 · B<sub>z</sub> red when southward</p>`;
    }
    h += sec("wind", "Solar wind", `<span title="Measured at L1 by ${esc(activeSrc || "the active monitor")}, via NOAA SWPC">reaching Earth${isFinite(lag) ? ` · ${f(lag, 0)} min from L1` : ""}</span>`, w);

    // ── the magnetopause: the dayside as a figure, and the standoff ──
    let mpArgs = null;
    if (nose && lastRow || lacks) {                             // (without a wind, the numbers of the default that is drawn)
      const at = nose || {}, dpN = flowPressure(at.n, at.v), dpL = lastRow ? flowPressure(lastRow.n, lastRow.v) : NaN;
      const bzN = isFinite(at.bz) ? at.bz : 0, bzL = lastRow && isFinite(lastRow.bz) ? lastRow.bz : 0;
      const pN = isFinite(dpN) ? Math.max(dpN, 0.01) : 2, pL = isFinite(dpL) ? Math.max(dpL, 0.01) : NaN;
      const R0 = isFinite(pN) ? shueR0(pN, bzN) : NaN, R0L = isFinite(pL) ? shueR0(pL, bzL) : NaN, RB = isFinite(pN) ? jelinekR0(pN) : NaN;
      const inside = R0 < GEO_RE, insideL = R0L < GEO_RE, sw = data.swmf;
      mpArgs = { R0, p: pN, bz: bzN, R0L, pL, bzL, RB, swmf: sw ? sw.noon : NaN };
      h += sec("mp", "Magnetopause", nose && isFinite(dpN) ? "model, for the wind at Earth" : "model, for an assumed wind", `<div class="np-mp">${figSlot("mp")}<div>`
        + `<p class="np-r0"><b>${f(R0, 1)}</b> R<sub>E</sub></p><p class="np-sub">standoff · Shue et al. 1998</p>`
        + (lacks ? `<p class="np-sub np-for">for an assumed ${sub(lacks.of)}</p>` : "")
        + (!isFinite(dpN) ? "" : inside ? `<p class="np-caution"><b>Inside geosynchronous orbit</b>GEO satellites may be in the magnetosheath</p>` : `<p class="np-good"><i>✓</i>Outside geosynchronous orbit</p>`)
        + (isFinite(R0L) && isFinite(lastRow.arr) ? `<p class="np-sub"><i class="k dash"></i>${f(R0L, 1)} R<sub>E</sub> by ${due(lastRow.arr, now, hm(lastRow.arr))}${insideL ? " · inside GEO" : ""}</p>` : "")
        + (sw ? `<p class="np-sub"><i class="k tick"></i>SWMF model ${f(sw.noon, 1)} R<sub>E</sub>${fresh("swmf") ? "" : " · stale"}</p>` : "")
        + `</div></div>`);
    }

    // ── geomagnetic activity: Kp past and forecast, Dst, and the aurora's power ──
    const kp = data.kp, own = kpNow(now), kNow = own ? own.kp : NaN, run = kpBlocks(now).find(q => q.running) || null;
    const ahead = (data.kpFc || []).filter(b => b.t + 3 * 3600e3 > now && b.t < now + 48 * 3600e3);          // the running block, and those still to begin
    const peak = ahead.reduce((m, b) => (!m || b.k > m.k ? b : m), null);
    h += sec("geo", "Geomagnetic activity", "Kp · Dst · aurora",
      `<div class="np-kph"><p class="np-kpv"><b>${kpThirds(kNow).replace(/o$/, "")}</b> Kp</p><p class="np-sub">${dot(kpColor(kNow))}${own ? esc(kpWord(kNow)) : esc(kpWhyNot(now))}${own ? (own.so ? ` · ${own.by === "estimate" ? "estimated, " : ""}since ${hm(own.from)} UTC` : ` · ${hm(own.from)}–${hm(own.to)} UTC${own.by === "estimate" ? ", estimated" : ""}`) : ""}</p>`
      + (own ? "" : `<p class="np-sub np-assumed">${ours("The field lines")} and the oval are drawn for an assumed Kp 2.</p>`)
      + (own && !own.so && run ? `<p class="np-sub" title="NOAA's estimate starts again from 0 with every three hours.">${kpThirds(run.k).replace(/o$/, "")} so far since ${hm(run.t)} UTC</p>` : "")
      + (peak ? `<p class="np-sub pk">forecast peak ${dot(kpColor(peak.k))}<b>Kp ${kpThirds(peak.k).replace(/o$/, "")}</b>${kpG(peak.k) ? ` (G${kpG(peak.k)})` : ""} in the next 2 days · ${peak.t <= now ? `now until ${due(peak.t + 3 * 3600e3, now, `${hm(peak.t + 3 * 3600e3)} UTC`)}` : readers(peak.t, now) ? window.NowWords.bothHours(peak.t, now) : `${DOW[new Date(peak.t).getUTCDay()]} ${hm(peak.t)} UTC`}</p>` : "") + `</div>`
      + geoLine() + figSlot("geo")
      + `<p class="np-key">Kp colored by the G scale (green, yellow, orange G1, red G3) · gray: NOAA's forecast · aurora power is OVATION's, at the time it forecasts</p>`);

    // ── the Sun's X-rays and the particles at geosynchronous orbit ──
    h += sec("sun", "Sun and radiation", `GOES${data.f107 ? ` · F10.7 ${f(data.f107.v, 0)} sfu` : ""}`,
      sunVals(now) + (last(data.xray) || last(data.prot) || last(data.elec) ? figSlot("sun") + `<p class="np-key">GOES at geosynchronous orbit, last 6 h · 1 pfu = 1 particle/(cm² s sr) · S1–S3: NOAA's radiation storm levels</p>` : ""));

    // ── the spacecraft, grouped by the model's region ──
    let cr;
    if (!stage || !stage.scene || !stage.scene.regionsAt) cr = `<p class="np-n">${failed ? "The positions could not be loaded." : "Waiting for the positions…"}</p>`;
    else {
      const groups = new Map();
      for (const c of stage.scene.regionsAt((now - T0) / 1000)) {
        if (!groups.has(c.region)) groups.set(c.region, { color: c.color, list: [] });
        groups.get(c.region).list.push(c);
      }
      cr = `<ul class="np-reg">${[...groups].map(([reg, g]) => `<li><span class="np-rn"><i style="--c:${esc(g.color)}"></i>${esc(reg)}</span><span class="np-rc">${g.list.map(c => `<i title="${esc(c.name)}: ${f(c.r, c.r >= 100 ? 0 : c.r < 2 ? 2 : 1)} R_E from Earth">${esc(c.name)}</i>`).join("")}</span></li>`).join("")}</ul>`;
    }
    // what has not come, or did not: said here too, where the figure's own line may lie under a card
    if (stage && stage.S && stage.S.waits) {
      const w = stage.S.waits, no = stage.S.lacks();
      if (w.mms || w.craft) cr += `<p class="np-n">Some spacecraft positions have not come yet.</p>`;
      else if (no.mms || no.craft) cr += `<p class="np-n">${no.mms && no.craft ? "No spacecraft positions" : "Some spacecraft positions are missing"}: NASA's archives did not answer.</p>`;
    }
    h += sec("craft", "Spacecraft", "model regions", cr);

    // ── the numbers and the feeds, folded away: a dot per feed, and the details behind them ──
    const dots = inList().map(k => `<i class="${feedClass(k)}" title="${esc(FEEDS[k].label)}"></i>`).join("");
    const nBad = inList().filter(k => ["bad", "stale", "warn"].includes(feedClass(k))).length, nWait = inList().filter(k => feedClass(k) === "wait").length;
    let m = "";
    if (nose && lastRow) {
      const dpN = flowPressure(nose.n, nose.v), dpL = flowPressure(lastRow.n, lastRow.v);
      const row = (k, a, b) => `<tr><th>${k}</th><td>${a}</td><td>${b}</td></tr>`;
      m += `<table class="np-t"><thead><tr><th></th><td>Reaching Earth</td><td>Newest at L1</td></tr></thead><tbody>`
        + row("Measured at L1, UTC", `${hm(nose.row.t)}`, `${hm(lastRow.t)}`) + row("Reaches the nose, UTC", `${hm(nose.row.arr)}`, isFinite(lastRow.arr) ? `${hm(lastRow.arr)}${readers(lastRow.arr, now) ? `<br>${window.NowWords.soonTime(lastRow.arr, now)}` : ""}` : "—")
        + row("Speed, km/s", f(nose.v, 0), f(lastRow.v, 0)) + row("Density, cm⁻³", f(nose.n, 2), f(lastRow.n, 2)) + row("Pressure, nPa", f(dpN, 2), f(dpL, 2))
        + row("B<sub>z</sub> GSM, nT", sg(nose.bz, 1), sg(lastRow.bz, 1)) + row("B<sub>t</sub>, nT", f(nose.bt, 1), f(lastRow.bt, 1)) + `</tbody></table>`;
      m += `<p class="np-n">Each L1 minute is carried to the bow-shock nose (Jelínek et al. 2012, ${f(lastRow.rbs, 1)} R<sub>E</sub>) as a flat front along GSE X at the median speed of the five minutes around it, ${lastRow.how === "eph" ? `from X = ${f(lastRow.xL1, 0)} R<sub>E</sub> (SWPC's position)` : "from SWPC's propagation to 32 R<sub>E</sub>"}.${lastRow.tB ? ` The magnetic field is ${esc(lastRow.srcB || "another monitor")}'s, measured at ${hm(lastRow.tB)}\u00a0UTC and carried ${isFinite(lastRow.xB) ? `from its own X = ${f(lastRow.xB, 0)} R<sub>E</sub>` : "by SWPC's propagation"}: plasma and field are joined by the time they reach the nose.` : ""}${lentText(lastRow.lent, lastRow.src || lastRow.srcB)}${lentText(lastRow.lentB, lastRow.srcB)}${isFinite(lastRow.tSwpc) ? ` SWPC's own propagation reaches 32 R<sub>E</sub> at ${due(lastRow.tSwpc, now)}.` : ""}${view ? ` The drawn surface (Lin et al. 2010) has its nose at ${f(view.linR0, 1)} R<sub>E</sub>.` : ""}</p>`;
    }
    if (kp) m += `<p class="np-n">Kp, 3-hour: ${f(kp.k, 2)} for ${hm(kp.t)}–${hm(kp.t + 3 * 3600e3)} UTC${isFinite(kp.n) ? ` (${kp.n} stations)` : ""}${run ? `; estimated ${f(run.k, 2)} so far since ${hm(run.t)} UTC` : ""}.${sw2(data.swmf)}</p>`;
    {
      const x = last(data.xray), p = last(data.prot), e = last(data.elec), d = last(data.dst), hp = data.hp, bits = [];
      if (x) bits.push(`X-rays (0.1–0.8 nm) ${x.v.toExponential(1)} W/m² at ${hm(x.t)} UTC`);
      if (p) bits.push(`protons ≥10 MeV ${f(p.v, 2)} pfu`);
      if (e) bits.push(`electrons ≥2 MeV ${Math.round(e.v).toLocaleString("en-US")} pfu (NOAA's alert level is 1,000)`);
      if (bits.length) m += `<p class="np-n">GOES, the primary satellite: ${bits.join("; ")}.</p>`;
      const more = [];
      if (d) more.push(`Dst ${sg(d.v, 0)} nT for ${hm(d.t)} UTC (WDC Kyoto's quick-look value, provisional)`);
      if (hp) more.push(`aurora power ${f(hp.n, 0)} GW north and ${f(hp.s, 0)} GW south, OVATION's forecast for ${due(hp.tf, now)}`);
      if (data.f107) more.push(`F10.7 ${f(data.f107.v, 0)} sfu`);
      if (more.length) m += `<p class="np-n">${more.join("; ")}.</p>`;
    }
    if (stage && stage.S) {
      const miss = stage.S.nowMissing || [];
      m += `<p class="np-n">Positions are SSCWeb's ephemeris, for the present the missions' predicted orbits.${miss.length ? ` No position for the present: ${miss.map(esc).join(", ")}.` : ""} ${scrubbed ? "The present's field lines" : "Field lines"} and the oval use ${own ? `Kp ${f(own.kp, 2)} (${esc(kpSource(own))}). Its newest value is of ${hm(own.at)} UTC, ${age(Math.max(0, now - own.at))} ago.` : `Kp 2.0, Helios's assumed value. ${esc(kpWhyNot(now))}`}</p>`;
    }
    m += `<ul class="np-a"><li class="n">No MMS science data in real time: Level 2 files reach the archives weeks after the day.</li><li class="n">GOES, SDO, SOLAR-1 and IMAP windows open in real time; THEMIS, ACE, Wind, DSCOVR and OMNI follow by days to weeks, so pick a past moment for them. Cluster ended in September 2024.</li></ul>`;
    m += `<p class="np-h4">Feeds <em>${document.visibilityState === "hidden" ? "paused while the tab is hidden" : "refreshed while this tab is open"}</em></p><ul class="np-f">${inList().map(feedLine).join("")}</ul>`;
    h += sec("more", "Numbers and sources", `<span class="np-dots">${dots}</span>${nBad ? `${nBad} feed${nBad > 1 ? "s" : ""} need${nBad > 1 ? "" : "s"} a look` : nWait ? `${nWait} feed${nWait > 1 ? "s" : ""} still to come` : "all feeds current"}`, m);
    h += `</div>`;
    // Rebuilding the panel's contents put its scroll back at the top on every update (user report, 2026-11-15): the
    // position is kept across the rebuild.
    const scroll = panel.scrollTop;
    if (panel.dataset.html !== h) {
      // (the keyboard's place too: on the button or link where it was, and not nowhere, each time that a number changes)
      const on = document.activeElement, stops = () => [...panel.querySelectorAll("button, a[href], summary")].filter(e => !e.closest(".ng-x") && !(imgBox && imgBox.contains(e))), at = on && on !== document.body && panel.contains(on) ? stops().indexOf(on) : -1, seen = at >= 0 && on.matches(":focus-visible");
      panel.innerHTML = h; panel.dataset.html = h;
      if (at >= 0) { const L = stops(), e = L.find(q => q.dataset.now && q.dataset.now === on.dataset.now) || L[Math.min(at, L.length - 1)]; if (e) e.focus({ preventScroll: true, focusVisible: seen }); }
    }
    // SWPC's images go back in above "Numbers and sources": the same node, so its pictures are not fetched again
    const body = panel.querySelector(".np-body"), moreEl = body && body.querySelector('[data-k="more"]');
    if (body && imgBox && imgBox.parentNode !== body) body.insertBefore(imgBox, moreEl);
    if (window.NOW_GLOBE && imgBox) { imgBox.hidden = Array.isArray(only) && !picked("images"); if (picked("images")) imgBox.open = true; }
    // the figures: the same nodes, drawn again with the newest data
    if (window.HSO_FIGURE) {
      const specs = { wind: lastRow ? windSpec(now) : null, mp: mpArgs, geo: geoSpec(now), sun: sunSpec(now) };
      for (const sl of panel.querySelectorAll(".np-slot")) {
        const F = figNode(sl.dataset.fig);
        if (!F) continue;
        if (sl.firstChild !== F.el) sl.replaceChildren(F.el);
        if (specs[sl.dataset.fig]) F.draw(specs[sl.dataset.fig]);
      }
    }
    if (panel.scrollTop !== scroll) panel.scrollTop = scroll;
    loadImages();
  }
  const boot = () => { build(); tickClock(); setInterval(() => { tickClock(); render(); }, 15000); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => render());
  if (document.readyState === "loading" && !$("#stage-body")) document.addEventListener("DOMContentLoaded", boot); else boot();   // its place stands above the scripts
})();

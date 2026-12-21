/* The LEO view's all-sky mosaic: which cameras, what to fetch when, and the mosaic for the minute on screen — Helios's
 * AuroraOverlayModel (MMSTrackerMac/Hero/AuroraLayer.swift: skyCandidates, pumpSky, pumpMosaic, pumpClouds,
 * requestSkyMosaic, skyCondition; docs/AURORA.md "Mosaic, round 5" to the review of 2026-12-12) on the page's data layer
 * (js/leo-sky-data.js) and math (js/skymosaic.js). The drawing is js/leo-sky-gl.js.
 *
 *   - The cameras: the line's networks imaging this hour (a montage listed for the hour) where the Sun is 10° or more
 *     below the horizon, on the side of the globe in view, highest latitude first; 24 at rest. With the screen given,
 *     only those that draw on it, best first (Helios's coverage plan, 2026-12-19: `coverageOrder`, S.coveragePlan). While playing, as many
 *     as the speed can keep supplied within 3 requests a second (`playLimit`: 24 at 10× and 60×, 16 at 600×), and any
 *     other whose hour's montage is already in hand. White light: THEMIS. Color: TREx RGB, then the SMILE cameras
 *     checked against their skymaps at sites TREx RGB does not have. Red line: REGO.
 *   - At rest, an hour's montages are asked for once the time has held the hour 0.4 s (a scrub across the night fetches
 *     nothing on the way); the minute's full frames (THEMIS and REGO) once it has held the minute 0.6 s. While playing,
 *     tiles only, and the next hour's montages once playback will reach it within 10 s (in 23 UT, the next day's
 *     listing and hour-0 montages; the last picture stays up past 00 UT until the new day's draws).
 *   - A THEMIS tile is put back into counts above dark by its camera-hour's montage scale and drawn on the frames'
 *     stretch; REGO, TREx RGB and SMILE tiles are drawn as UCalgary rendered them.
 *   - Cloudy (UCalgary's classifier, through AuroraX) and moonlit cameras are drawn under clearer ones and kept out of
 *     the stretch while a clearer camera sets it.
 * Only the automatic scale is offered here (one asinh stretch); Helios also has per-camera and fixed scales.
 */
(function (root) {
  "use strict";
  const HOUR = 3600e3, MIN = 60e3, DAY = 864e5;
  const LINES = { white: ["themis"], color: ["trexRGB", "smile"], red: ["rego"] };
  const VERIFIED_SMILE = new Set(["fsmi", "gill", "kapu", "pina", "rank", "talo", "iowa", "klun", "luck", "pfrr", "rabb", "resu", "sach", "tool", "wash"]);
  const MAX_PLAYING = 16, MAX_REST = 24;
  /** The gate's requests a second (leo-sky-data.js MAX_PER_SECOND). */
  const GATE_PER_SECOND = 3;
  /** How many cameras playback at `rate` (data seconds a second) can keep supplied: a montage per camera-hour through
   *  the gate, at nine tenths of its 3 requests a second (the cloud verdicts and a slow answer take the rest). 24 at
   *  10× and 60×, 16 at 600×; never under 16. Measured 2026-12-18 at 600×: 17 montages took 5.4–6.5 s of the hour's
   *  6 s, so a 17th camera fell behind hour by hour. Until that day it was 16 at every speed: on 2008-03-09 (20 THEMIS
   *  cameras) PINA, KAPU, CHBG and GBAY went blank the moment the timeline played, at any speed, and the legend said
   *  "16 of 16". */
  function playLimit(rate) {
    if (!(rate > 0)) return MAX_PLAYING;
    return Math.max(MAX_PLAYING, Math.min(MAX_REST, Math.floor(0.9 * GATE_PER_SECOND * 3600 / rate)));
  }
  const REST_BEFORE_FETCH = 400, RAW_REST = 600, CLOUD_REST = 400, CLOUD_BACKOFF = 60e3, CLOUD_RETRY = 300e3, PREFETCH_LEAD_S = 10;
  const RAW_RETRY = 60e3, RAW_NOT_FOUND = 1800e3, MONTAGE_RETRY = 60e3, MONTAGE_NOT_FOUND = 600e3, LOOKUP_RETRY = 90e3, LOOKUP_NOT_FOUND = 3600e3;
  const MOONLIT_FRACTION = 0.25, FIRST_LIGHT = Date.UTC(2005, 11, 1);
  /** Past 00 UT while playing, the last day's picture stays up to 10 data minutes while the new day's comes in
   *  (Helios's `midnightCarrySeconds`). */
  const MIDNIGHT_HOLD = 10 * 60e3;
  const NAME = { themis: "THEMIS", trexRGB: "TREx", smile: "SMILE", rego: "REGO" };
  const TABLE_ROW = { themis: 0, trexRGB: 1, smile: 1, rego: 2 };
  const R_E = 6371.2;
  const pad = (n) => String(n).padStart(2, "0");
  const hhmm = (ms) => { const d = new Date(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };

  /** A placement's date ("YYYY-MM-DD", "YYYYMMDD" or "YYYYMM") → ms; `end` takes the last moment of a month/day given. */
  function dateMs(s, end) {
    if (s === "+" || s == null) return end ? Infinity : -Infinity;
    const d = String(s).replace(/-/g, "");
    const y = +d.slice(0, 4), m = d.length >= 6 ? +d.slice(4, 6) : 1, day = d.length >= 8 ? +d.slice(6, 8) : 0;
    if (!end) return Date.UTC(y, m - 1, day || 1);
    return day ? Date.UTC(y, m - 1, day) + DAY - 1 : Date.UTC(y, m, 1) - 1;
  }
  /** Where `site`'s `net` camera stood at `ms` (asi-sites.json `placements`, the network's camera moved more than once),
   *  else the site's own position. */
  function position(site, net, ms) {
    for (const p of site.placements || []) {
      if (p[0] !== net) continue;
      if (ms >= dateMs(p[1], false) && ms <= dateMs(p[2], true)) return { lat: p[3], lon: p[4] };
    }
    return { lat: site.lat, lon: site.lon };
  }

  function create(o = {}) {
    const request = o.request || (() => {});
    const D = root.LeoSkyData, SM = () => root.SkyMosaic, LS = () => root.LunarSky;
    let timer = null, timerAt = Infinity;
    /** Runs the pump again in `ms` (the soonest wanted wins). */
    function later(ms) {
      const at = Date.now() + Math.max(0, ms);
      if (timer && timerAt <= at) return;
      clearTimeout(timer); timerAt = at;
      timer = setTimeout(() => { timer = null; timerAt = Infinity; request(); }, Math.max(0, ms));
    }
    const bump = () => { version++; request(); };
    let version = 0;

    // ── the day's montage listings, per network ──
    const lists = new Map();            // `${net}|${day}` → { bySite, at } | { failed: at }
    const listAsked = new Map();
    function listing(net, ms) {
      const key = `${net}|${Math.floor(ms / DAY) * DAY}`, now = Date.now(), had = lists.get(key);
      const ask = listAsked.get(key);
      if (!(ask && (ask.pending || now - ask.at < (had && had.failed ? 60e3 : 5e3)))) {
        listAsked.set(key, { pending: true, at: now });
        D.montageList(net, ms).then((bySite) => {
          listAsked.set(key, { pending: false, at: Date.now() });
          const old = lists.get(key);
          if (bySite) { if (!old || old.bySite !== bySite) { lists.set(key, { bySite, at: Date.now() }); bump(); } }
          else if (!old || old.failed) { lists.set(key, { failed: Date.now() }); bump(); }
          while (lists.size > 16) lists.delete(lists.keys().next().value);
        });
      }
      return had || null;
    }

    // ── montages (decoded, by camera-hour) ──
    const montages = new Map(), montageMiss = new Map(), montageAsk = new Map();
    const MAX_MONTAGES = 80;
    // ── lookups (once per installation), frames, REGO calibrations, cloud hours ──
    const lookups = new Map(), lookupMiss = new Map(), lookupAsk = new Set();
    const rawFrames = new Map(), rawMiss = new Map(), rawAsk = new Map();
    // "<serial>|<day ms>" (a calibration changes on dated files): the answer; asked now; not asked again before (ms)
    const regoCals = new Map(), regoAsked = new Set(), regoCalMiss = new Map();
    const clouds = new Map(), cloudFailed = new Map();
    let cloudInflight = null, cloudRest = null, cloudLastFailure = 0;
    // the pump's clocks
    let restHour = null, rawRest = null, prefetchFor = null, lastPump = null, rate = 0;
    // the mosaic and what the next one keeps
    let mosaicKey = "", mosaic = null, rawImages = new Map(), rawImagesStamp = "", scaleVersion = 0;
    // the last mosaic that drew a camera, and its line: shown on past 00 UT while playing until the new day's draws
    let lastDrawn = null;
    const kept = { camScales: {}, tops: {}, softs: {}, scales: {}, skies: "", clear: new Set(), montageScales: new Map() };

    const camKey = (c) => `${c.net}:${c.site}`;
    function storeMontage(key, m) {
      montages.set(key, m);
      while (montages.size > MAX_MONTAGES) montages.delete(montages.keys().next().value);
    }
    /** Cancels the montage requests still waiting whose key is not wanted now (a seek, or playback moving on). */
    function cancelMontages(keep) {
      for (const [k, a] of montageAsk) if (!keep.has(k)) { a.abort(); montageAsk.delete(k); }
    }
    function cancelRaw(keep) {
      for (const [k, a] of rawAsk) if (!keep.has(k)) { a.abort(); rawAsk.delete(k); }
    }

    /** The cameras for the line at `ms` (Helios's skyCandidates). */
    function candidates(ms, line, sites, inView, limit, hour) {
      const lst = (net) => { const l = lists.get(`${net}|${Math.floor(ms / DAY) * DAY}`); return l && l.bySite; };
      const taken = new Set();
      const pick = (net, ok = () => true) => {
        const by = lst(net);
        if (!by) return [];
        const out = [];
        for (const s of sites) {
          if (!s.nets.includes(net) || taken.has(s.code) || !ok(s) || !(by[s.code] && by[s.code][hour])) continue;
          const p = position(s, net, ms);
          if (!inView(p.lat, p.lon)) continue;
          out.push({ net, site: s.code, lat: p.lat, lon: p.lon, s });
        }
        out.sort((a, b) => b.lat - a.lat);
        for (const c of out) taken.add(c.site);
        return out;
      };
      const chosen = line === "red" ? pick("rego") : line === "color" ? pick("trexRGB").concat(pick("smile", s => VERIFIED_SMILE.has(s.code))) : pick("themis");
      return chosen.slice(0, Math.max(0, limit));
    }

    /** The cameras in the order Helios's coverage plan gives (`coverageOrder`, 2026-12-19; S.coveragePlan): only those
     *  that draw on screen, each next the one that adds the most good sky there. Each camera's sky (clouds, the Moon) is
     *  taken every 10 data minutes, so playback does not plan again every frame; the plan is made again when the
     *  cameras, their skies, the seams or the view change (where each station falls on screen, to 16 px). While
     *  playing with `skipCloudy`, cloudy cameras the plan puts on screen are left out, except those whose montage for
     *  the hour is in hand; only those on screen are counted as skipped.
     *  Without `u.project` (no screen given), `all` as it is. */
    const coverageMemo = { now: null, next: null };
    let coverageLeftOut = 0, coverageSkipped = 0;
    /** `slot`: "now" for the time on screen (its counts go to the legend), "next" for the next day's hour 0. */
    function coverageOrder(all, t, u, hour, dayMs, slot = "now") {
      const S = SM();
      let leftOut = 0, skipped = 0;
      const done = (list) => { if (slot === "now") { coverageLeftOut = leftOut; coverageSkipped = skipped; } return list; };
      if (!u.project || !(u.width > 0) || !(u.height > 0) || !S || !S.coveragePlan || !all.length) return done(all);
      const t10 = Math.floor(t / 600e3) * 600e3;
      const block = clouds.get(Math.floor(t10 / HOUR) * HOUR) || null;
      const lit = LS() ? LS().illuminatedFraction(t10) : 0;
      const skip = !!(u.playing && u.skipCloudy), hourKey = dayMs + hour * HOUR;
      const cams = [], planned = [];
      let key = `${u.blend === false ? "s" : "b"}|${Math.round(u.width)}x${Math.round(u.height)}`, camsKey = "";
      for (const c of all) {
        const condition = skyCondition(c, t10, block, lit).condition;
        const h = c.net === "rego" ? 230 : 110;
        cams.push({ latDeg: c.lat, lonDeg: c.lon, altitudeKm: h, minElevationDeg: S.minElevationDeg(c.net), condition, networkLayer: S.layer(c.net) });
        planned.push(c);
        camsKey += `|${camKey(c)}${condition}`;
        const q = u.project(c.lat, c.lon, h);
        key += q ? `|${Math.round(q[0] / 16)},${Math.round(q[1] / 16)}` : "|-";
      }
      let order, conds;
      const memo = coverageMemo[slot];
      if (memo && memo.cams === camsKey && memo.key === key) ({ order, conds } = memo);
      else {
        const p = S.coveragePlan(cams, { width: u.width, height: u.height, blend: u.blend !== false, project: u.project });
        order = p.order.map((i) => planned[i]); conds = p.order.map((i) => cams[i].condition);
        coverageMemo[slot] = { key, cams: camsKey, order, conds };
      }
      leftOut = planned.length - order.length;
      if (!skip) return done(order);
      // while playing with skipCloudy: the cloudy cameras on screen are not fetched; one whose montage for the hour is
      // in hand is drawn after the others
      const clear = [], held = [];
      order.forEach((c, k) => {
        if (conds[k] !== S.CONDITION.cloudy) clear.push(c);
        else if (montages.has(`${camKey(c)}|${hourKey}`)) held.push(c);
        else skipped++;
      });
      return done(clear.concat(held));
    }

    /** Every listing of `line`'s networks for the day is in, and none has a camera. */
    function dayEmpty(line, dayMs) {
      return LINES[line].every((n) => { const l = lists.get(`${n}|${dayMs}`); return l && l.bySite && !Object.keys(l.bySite).length; });
    }

    /** A camera's sky at `t` (Helios's skyCondition): cloudy by UCalgary's classifier (REGO looks to the THEMIS
     *  camera at its site first, SMILE to TREx RGB), else moonlit (the Moon up and more than a quarter lit), else clear. */
    function skyCondition(c, t, block, lit) {
      const C = SM().CONDITION, when = `${hhmm(t)} UT`;
      let classified = false;
      if (block) {
        const minute = Math.floor((t - block.start) / MIN);
        const verdict = (net) => { const v = block.verdicts[`${net}:${c.site}`]; return v ? v[minute] || null : null; };
        const own = verdict(c.net);
        if (own) {
          classified = true;
          if (own.cloudy) return { condition: C.cloudy, classified, note: `Cloudy at ${when}, by UCalgary's classifier${own.confidence != null ? ` (${Math.round(own.confidence)} % confidence)` : ""}` };
        } else {
          const others = c.net === "rego" ? ["themis", "trexRGB"] : c.net === "smile" ? ["trexRGB", "themis"] : [];
          for (const n of others) {
            const v = verdict(n);
            if (!v) continue;
            classified = true;
            if (v.cloudy) return { condition: C.cloudy, classified, note: `Cloudy at ${when}, by UCalgary's classifier for the ${NAME[n]} camera here` };
            break;                                          // the first classified camera decides
          }
        }
      }
      if (lit > MOONLIT_FRACTION && LS()) {
        const el = LS().elevationDeg(c.lat, c.lon, t);
        if (el > 0) return { condition: C.moonlit, classified, note: `Moon ${Math.round(el)}° up, ${Math.round(lit * 100)} % lit` };
      }
      return { condition: C.clear, classified, note: null };
    }

    /** The UT hour's cloud verdicts (Helios's pumpClouds): the hour on screen, and while playing the next; at rest
     *  once the time has held the hour 0.4 s; one search at a time, a minute's wait after a failure. */
    function pumpClouds(t, playing) {
      const hour = Math.floor(t / HOUR) * HOUR, now = Date.now();
      const missing = (h) => !clouds.has(h) && now - (cloudFailed.get(h) || 0) >= CLOUD_RETRY;
      let ask = null;
      if (playing) {
        cloudRest = null;
        ask = missing(hour) ? hour : missing(hour + HOUR) ? hour + HOUR : null;
      } else if (missing(hour)) {
        if (!cloudRest || cloudRest.hour !== hour) cloudRest = { hour, since: now };
        const held = now - cloudRest.since;
        if (held >= CLOUD_REST) ask = hour; else if (cloudInflight == null) later(CLOUD_REST - held + 20);
      }
      if (!playing && !clouds.has(hour) && cloudFailed.has(hour)) {
        const left = CLOUD_RETRY - (now - cloudFailed.get(hour));
        if (left > 0) later(left + 50);
      }
      if (ask == null || cloudInflight != null) return;
      const backoff = CLOUD_BACKOFF - (now - cloudLastFailure);
      if (backoff > 0) { if (!playing) later(backoff + 50); return; }
      cloudInflight = ask;
      D.cloudHour(ask).then((b) => {
        cloudInflight = null;
        if (b) {
          clouds.set(ask, b); cloudFailed.delete(ask);
          if (clouds.size > 96) {                           // the hours farthest from this one go
            const far = [...clouds.keys()].sort((x, y) => Math.abs(y - ask) - Math.abs(x - ask));
            for (const k of far.slice(0, clouds.size - 96)) clouds.delete(k);
          }
        } else { cloudFailed.set(ask, Date.now()); cloudLastFailure = Date.now(); }
        bump();
      });
    }
    /** "ready" | "loading" | "unavailable" for the hour on screen (the legend's cloud line). */
    function cloudState(t) {
      const h = Math.floor(t / HOUR) * HOUR;
      if (clouds.has(h)) return "ready";
      if (cloudFailed.has(h)) return "unavailable";
      return "loading";
    }

    /** REGO camera `serial`'s calibration for the day: an answer is kept (null included); a failure to read it is
     *  asked again after a minute (it used to be kept as "no calibration" for the session). */
    async function askCal(serial, dayMs, ms) {
      const calKey = `${serial}|${dayMs}`, held = regoCalMiss.get(calKey);
      if (regoCals.has(calKey) || regoAsked.has(calKey) || (held && Date.now() < held)) return;
      regoAsked.add(calKey);
      try {
        const cal = await D.regoCal(serial, ms);
        regoCals.set(calKey, cal || null); regoCalMiss.delete(calKey);
        while (regoCals.size > 64) regoCals.delete(regoCals.keys().next().value);
      } catch (e) {
        regoCalMiss.set(calKey, Date.now() + RAW_RETRY);
      } finally { regoAsked.delete(calKey); }
    }

    /** Asks for what the minute needs and is missing (Helios's pumpSky + pumpMosaic). `nextCams`: while playing in
     *  hour 23, the cameras of the next day's hour 0 (its listing asked for by update). */
    function pump(t, playing, cams, hour, dayMs, nextCams, ahead) {
      const now = Date.now();
      if (playing && lastPump) {
        const dWall = (now - lastPump.wall) / 1000, dData = (t - lastPump.t) / 1000;
        if (dWall > 0.02 && dData > 0 && dData < 6 * 3600) { const r = dData / dWall; rate = rate > 0 ? 0.7 * rate + 0.3 * r : r; }
      }
      if (!playing) rate = 0;
      lastPump = { t, wall: now };
      const hourStart = dayMs + hour * HOUR;
      let fetchMontages = true;
      if (playing) restHour = null;
      else {
        if (!restHour || restHour.key !== hourStart) restHour = { key: hourStart, since: now };
        const held = now - restHour.since;
        if (held < REST_BEFORE_FETCH) {
          cancelMontages(new Set(cams.map(c => `${camKey(c)}|${hourStart}`)));
          later(REST_BEFORE_FETCH - held + 20);
          fetchMontages = false;
        }
      }
      // montages: this hour, and while playing the next once playback will reach it within 10 s — past 23 UT, the next
      // day's hour 0 for its own cameras (the day's change used to blank the sky until that day's listing and tiles
      // came in)
      let next = null;
      if (fetchMontages) {
        if (playing) {
          if (prefetchFor === hourStart + HOUR || (rate > 0 && (hourStart + HOUR - t) / 1000 / rate < PREFETCH_LEAD_S)) {
            prefetchFor = hourStart + HOUR;
            // (`ahead`: the cameras within the speed's limit; one drawn only because its montage was in hand asks for no more)
            next = hour < 23 ? { h: hourStart + HOUR, day: dayMs, cams: ahead || cams } : { h: dayMs + DAY, day: dayMs + DAY, cams: nextCams || [] };
          }
        } else prefetchFor = null;
        const wanted = cams.map(c => ({ c, h: hourStart, day: dayMs, key: `${camKey(c)}|${hourStart}` }));
        if (next) for (const c of next.cams) wanted.push({ c, h: next.h, day: next.day, key: `${camKey(c)}|${next.h}` });
        cancelMontages(new Set(wanted.map(w => w.key)));
        for (const w of wanted) {
          if (montages.has(w.key) || montageAsk.has(w.key)) continue;
          const miss = montageMiss.get(w.key);
          if (miss && now < miss) { if (!playing && w.h === hourStart) later(miss - now + 50); continue; }
          const l = lists.get(`${w.c.net}|${w.day}`), url = l && l.bySite && l.bySite[w.c.site] && l.bySite[w.c.site][(w.h - w.day) / HOUR];
          if (!url) continue;
          const ac = new AbortController();
          montageAsk.set(w.key, ac);
          D.montage(url, ac.signal).then((px) => {
            if (montageAsk.get(w.key) === ac) montageAsk.delete(w.key);
            if (ac.signal.aborted) return;
            if (!px) {
              // dropped for an earlier caller that no longer wanted it (the request is shared): asked again at once
              const why = D.montageMiss(url);
              if (why !== "cancelled") montageMiss.set(w.key, Date.now() + (why === "notFound" ? MONTAGE_NOT_FOUND : MONTAGE_RETRY));
              bump(); return;
            }
            const m = SM().montagePixels(px.rgba, px.w, px.h, w.c.net);
            if (m) storeMontage(w.key, m);
            bump();
          }).catch(() => {                                   // never left asked: asked again after a minute
            if (montageAsk.get(w.key) === ac) montageAsk.delete(w.key);
            if (!ac.signal.aborted) { montageMiss.set(w.key, Date.now() + MONTAGE_RETRY); bump(); }
          });
        }
      }
      // lookups: THEMIS first (a cold start has its primary cameras up before the others take a share); the next day's
      // with its hour-0 montages
      const lookupHeld = (k) => { const m = lookupMiss.get(k); return m && now < m; };
      const themisPending = cams.some(c => c.net === "themis" && !lookups.has(`${camKey(c)}|${dayMs}`) && !lookupHeld(`${camKey(c)}|${dayMs}`));
      const lookupWant = cams.map(c => ({ c, day: dayMs }));
      if (next && next.day !== dayMs) for (const c of next.cams) lookupWant.push({ c, day: next.day });
      for (const { c, day } of lookupWant) {
        const k = `${camKey(c)}|${day}`;
        if (lookups.has(k) || lookupAsk.has(k) || lookupHeld(k)) continue;
        if (c.net !== "themis" && themisPending) continue;
        lookupAsk.add(k);
        D.lookupFor(c.net, c.site, day + 12 * HOUR).then((l) => {
          lookupAsk.delete(k);
          if (l) { lookups.set(k, l); lookupMiss.delete(k); } else lookupMiss.set(k, Date.now() + LOOKUP_NOT_FOUND);
          bump();
        }, () => { lookupAsk.delete(k); lookupMiss.set(k, Date.now() + LOOKUP_RETRY); bump(); });
      }
      if (cams.length) pumpClouds(t, playing);
      // full frames: at rest only, once the minute has been held 0.6 s
      if (playing) { rawRest = null; cancelRaw(new Set()); return; }
      const minuteStart = Math.floor(t / MIN) * MIN, stamp = minuteStart;
      if (!rawRest || rawRest.key !== stamp) rawRest = { key: stamp, since: now };
      const held = now - rawRest.since;
      const wantRaw = cams.filter(c => (c.net === "themis" || c.net === "rego") && lookups.get(`${camKey(c)}|${dayMs}`));
      const keys = new Set(wantRaw.map(c => `${camKey(c)}|${stamp}`));
      cancelRaw(keys);
      if (held < RAW_REST) { if (wantRaw.length) later(RAW_REST - held + 20); return; }
      for (const c of wantRaw) {
        const key = `${camKey(c)}|${stamp}`, m = rawMiss.get(key);
        if (m && now < m) { if (m - now <= RAW_RETRY) later(m - now + 50); continue; }
        const have = rawFrames.get(key);
        if (have && c.net === "rego" && have.serial != null) {   // a calibration that could not be read: asked again
          const ck = `${have.serial}|${dayMs}`, held = regoCalMiss.get(ck);
          if (!regoCals.has(ck) && !regoAsked.has(ck)) {
            if (held && now < held) later(held - now + 50);
            else askCal(have.serial, dayMs, minuteStart).then(() => later(80));
          }
        }
        if (have || rawAsk.has(key)) continue;
        const ac = new AbortController();
        rawAsk.set(key, ac);
        D.frame(c.net, c.site, minuteStart, { signal: ac.signal }).then(async (f) => {
          if (rawAsk.get(key) === ac) rawAsk.delete(key);
          const why = f ? null : D.frameMiss(c.net, c.site, minuteStart);
          // REGO: the camera's calibration, once per serial and day (kept even if the minute moved on)
          if (f && c.net === "rego" && f.serial != null) await askCal(f.serial, dayMs, minuteStart);
          if (f) { rawFrames.set(key, f); while (rawFrames.size > 160) rawFrames.delete(rawFrames.keys().next().value); }
          else if (!ac.signal.aborted && why !== "cancelled") rawMiss.set(key, Date.now() + (why === "notFound" ? RAW_NOT_FOUND : RAW_RETRY));
          if (f || !ac.signal.aborted) later(80);           // frames that land within a moment of each other make one mosaic
        });
      }
    }

    /** The mosaic at the minute (Helios's requestSkyMosaic): each camera's frame at rest when in hand, else its tile. */
    function build(t, line, cams, playing, dayMs, hour, minute) {
      const S = SM(), C = S.CONDITION;
      const stamp = Math.floor(t / MIN) * MIN;
      if (rawImagesStamp !== stamp) { rawImages = new Map(); rawImagesStamp = stamp; }
      const inputs = [];
      for (const c of cams) {
        const l = lookups.get(`${camKey(c)}|${dayMs}`);
        if (!l) continue;
        const rawKey = `${camKey(c)}|${stamp}`, raw = playing ? null : rawFrames.get(rawKey) || null;
        const m = montages.get(`${camKey(c)}|${dayMs + hour * HOUR}`) || null;
        if (!raw && !m) continue;
        const themis = c.net === "themis" && !!m, miss = rawMiss.get(rawKey);
        const cal = raw && raw.serial != null ? regoCals.get(`${raw.serial}|${dayMs}`) || null : null;
        inputs.push({ c, lookup: l, raw, cal, montage: m,
                      before: themis && hour > 0 ? montages.get(`${camKey(c)}|${dayMs + (hour - 1) * HOUR}`) || null : null,
                      after: themis && hour < 23 ? montages.get(`${camKey(c)}|${dayMs + (hour + 1) * HOUR}`) || null : null,
                      pending: themis && !playing && !raw && !(miss && Date.now() < miss),
                      memo: `${rawKey}|${l.id}|${cal ? "C" : ""}` });
      }
      const block = clouds.get(Math.floor(t / HOUR) * HOUR) || null;
      const lit = LS() ? LS().illuminatedFraction(t) : 0;
      const skies = inputs.map(i => skyCondition(i.c, t, block, lit));
      // the montages in hand and the montage scales measured are in the key: a THEMIS montage that came in after the
      // camera's frame measures its scale only when the mosaic is built again (review of 2026-12-16)
      const key = `${line}|${dayMs}|${hour}|${minute}|${!!block}|v${scaleVersion}|` + inputs.map((i, k) =>
        `${camKey(i.c)}@${i.lookup.id}${i.raw ? "R" : "M"}${i.montage ? "m" : ""}${i.before ? "b" : ""}${i.after ? "a" : ""}`
        + `${i.pending ? "p" : ""}${i.cal ? "C" : ""}${skies[k].condition}`).join(",");
      if (key === mosaicKey) return;
      mosaicKey = key;
      const summary = { time: stamp, raw: 0, montage: 0, drawn: {}, themisTiles: 0, themisLow: null, themisHigh: null,
                        regoScale: null, regoRayleighs: false, regoOffScale: 0, regoEarly: [], cloudy: [], moonlit: [], saturated: [], brightSky: [], notes: {}, classified: 0, moonLit: lit };
      if (!inputs.length) { mosaic = { cams: [], summary }; return; }
      const raws = new Map(), fresh = new Map();
      inputs.forEach((i, k) => {
        if (!i.raw) return;
        let r = rawImages.get(i.memo);
        if (!r) { r = S.rawImage(i.raw, i.lookup, i.cal); if (r) rawImages.set(i.memo, r); }
        if (r) raws.set(k, r);
      });
      const conds = skies.map(s => s.condition);
      const skiesKey = inputs.map((i, k) => (conds[k] !== C.clear ? `${camKey(i.c)}:${conds[k]}` : "")).filter(Boolean).sort().join(",");
      const keptSkies = skiesKey === kept.skies;
      const setters = new Set();
      const clearest = (set) => {
        const ks = [...set.keys()].sort((a, b) => a - b), mask = S.stretchMask(ks.map(k => conds[k]));
        const chosen = ks.filter((k, j) => mask[j]);
        chosen.forEach(k => setters.add(k));
        return chosen.map(k => set.get(k));
      };
      const out = { camScales: Object.assign({}, kept.camScales), tops: Object.assign({}, kept.tops), softs: Object.assign({}, kept.softs),
                    scales: Object.assign({}, kept.scales), montageScales: new Map() };
      const themis = new Map([...raws].filter(([k]) => inputs[k].c.net === "themis"));
      for (const [k, r] of themis) out.camScales[camKey(inputs[k].c)] = S.cameraScale(r.high, kept.camScales[camKey(inputs[k].c)]);
      const clearNow = new Set(inputs.filter((i, k) => conds[k] === C.clear).map(i => camKey(i.c)));
      const steady = ![...inputs.keys()].some(k => conds[k] !== C.clear && kept.clear.has(camKey(inputs[k].c)));
      const arriving = inputs.some(i => i.pending);
      if (themis.size) {
        const set = clearest(themis), keep = keptSkies || (arriving && steady);
        out.tops.themis = S.stretchTop(set.map(r => r.high), keep ? kept.tops.themis : undefined, S.cameraScaleFloor);
        out.softs.themis = S.softening(set.map(r => r.median), keep ? kept.softs.themis : undefined, S.themisSofteningFloor);
      }
      // THEMIS montage tiles in the frames' units (SkyMosaic.MontageScale)
      const tiles = new Map(), assumed = out.softs.themis ?? S.montageAssumedMedian;
      inputs.forEach((i, k) => {
        if (i.c.net !== "themis" || !i.montage) return;
        const spec = S.cameraSpec(i.c.net), id = `${camKey(i.c)}|${dayMs}|${hour}`;
        const r = raws.get(k);
        if (r) {
          const g = S.montageSkyMedian(i.montage, [minute], spec, i.lookup), measured = g != null ? S.makeMontageScale(g, r.median, true) : null;
          if (measured) out.montageScales.set(id, measured);
          return;
        }
        let known = kept.montageScales.get(id);
        if (!(known && known.measured)) {
          const carried = (other, otherHour, theirs, ours) => {
            const s = other && kept.montageScales.get(`${camKey(i.c)}|${dayMs}|${otherHour}`);
            if (!s || !s.measured) return null;
            const a = S.montageSkyMedian(other, theirs, spec, i.lookup), b = S.montageSkyMedian(i.montage, ours, spec, i.lookup);
            return a != null && b != null ? S.carriedScale(s, a, b) : null;
          };
          const c2 = carried(i.before, hour - 1, [57, 58, 59], [0, 1, 2]) || carried(i.after, hour + 1, [0, 1, 2], [57, 58, 59]);
          if (c2) known = c2;
          else if (!known) {
            const mins = []; for (let x = 0; x < 60; x += 5) mins.push(x); mins.push(minute);
            const g = S.montageSkyMedian(i.montage, mins, spec, i.lookup);
            if (g != null) known = S.makeMontageScale(g, assumed, false);
          }
        }
        if (!known) return;
        const img = S.montageImage(i.montage, minute, spec, i.lookup, false), counted = img && S.montageCounts(img, known, i.lookup);
        if (!counted) return;
        out.montageScales.set(id, known);
        tiles.set(k, counted);
      });
      if (!themis.size && tiles.size) {
        const ks = [...tiles.keys()].sort((a, b) => a - b), mask = S.stretchMask(ks.map(k => conds[k]));
        const chosen = ks.filter((k, j) => mask[j]);
        chosen.forEach(k => setters.add(k));
        const set = chosen.map(k => tiles.get(k));
        out.tops.themis = S.stretchTop(set.map(x => x.high), undefined, S.cameraScaleFloor);
        out.softs.themis = S.softening(set.map(x => x.median), steady ? kept.softs.themis : undefined, S.themisSofteningFloor);
      }
      // while tiles stand in for frames, the top on show is not lowered while the sky's level holds
      if (((!themis.size && tiles.size) || arriving) && steady && kept.tops.themis != null && out.tops.themis != null
          && kept.tops.themis > out.tops.themis && out.softs.themis != null && out.softs.themis === kept.softs.themis) out.tops.themis = kept.tops.themis;
      // calibrated REGO: one scale for every camera, in rayleighs
      const regoR = new Map([...raws].filter(([k, r]) => inputs[k].c.net === "rego" && r.rayleighs));
      if (regoR.size) {
        const set = clearest(regoR);
        out.tops.rego = S.regoScale(set.map(r => r.high), keptSkies ? kept.tops.rego : undefined);
        out.softs.rego = S.softening(set.map(r => r.median), keptSkies ? kept.softs.rego : undefined, S.regoSofteningFloor);
      }
      const regoCounts = new Map([...raws].filter(([k, r]) => inputs[k].c.net === "rego" && !r.rayleighs));
      if (regoCounts.size) out.scales.rego = S.commonScale(clearest(regoCounts).map(r => r.high), keptSkies ? kept.scales.rego : undefined, 300);

      const noteSky = (k) => {
        const site = inputs[k].c.site;
        if (conds[k] === C.cloudy) summary.cloudy.push(site); else if (conds[k] === C.moonlit) summary.moonlit.push(site);
        if (skies[k].note) summary.notes[site] = skies[k].note;
        if (skies[k].classified) summary.classified++;
      };
      const made = [];
      inputs.forEach((i, k) => {
        const n = i.c.net, palette = n === "rego" ? 1 : n === "themis" ? 0 : 2;
        const r = raws.get(k), tile = tiles.get(k);
        let full, soft = 0, own = null, image;
        if (r) {
          image = r.image;
          if (n === "themis") {
            full = out.tops.themis ?? S.cameraScaleFloor; soft = out.softs.themis ?? 0;
            if (!setters.has(k)) own = out.camScales[camKey(i.c)];
          } else if (r.rayleighs) {
            full = out.tops.rego ?? S.regoRayleighsScale; soft = out.softs.rego ?? 0;
            if (!setters.has(k)) own = S.regoScale([r.high]);
          } else {
            full = out.scales.rego ?? 8000;
            if (!setters.has(k)) own = S.commonScale([r.high], undefined, 300);
          }
          const shared = full;
          if (own != null && own > full) full = own;
          summary.raw++;
          if (n === "rego" && !r.rayleighs) summary.regoOffScale++;
          if (n === "rego" && r.rayleighs && i.cal && i.cal.early) summary.regoEarly.push({ site: i.c.site, from: i.cal.from });
          if (n === "themis") { summary.themisLow = Math.min(summary.themisLow ?? shared, shared); summary.themisHigh = Math.max(summary.themisHigh ?? shared, shared); }
          if (n === "rego") { if (r.rayleighs || !summary.regoRayleighs) summary.regoScale = shared; summary.regoRayleighs = summary.regoRayleighs || r.rayleighs; }
        } else if (tile) {
          image = tile.image;
          full = out.tops.themis ?? S.cameraScaleFloor; soft = out.softs.themis ?? S.themisSofteningFloor;
          if (!setters.has(k)) own = S.cameraScale(tile.high);
          const shared = full;
          if (own != null && own > full) full = own;
          summary.montage++; summary.themisTiles++;
          summary.themisLow = Math.min(summary.themisLow ?? shared, shared); summary.themisHigh = Math.max(summary.themisHigh ?? shared, shared);
        } else if (n !== "themis" && i.montage) {
          image = S.montageImage(i.montage, minute, S.cameraSpec(n), i.lookup, palette === 2);
          if (!image) return;
          full = 255;
          summary.montage++;
          if (n === "rego") summary.regoOffScale++;
          // more than 30 % of its sky at the rendering's white: no structure left (IOWA's moonlit overcast, 2026-12-18
          // 06:14 UT, drew as a white disc). Dim, in gray, under every other camera, and named in the legend.
          // color tiles only (TREx RGB, SMILE): UCalgary's red montage scale clips on real aurora (LUCK and GILL in the storm
          // of 2024-05-11 06 UT, 47–92 % of the sky at white), so a REGO tile is drawn as it comes
          const tile = palette === 2 ? S.tileSky(image, i.lookup, true) : null;
          if (tile && tile.isSaturated) {
            const gray = palette === 2 ? S.montageImage(i.montage, minute, S.cameraSpec(n), i.lookup, false) : image;
            if (gray) {
              summary.drawn[n] = (summary.drawn[n] || 0) + 1;
              summary.saturated.push(i.c.site);
              summary.notes[i.c.site] = `Saturated at ${hhmm(t)} UT: ${Math.round(tile.saturated * 100)} % of its sky is at the picture's white. It is drawn dim, in gray, under its neighbors.`;
              if (skies[k].classified) summary.classified++;
              made.push(camera(S, i, gray, 0, 255 / S.saturatedLevel, 0, C.saturated, k));
              return;
            }
          }
          // a sky lit all over (IOWA's haze, 2026-12-18 06:14 UT, a pale disc four times as bright as its neighbors):
          // its colors kept, its median drawn at 0.15, under every other camera
          if (tile && tile.isBright) {
            summary.drawn[n] = (summary.drawn[n] || 0) + 1;
            summary.brightSky.push(i.c.site);
            summary.notes[i.c.site] = `Bright sky at ${hhmm(t)} UT: the whole frame is lit, as it is when haze or cloud scatters moonlight or town lights. It is drawn dim, under its neighbors.` + (conds[k] === C.cloudy ? " Cloudy by UCalgary's classifier." : "");
            if (skies[k].classified) summary.classified++;
            made.push(camera(S, i, image, palette, tile.dimmedScale, 0, C.saturated, k));
            return;
          }
        } else return;
        summary.drawn[n] = (summary.drawn[n] || 0) + 1;
        noteSky(k);
        made.push(camera(S, i, image, palette, full, soft, conds[k], k));
      });
      made.sort((a, b) => a.layer - b.layer || a.order - b.order);
      Object.assign(kept, { camScales: out.camScales, tops: out.tops, softs: out.softs, scales: out.scales, skies: skiesKey, clear: clearNow });
      for (const [id, s] of out.montageScales) {
        const old = kept.montageScales.get(id);
        if (s.measured && !(old && old.measured)) scaleVersion++;   // a camera-hour measured for the first time
        if (!old || s.measured || !old.measured) kept.montageScales.set(id, s);
      }
      while (kept.montageScales.size > 400) kept.montageScales.delete(kept.montageScales.keys().next().value);
      mosaic = { cams: made, summary };
    }

    /** One camera for the GPU (LEOSkyCam): its basis and edge, scale, palette, layer and crossfade. */
    function camera(S, i, image, palette, fullScale, softening, condition, order) {
      const l = i.lookup, h = l.altitudeKm, b = S.basis(l.siteLatDeg, l.siteLonDeg);
      const g = S.gammaMax(l.minElevationDeg, h), layer = S.cameraLayer(i.c.net, condition);
      return { network: i.c.net, site: i.c.site, lookup: l, image, layer, order, condition, fullScale, softening,
               k: [[...b.s, Math.cos(g)], [...b.e, 1 / Math.sin(g)], [...b.n, R_E / (R_E + h)],
                   [0, 0, 1 / Math.max(1e-9, fullScale), palette], [0, 0, TABLE_ROW[i.c.net], layer],
                   [softening > 0 ? fullScale / softening : 0, S.blendTau(h), S.edgeFade(h), g]] };
    }

    let tables = null;
    function viewingTables() {
      if (tables) return tables;
      const S = SM(), t = new Float32Array(92 * 3);
      t.set(S.viewingTable(110, "themis"), 0); t.set(S.viewingTable(110, "trexRGB"), 92); t.set(S.viewingTable(230, "rego"), 184);
      return (tables = t);
    }

    /** What the legend says (Helios's skyCaption, scaleText and conditionText). */
    /** What the coverage plan left out (`coverageOrder`), for the sky line. */
    const leftOutText = (play) => (coverageLeftOut > 0 ? ` · ${coverageLeftOut} off screen or covered, not fetched` : "")
      + (play && coverageSkipped > 0 ? ` · ${coverageSkipped} cloudy, skipped while playing` : "");
    function captions(t, line, cams, dayMs, play, instead) {
      const nets = LINES[line], ls = nets.map(n => lists.get(`${n}|${dayMs}`));
      if (ls.every(l => l && l.bySite) && nets.every((n, k) => !Object.keys(ls[k].bySite).length)) {
        if (t < FIRST_LIGHT) return { sky: "Sky images · THEMIS ASI, the first cameras drawn here, began in December 2005" };
        const asked = instead || line;                    // (white light stood in and has no camera either)
        return { sky: asked === "red" ? "Red line · no REGO camera recording this day (REGO began July 2014)"
                                      : `Sky images · no ${asked === "color" ? "THEMIS, TREx or SMILE" : "THEMIS"} camera recording this day` };
      }
      if (!ls.some(l => l && l.bySite)) return { sky: ls.some(l => l && l.failed) ? "Sky images · UCalgary listing unavailable" : "Sky images · loading the day…" };
      if (!cams.length) return { sky: "Sky images · no dark camera imaging in view" };
      const m = mosaic && mosaic.summary, shown = m ? Object.values(m.drawn).reduce((a, b) => a + b, 0) : 0;
      const when = `${hhmm(t)} UT`;
      let sky;
      if (m && shown > 0) {
        const parts = ["themis", "trexRGB", "smile", "rego"].filter(n => m.drawn[n]).map(n => `${NAME[n]} ${m.drawn[n]}`);
        // of every camera imaging in view: while playing fast, more than the speed can draw (`playLimit`), and said so
        const total = Math.max(shown, cams.length, play ? play.total : 0);
        sky = `UCalgary 1-min frames ${when} · ${shown} of ${total} camera${total === 1 ? "" : "s"}` + (parts.length ? ` (${parts.join(", ")})` : "")
          + (m.raw > 0 ? ` · ${m.raw} at full resolution` : "")
          + (play && play.total > play.limit ? ` · at most ${play.limit} at ${Math.round(play.rate)}×, all at 60×` : "")
          + leftOutText(play);
      } else {
        // a camera with no skymap for the day (REGO RABB has none) can never be drawn: not "loading" forever
        const nowMs = Date.now(), noMap = cams.filter((c) => { const h = lookupMiss.get(`${camKey(c)}|${dayMs}`); return h && nowMs < h && !lookups.has(`${camKey(c)}|${dayMs}`); }).length;
        sky = noMap === cams.length ? `Sky images · no skymap for the camera${cams.length === 1 ? "" : "s"} in view`
            : `UCalgary 1-min frames ${when} · 0 of ${cams.length - noMap} camera${cams.length - noMap === 1 ? "" : "s"} · loading…` + leftOutText(play);
      }
      let scale = "UCalgary's montage scale";
      if (line === "color") scale = "True color, UCalgary's montage scale";
      else if (line === "red" && m) {
        if (m.regoRayleighs) scale = `One stretch, top ${Math.round(m.regoScale ?? 5000)} R` + (m.regoOffScale > 0 ? ` · ${m.regoOffScale} not calibrated` : "")
          + (m.regoEarly && m.regoEarly.length ? " · " + m.regoEarly.map(e => `${e.site.toUpperCase()} uses its first calibration (${e.from.slice(0, 4)}-${e.from.slice(4, 6)}-${e.from.slice(6)})`).join(" · ") : "");
        else if (m.regoScale != null) scale = `0–${Math.round(m.regoScale)} counts above dark`;
      } else if (line === "white" && m && m.themisHigh != null) {
        scale = `One stretch, top ${Math.round(m.themisHigh)} counts above dark` + (m.raw === 0 && m.themisTiles > 0 ? " (montage tiles, approximate)" : "");
      }
      let cond = null;
      const drawn = m ? m.raw + m.montage : 0;
      if (drawn > 0) {
        let cloud;
        if (m.cloudy.length) cloud = "Cloudy (UCalgary's classifier): " + m.cloudy.map(s => s.toUpperCase()).sort().join(", ");
        else if (m.classified > 0) cloud = m.classified < drawn ? `No camera cloudy (UCalgary's classifier, ${m.classified} of ${drawn} cameras classified)` : "No camera cloudy (UCalgary's classifier)";
        else cloud = { ready: "Not classified for cloud by UCalgary yet", unavailable: "Cloud verdicts unavailable", loading: "Cloud verdicts · loading…" }[cloudState(t)];
        const lit = m.moonLit || 0, pct = `${Math.round(lit * 100)} % lit`;
        let moon;
        if (!m.moonlit.length) moon = lit <= MOONLIT_FRACTION ? `Moon ${pct}` : m.cloudy.length ? "Moon down at the cameras not cloudy" : "Moon down";
        else if (m.moonlit.length === drawn) moon = `Moon up at every camera, ${pct}`;
        else moon = `Moon up, ${pct}: ` + m.moonlit.map(s => s.toUpperCase()).sort().join(", ");
        cond = `${cloud} · ${moon}` + (m.saturated.length ? " · Saturated, drawn dim in gray: " + m.saturated.map(s => s.toUpperCase()).sort().join(", ") : "")
          + (m.brightSky.length ? " · Bright sky, drawn dim: " + m.brightSky.map(s => s.toUpperCase()).sort().join(", ") : "");
      }
      return { sky, scale, condition: cond };
    }

    /**
     * Once per drawn frame of the LEO view: `ms` (the epoch on screen), `playing`, `rate` (the playback speed, data
     * seconds a second; measured when not given), `line` ("white" | "color" | "red"),
     * `sites` (S.asi), `inView(latDeg, lonDeg)` (the Sun 10° or more below the horizon there, on the side in view);
     * for the coverage plan (`coverageOrder`) `dark(latDeg, lonDeg)` (the Sun 10° or more below the horizon there),
     * `project(latDeg, lonDeg, altKm)` → [x, y] on screen or null, `width`, `height`, `blend`; `skipCloudy`.
     * → { mosaic: { cams, summary } | null, cams (the candidates), captions, tables }.
     */
    function update(u) {
      if (!D || !SM()) return { mosaic: null, cams: [], captions: { sky: "Sky images · could not load" }, tables: null };
      const t = u.ms, dayMs = Math.floor(t / DAY) * DAY, hour = new Date(t).getUTCHours(), minute = new Date(t).getUTCMinutes();
      for (const n of LINES[u.line]) listing(n, t);
      // The line chosen has no camera recording this day (Color on 2015-10-16, four years before TREx RGB; Red line
      // before REGO): white light is drawn in its place and the legend says so. Until 2026-12-18 nothing was drawn, with
      // one gray line in the legend to say why (the user: "the mosaic never forms").
      let line = u.line, instead = null;
      if (line !== "white" && dayEmpty(line, dayMs)) { instead = line; line = "white"; listing("themis", t); }
      // playing through 23 UT: the next day's listing now, and its hour-0 cameras for the montages asked ahead
      let nextCams = null;
      if (u.playing && hour === 23) {
        for (const n of LINES[line]) listing(n, dayMs + DAY);
        // in the plan's order too, once the day's listing is in (it takes the next day's skies at 00 UT)
        nextCams = coverageOrder(candidates(dayMs + DAY, line, u.sites, u.project && u.dark ? u.dark : u.inView, Infinity, 0), dayMs + DAY, u, 0, dayMs + DAY, "next")
          .slice(0, playLimit(u.rate > 0 ? u.rate : rate));
      }
      // every camera imaging in view, in the coverage plan's order (farthest north first without a screen): at rest
      // the first 24; while playing the first `playLimit`,
      // and any other whose montage for the hour is in hand (it costs no request: a camera drawn at rest stays through
      // its hour when the timeline plays, and a stretch played before shows whole)
      // with the screen given (`project`, `width`, `height`), the plan decides what is in view: `dark` alone picks the
      // candidates, so a camera whose station is past the globe's edge but whose sky reaches over it is one
      const all = coverageOrder(candidates(t, line, u.sites, u.project && u.dark ? u.dark : u.inView, Infinity, hour), t, u, hour, dayMs);
      const playRate = u.rate > 0 ? u.rate : rate, limit = u.playing ? playLimit(playRate) : MAX_REST;
      const hourKey = dayMs + hour * HOUR;
      const cams = u.playing ? all.filter((c, k) => k < limit || montages.has(`${camKey(c)}|${hourKey}`)) : all.slice(0, limit);
      pump(t, u.playing, cams, hour, dayMs, nextCams, u.playing ? all.slice(0, limit) : null);
      build(t, line, cams, u.playing, dayMs, hour, minute);
      let shown = mosaic && mosaic.summary && Math.floor(mosaic.summary.time / DAY) * DAY === dayMs ? mosaic : null;
      if (shown && shown.cams.length) lastDrawn = { mosaic: shown, line };
      else if (u.playing && lastDrawn && lastDrawn.line === line && t - dayMs < MIDNIGHT_HOLD
               && Math.floor(lastDrawn.mosaic.summary.time / DAY) * DAY === dayMs - DAY
               && (cams.length > 0 || LINES[line].some(n => !lists.has(`${n}|${dayMs}`)))) {
        shown = lastDrawn.mosaic;                         // the day just changed: the last picture until the new day's draws
      }
      const play = u.playing ? { total: all.length, limit, rate: playRate } : null;
      const cap = captions(t, line, cams, dayMs, play, instead);
      if (instead && !/recording this day|before December 2005/.test(cap.sky)) cap.sky = `No ${instead === "red" ? "REGO" : "TREx or SMILE"} camera recorded this day. White light is drawn. · ${cap.sky}`;
      return { mosaic: shown, cams, line, captions: cap, tables: viewingTables(), version };
    }
    /** A station's sky note at the minute drawn (the hover card), or null. */
    const note = (site) => (mosaic && mosaic.summary.notes[site]) || null;
    const conditionOf = (site) => (mosaic ? (mosaic.summary.saturated.includes(site) ? "saturated" : mosaic.summary.brightSky.includes(site) ? "bright sky" : mosaic.summary.cloudy.includes(site) ? "cloudy" : mosaic.summary.moonlit.includes(site) ? "moonlit" : null) : null);
    return { update, note, conditionOf, stats: () => D.stats() };
  }

  const api = { create, position, LINES, playLimit };
  root.LeoSky = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

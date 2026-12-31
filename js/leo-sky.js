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
 *   - With only the light drawn, at rest: the search for cloud verdicts, then every camera's montage for the hour, which holds its
 *     dark level, then the full frames, which sharpen it. A frame is not drawn before its montage is in (it stood as a white disc).
 *   - With the whole pictures, at rest, once the time has held 0.45 s (a scrub across the night fetches nothing on the way), each camera's first
 *     picture comes first, in the coverage plan's order: the minute's full frame (THEMIS and REGO), or the hour's montage
 *     for the color cameras, which have no full frame here. Then the cloud verdicts, and each other camera's montage as its
 *     frame is in, so that a scrub within the hour and the play button have tiles at once. While playing,
 *     tiles only, and the next hour's montages once playback will reach it within 10 s (in 23 UT, the next day's
 *     listing and hour-0 montages; the last picture stays up past 00 UT until the new day's draws).
 *   - A THEMIS tile is put back into counts above dark by its camera-hour's montage scale and drawn on the frames'
 *     stretch; REGO, TREx RGB and SMILE tiles are drawn as UCalgary rendered them. UCalgary renders THEMIS's by rank, hour by
 *     hour, so the scale is measured on a full frame of the hour (`pumpScales`: while playing, one per camera-hour).
 *   - Cloudy (UCalgary's classifier, through AuroraX) and moonlit cameras are drawn under clearer ones and kept out of
 *     the stretch while a clearer camera sets it.
 * Only the automatic scale is offered here (one asinh stretch); Helios also has per-camera and fixed scales.
 */
(function (root) {
  "use strict";
  const HOUR = 3600e3, MIN = 60e3, DAY = 864e5;
  // "all": every network of white light and color as one sky, one camera per site, color where a site has it
  const LINES = { all: ["trexRGB", "smile", "themis"], white: ["themis"], color: ["trexRGB", "smile"], red: ["rego"] };
  /** The networks whose full frames can be read (.pgm.gz). TREx RGB's and SMILE's are HDF5: their hourly tiles are drawn. */
  const hasFrames = (net) => net === "themis" || net === "rego";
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
  const REST_BEFORE_FETCH = 400, RAW_REST = 450, FRAME_LEAD = 2500, CLOUD_REST = 400, CLOUD_BACKOFF = 60e3, CLOUD_RETRY = 300e3, PREFETCH_LEAD_S = 10;
  const RAW_RETRY = 60e3, RAW_NOT_FOUND = 1800e3, MONTAGE_RETRY = 60e3, MONTAGE_NOT_FOUND = 600e3, LOOKUP_RETRY = 90e3, LOOKUP_NOT_FOUND = 3600e3;
  const MOONLIT_FRACTION = 0.25, FIRST_LIGHT = Date.UTC(2005, 11, 1);
  /** Past 00 UT while playing, the last day's picture stays up to 10 data minutes while the new day's comes in
   *  (Helios's `midnightCarrySeconds`). */
  const MIDNIGHT_HOLD = 10 * 60e3;
  /** UCalgary posts a day's files while the day goes on, REGO's up to hours after it (js/hso-live.js KEO_OPEN): until 3 h after the
   *  day's end an empty list says that none is posted yet, not that no camera recorded. */
  const dayOpen = (dayMs) => Date.now() < dayMs + DAY + 3 * HOUR;
  /** UCalgary posts a night while it goes on: the hour of a THEMIS, TREx or SMILE camera is written anew about every 20 minutes, and REGO's
   *  comes 1 to 2 hours after it and is written anew 6 to 36 hours after it (2026-12-22). So for a time within LIVE_FOR of the present, the
   *  picture is of a minute posted, at most LIVE_BACK earlier, and an hour that may have grown is asked for again every LIVE_AGAIN, or every
   *  LATE_AGAIN once it is long over. */
  const LIVE_FOR = 3 * HOUR, LIVE_BACK = 3 * HOUR, LIVE_AGAIN = 5 * MIN, LATE_AGAIN = HOUR, LIVE_DONE = 15 * MIN, LIVE_HALF = 40 * MIN, LIVE_HOLD = 30e3, LIVE_PATIENCE = 8e3;
  /** The cameras stop near −11°, some minutes before the Sun is at the −10° that counts as dark here: a file that ends this close to it, and was read
   *  SEEN_BY after it, is complete: its last picture is written up to 20 minutes later, and that is on the web up to 21 minutes after (RESU's of 22:00:05,
   *  2026-12-22, came between 22:17:34 and 22:21:06). And how long the globe must have stood still before the minute drawn near the present is changed [ms]. */
  const STOPS_EARLY = 20 * MIN, SEEN_BY = 45 * MIN, LIVE_SETTLE = 600;
  /** A network's files of one writing end up to this many minutes apart (2026-12-22 05:44 UT: THEMIS :28–:30, SMILE :28–:29, TREx :08–:11). */
  const SAME_WRITING = 3;
  /** An hour's last file is written as it ends; TREx's comes about 20 minutes after that, REGO's about 90. (Every network's hour counted as whole 15
   *  minutes after its end, REGO's before it was posted at all: in a simulated night, 2027-03-20, the red line stood at 11:58 from 13:44 to 14:59, with
   *  12:29 and 12:38 posted, and in every hour the last minutes came 10 to 15 minutes late.) */
  const WRITTEN_LATE = { trexRGB: 20 * MIN, rego: 90 * MIN };
  const lastWriting = (net, h) => h + HOUR + (WRITTEN_LATE[net] || 0);
  const NAME = { themis: "THEMIS", trexRGB: "TREx", smile: "SMILE", rego: "REGO" };
  /** The unit each network's tiles are measured in for "only the light" (a key of SkyMosaic.SKY): THEMIS's are put in counts. */
  const TILE_UNIT = { themis: "counts", trexRGB: "color", smile: "smile", rego: "regoTile" };
  /** The tops only the light is drawn to in color and in REGO's tiles, of 255: fixed steps, so that a minute looks the same
   *  whatever was looked at before. */
  const TILE_TOPS = [60, 80, 105, 140, 185, 255];
  /** While playing, and while the time bar is dragged, the cameras' light is worked out in slices this long [ms], one a drawn frame,
   *  and the last picture stays up until all are in, for at most SLICE_LATE [ms]. A minute begun is finished, however far the
   *  clock has gone on: at 600× a minute lasts six drawn frames, and none was ever done in time. */
  const SLICE = 7, SLICE_LATE = 400;
  /** Twilight counts with the Sun above this elevation [°]: under it a fiftieth of what it is at −12° is left. */
  const DUSK_ENDS = -17.5;
  /** The cloud verdicts of this many minutes to both sides count for how a camera is drawn (`cloudShare`). */
  const CLOUD_NEAR = 6;
  /** At rest, while the minute's cameras come in, a top on show is kept until it is this many times the one they ask for. (While playing it is lowered
   *  by a tenth a minute, `S.easedTop`: until 2026-12-22 it was held up to that, and then let go in one step.) */
  const TOP_HOLD = 1.8;
  // the most a color tile's curve takes under the Moon (of 255; `take` in `build`)
  const MOON_TAKE = 12;
  // how much a moonlit sky must have changed in the hour before its gray no longer says that it is cloud (`S.movedMean`)
  const MOVED_MUCH = [0.4, 0.6];
  // moonlight (LunarSky.moonlight) under which a color camera's violet and deep red light counts as aurora: none; and from which on it does not: a full Moon at 5°
  const MOON_RED = [0, 0.03];
  // a THEMIS camera's signs (`S.hourSigns`) under this are cloud's; from here to where they are aurora's the two are not told apart
  const SIGNS_CLOUD = -1;
  // a camera without a verdict is named in the legend from this brightness on (0 to 1, `S.brightestDrawn`), the least that shows on the map: `spot` for a small patch,
  // `fringe` for what of a color camera's light has not aurora's color, where the rest has (the edge of a green arc is pale), `most` for the brightest pixel (with the faint veil over a camera's sky, about 30 of 255 on the map)
  const NAMED_FROM = Object.freeze({ wide: 0.045, fringe: 0.1, spot: 0.12, most: 0.08 });
  /** The gate's turns in an hour of data that are left to the cloud verdicts, when the scales' full frames are asked for. */
  const CLOUD_TURNS = 4;
  const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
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
    /** Runs the pump again in `ms` (the soonest wanted wins). A timer stands still while the computer sleeps and the clock goes on: one that is
     *  past its time counts for now, and holds nothing up. (Until 2026-12-22 it refused every wait after it, and loading stopped part way.) */
    function later(ms) {
      const now = Date.now(), at = now + Math.max(0, ms);
      if (timer && timerAt <= at) { if (timerAt > now - 2e3) return; request(); }
      clearTimeout(timer); timerAt = at;
      timer = setTimeout(() => { timer = null; timerAt = Infinity; request(); }, Math.max(0, ms));
    }
    const bump = () => { version++; request(); };
    let version = 0;
    // the page is seen again, or the line is back: what waited is looked at at once
    for (const [on, what] of [[root, "online"], [root, "pageshow"], [root.document, "visibilitychange"]]) if (on && on.addEventListener) on.addEventListener(what, () => { if (!(root.document && root.document.hidden)) request(); });

    // ── the day's montage listings, per network ──
    const lists = new Map();            // `${net}|${day}` → { bySite, at } | { failed: at }
    const listAsked = new Map(), listTold = new Map();      // listTold: network → when another's file told of a new hour: a list from before that is asked for again
    /** Wakes the view when `net`'s listing of the day is due again. Near the present, and paused, nothing else did: one that could not be had comes
     *  back as it was, and the hours posted since were not seen (2026-12-22). */
    let nearNow = false;
    const listLater = (net, ms) => { const due = nearNow && D.listingDue ? D.listingDue(net, ms) : Infinity; if (due < Infinity) later(Math.max(5e3, due) + 50); };
    function listing(net, ms, lane = 1) {
      const key = `${net}|${Math.floor(ms / DAY) * DAY}`, now = Date.now(), had = lists.get(key);
      const ask = listAsked.get(key);
      if (ask && !ask.pending && had && had.failed && ask.at + ask.wait > now) later(ask.at + ask.wait - now + 50);
      if (!(ask && (ask.pending || now - ask.at < (had && had.failed ? ask.wait : 5e3)))) {
        listAsked.set(key, { pending: true, at: now });
        D.montageList(net, ms, listTold.get(net), lane).then((bySite) => {
          // a failure is asked again after a minute, then two, at most five, and not before UCalgary's own cooldown ends; the
          // view is woken for it (paused, nothing drew, and a dropped listing stayed dropped)
          const fails = bySite ? 0 : ((ask && ask.fails) || 0) + 1, wait = bySite ? 0 : Math.max(Math.min(300e3, 60e3 * 2 ** (fails - 1)), D.resting ? D.resting().ucalgary : 0);
          listAsked.set(key, { pending: false, at: Date.now(), fails, wait });
          const old = lists.get(key);
          if (bySite) { if (!old || old.bySite !== bySite) { lists.set(key, { bySite, at: Date.now() }); bump(); } listLater(net, ms); }
          else if (!old || old.failed) { lists.set(key, { failed: Date.now() }); bump(); }
          while (lists.size > 16) lists.delete(lists.keys().next().value);
        });
      }
      return had || null;
    }

    // ── montages (decoded, by camera-hour) ──
    const montages = new Map(), montageMiss = new Map(), montageAsk = new Map(), colorFailed = new Set();   // colorFailed: `candidates`
    // (80 of them are 160 MB. A phone and an iPad keep 56: the hour's and the hour before's of all the cameras that are drawn)
    const HAND = !!(root.HsoDevice && root.HsoDevice.hand), MAX_MONTAGES = HAND ? 56 : 80, MAX_FULL = HAND ? 64 : 160;
    // ── lookups (once per installation), frames, REGO calibrations, cloud hours ──
    const lookups = new Map(), lookupMiss = new Map(), lookupAsk = new Set(), lookupNone = new Set();       // lookupNone: no skymap covers it
    /** Camera c's lookup on the day holding `ms`, or null. */
    const lookupOn = (c, ms) => lookups.get(`${camKey(c)}|${Math.floor(ms / DAY) * DAY}`) || null;
    const rawFrames = new Map(), rawMiss = new Map(), rawAsk = new Map();
    // "<serial>|<day ms>" (a calibration changes on dated files): the answer; asked now; not asked again before (ms)
    const regoCals = new Map(), regoAsked = new Set(), regoCalMiss = new Map();
    const clouds = new Map(), cloudFailed = new Map();
    let cloudInflight = null, cloudRest = null, cloudLastFailure = 0;
    // the pump's clocks
    let opening = true;                                     // the first look: nobody is stepping through the hours yet, so nothing is waited out
    let restHour = null, rawRest = null, prefetchFor = null, lastPump = null, rate = 0, listRest = null;
    // the mosaic and what the next one keeps
    let mosaicKey = "", mosaic = null, rawImages = new Map(), rawImagesStamp = "";
    // when only the light was switched on; the networks the day's stations have
    let lightOn = false, lightSince = 0, stationNets = null;
    // the last mosaic that drew a camera, and its line: shown on past 00 UT while playing until the new day's draws
    let lastDrawn = null;
    // the picture at rest, held as the timeline starts until the tiles can draw its cameras; null once they can
    let carry = null, wasPlaying = false;
    // the mosaic last given out: the legend and the stations' notes speak of it
    let onShow = null;
    // (apart for the whole pictures and for only the light: a stretch kept from one is not the other's)
    const keeper = () => ({ camScales: {}, tops: {}, softs: {}, scales: {}, skies: "", ranks: new Map(), line: null, at: 0 });
    const keeps = { whole: keeper(), light: keeper() };
    // this minute's tiles as they are drawn (a mosaic is built again as each camera comes in): cleared with the minute
    let tileMemo = new Map();
    // the minute whose light is being worked out, since when (`open`: not done yet)
    let work = { stamp: null, at: 0, open: false };
    // "<net>:<site>|<hour ms>" → the minute from which an hour's dark level gives way to the next hour's while playing: :42, or
    // when the next hour's tiles came in, so that the level does not step then
    const joins = new Map();

    const camKey = (c) => `${c.net}:${c.site}`;
    let grown = 0;
    const versions = new Map();                            // "<camera>|<hour ms>" → { tag, n } of the file stored last, also once it was let go
    /** Keeps a camera-hour's montage (`at`: when the file came; the keogram window may have fetched it an hour ago). One that takes an older version's place is told apart from it (`n`), and what was worked out from
     *  the older one goes: which minutes are blank, and THEMIS's scale (UCalgary ranks the grays of the hour as a whole). Also when the older one was let go
     *  meanwhile (MAX_MONTAGES): until 2026-12-25 a minute that it did not hold stayed blank, and the grays kept its scale. */
    function storeMontage(key, m) {
      const had = versions.get(key);
      if (had && had.tag === m.tag && !montages.has(key)) m.n = had.n;
      else if (had) {
        m.n = ++grown;
        montages.delete(key); montageScales.delete(key); scaleTried.delete(key); tileMemo = new Map();
        for (const k of blanks.keys()) if (k.startsWith(`${key}|`)) blanks.delete(k);
        for (const k of scaleFailed) if (k.startsWith(key)) scaleFailed.delete(k);
      }
      versions.delete(key); versions.set(key, { tag: m.tag, n: m.n });
      while (versions.size > 1000) versions.delete(versions.keys().next().value);
      m.since = m.at ?? Date.now();                         // when this version came (`at`: when it was read last)
      montages.set(key, m);
      while (montages.size > MAX_MONTAGES) montages.delete(montages.keys().next().value);
    }
    /** The minutes of the hour that a montage holds, and the last of them, or -1. */
    const minutesOf = (m) => m.minutes || (m.minutes = SM().imagedMinutes(m)), lastMinute = (m) => { const on = minutesOf(m); return on.length ? on[on.length - 1] : -1; };
    /** When `net`'s montage of the hour `h` is to be asked for again [ms], or Infinity: it came while UCalgary may still have written it anew, for 3
     *  hours after the hour and for REGO 48 (13 UT of 2026-12-20 at RESU was, 35 h 48 min after it), and is not whole. (However long ago that
     *  was: a page that slept through the rest of a night kept its half-written hour until it was loaded anew.) */
    const againAt = (m, h, net) => (m.at >= h + HOUR + (net === "rego" ? 48 : 3) * HOUR || (net !== "rego" && lastMinute(m) >= 59) ? Infinity
      : m.again || (m.asked || m.at) + (Date.now() < h + 4 * HOUR ? LIVE_AGAIN : LATE_AGAIN));
    /** When a montage in hand of `net`'s hour `h` without a picture of the minute `ms` is to be asked for again [ms], or Infinity. UCalgary writes a
     *  network's files together: at once when one that came later has the minute, or the hour has been over for LIVE_DONE since, and once more, 5 minutes
     *  on, if it lacked it still. Near the present that is all, as the two that `newestPosted` asks for tell of the next writing. (Each waited out its
     *  5 minutes, and the picture on show gave way after LIVE_HOLD to the one or two cameras that had the minute.) */
    function lackedAt(m, h, net, ms) {
      const due = againAt(m, h, net), whole = lastWriting(net, h) + LIVE_DONE;
      let told = Date.now() > whole ? whole : 0;
      if (due < Infinity) for (const [k, x] of montages) if (x.since > told && k.startsWith(`${net}:`) && +k.slice(k.indexOf("|") + 1) + lastMinute(x) * MIN >= ms) told = x.since;
      return told > Math.max(m.at, m.asked || 0) ? 0 : nearNow && !(told && m.at < told + LIVE_AGAIN) ? Infinity : due;
    }
    const colorNet = (net) => net === "trexRGB" || net === "smile";
    /** The dark level of a camera-hour's tiles (S.montageDark), worked out once, when both the montage and the camera's
     *  lookup are in hand; null when the hour has too few minutes, undefined while the lookup is awaited. */
    function darkOf(m, net, lookup) {
      if (m && m.dark === undefined && lookup) m.dark = SM().montageDark(m, SM().cameraSpec(net), lookup, colorNet(net));
      return m ? m.dark : null;
    }
    /** What a THEMIS camera-hour's tiles say of aurora or cloud (S.hourSigns), once per camera-hour. */
    function signsOf(m, c, lookup, hour) {
      if (m && m.signs === undefined && lookup) m.signs = SM().hourSigns(m, SM().cameraSpec("themis"), lookup, "themis", c.site, (x) => skyOver(lookup, hour + x * MIN), hour);
      return m ? m.signs : null;
    }
    /** Works out what a montage that came in will be asked for, here and not in the next mosaic, for all its cameras at once: its dark level (`darkOf`),
     *  and a THEMIS camera's signs (25 ms a camera-hour), unless the hour's verdicts are in and have one of that camera. */
    function workOut(m, c, lookup, hour) {
      darkOf(m, c.net, lookup);
      const block = clouds.get(hour);
      if (m && lookup && c.net === "themis" && !(block && verdictOf(c, block, 30))) signsOf(m, c, lookup, hour);
    }
    /** A THEMIS tile's gray → counts above dark, by its camera-hour's scale. */
    const counts = (scale) => (g) => SM().MontageScale.counts(scale, g);
    /** What lights a station's sky besides aurora at `ms`: { sun: its elevation, west: in twilight, the [east, north] it is over, shine:
     *  moonlight, moon: its direction or null }. */
    function skyOver(lookup, ms) {
      const la = lookup.siteLatDeg, lo = lookup.siteLonDeg, shine = LS() ? LS().moonlight(la, lo, ms) : 0, sun = SM().sunElevationDeg(la, lo, ms);
      return { sun, west: sun > DUSK_ENDS ? SM().sunOver(la, lo, ms) : null, shine, moon: shine > 0 ? LS().direction(la, lo, ms) : null };
    }
    /** What the grays of each THEMIS camera-hour's tiles stand for: "<camera>|<hour ms>" → S.MontageScale: by all of the hour's own full frames
     *  measured, else the one measured nearest. */
    const montageScales = new Map(), scaleFailed = new Set();
    function keepScale(key, scale) {
      const old = montageScales.get(key) || null, now = SM().MontageScale.kept(old, scale);
      if (now === old) return old;
      montageScales.set(key, now);
      while (montageScales.size > 400) montageScales.delete(montageScales.keys().next().value);
      return now;
    }
    /** Camera c's scale for the hour `h`: measured on a full frame of it, else carried over from the hour beside it (its last three minutes'
     *  sky is this one's first three), else assumed. Without a measured one a level stepped at every hour while playing. */
    function scaleOf(c, h, lookup) {
      const S = SM(), key = `${camKey(c)}|${h}`, m = montages.get(key), spec = S.cameraSpec("themis"), first = [0, 1, 2], last = [57, 58, 59];
      let scale = montageScales.get(key) || null;
      if (!m || (scale && scale.age === 0)) return scale;
      for (const d of [-HOUR, HOUR]) {
        const other = `${camKey(c)}|${h + d}`, from = montageScales.get(other), theirs = montages.get(other), tried = from && `${key}|${from.id}`;
        if (!from || !theirs || (scale && from.age + 1 >= scale.age) || scaleFailed.has(tried) || lookupOn(c, h + d) !== lookup) continue;
        const got = S.MontageScale.carried(from, theirs, d < 0 ? last : first, m, d < 0 ? first : last, spec, lookup, S.MONTAGE_LEAST_MEDIAN + 0.5 * S.skyAdds(lookup, skyOver(lookup, d < 0 ? h : h + HOUR)));
        if (got) scale = keepScale(key, got); else { scaleFailed.add(tried); if (scaleFailed.size > 600) scaleFailed.clear(); }
      }
      if (!scale && !scaleFailed.has(key)) {
        const minutes = S.imagedMinutes(m).filter((x, k, all) => k % Math.max(1, Math.trunc(all.length / 12)) === 0), gray = S.montageSkyMedian(m, minutes, spec, lookup);
        if (gray != null) scale = keepScale(key, S.MontageScale.assumed(gray, S.montageAssumedMedian + minutes.reduce((a, x) => a + S.skyAdds(lookup, skyOver(lookup, h + x * MIN)) / minutes.length, 0)));
        if (!scale) scaleFailed.add(key);
      }
      return scale;
    }
    /** Cancels the montage requests still waiting whose key is not wanted now (a seek, or playback moving on). */
    function cancelMontages(keep) {
      for (const [k, a] of montageAsk) if (!keep.has(k)) { a.abort(); montageAsk.delete(k); }
    }
    function cancelRaw(keep) {
      for (const [k, a] of rawAsk) if (!keep.has(k)) { a.abort(); rawAsk.delete(k); }
    }

    /** A color camera whose montage for the hour is in hand and holds no picture of the minute (it started later, or
     *  stopped): "All" draws the site's THEMIS camera then. Kept per camera and minute. */
    const blanks = new Map();
    function blankAt(c, hourStart, minute) {
      const key = `${camKey(c)}|${hourStart}`, m = montages.get(key), l = lookups.get(`${camKey(c)}|${Math.floor(hourStart / DAY) * DAY}`);
      if (!m || !l) return false;
      const k = `${key}|${minute}`;
      if (!blanks.has(k)) { blanks.set(k, !SM().montageImage(m, minute, SM().cameraSpec(c.net), l, true)); if (blanks.size > 600) blanks.delete(blanks.keys().next().value); }
      return blanks.get(k);
    }
    /** Whether a color camera is at white for most of the hour `h`, by the Moon or on cloud: over 30 % of its sky, by its green, in most of its
     *  minutes. SMILE exposes for a dark sky (2026-12-22 05 UT, the Moon 95 % lit: 9 of 13 cameras). Aurora on a moonless night is not meant. */
    function whiteHour(c, h) {
      const m = montages.get(`${camKey(c)}|${h}`), l = lookupOn(c, h), S = SM();
      if (!m || !l) return false;
      if (m.white === undefined) {
        const on = S.imagedMinutes(m), some = on.filter((x, k) => k % Math.max(1, Math.trunc(on.length / 8)) === 0), spec = S.cameraSpec(c.net);
        m.white = some.filter((x) => { const tile = S.montageImage(m, x, spec, l, true), sky = tile && S.tileSky(tile, l, true); return sky && sky.isSaturated; }).length > some.length / 2;
      }
      if (!m.white) return false;
      const mid = h + 30 * MIN, sky = skyCondition(c, mid, clouds.get(h) || null, moonAt(mid));
      return sky.moonUp || sky.condition === S.CONDITION.cloudy;
    }
    /** The last minute [ms] up to `stamp` with the Sun 10° or more below the horizon there: Infinity while it is so at `stamp`, -Infinity without
     *  one in the last LIVE_BACK. (Asked for at every redraw near the present: a dawn is looked for once per place and ten minutes.) */
    const dawns = new Map();
    function darkUntil(lat, lon, stamp) {
      const dark = (ms) => SM().sunElevationDeg(lat, lon, ms) <= -10, key = `${lat},${lon}|${Math.floor(stamp / (10 * MIN))}`;
      if (dark(stamp)) return Infinity;
      if (!dawns.has(key)) {
        let back = 10 * MIN;
        while (back <= LIVE_BACK + 10 * MIN && !dark(stamp - back)) back += 10 * MIN;
        let a = stamp - back, b = a + 10 * MIN;             // dark at a, not at b
        while (b - a > MIN) { const c = a + Math.round((b - a) / 2 / MIN) * MIN; if (dark(c)) a = c; else b = c; }
        dawns.set(key, back > LIVE_BACK + 10 * MIN ? -Infinity : a);
        while (dawns.size > 400) dawns.delete(dawns.keys().next().value);
      }
      return dawns.get(key);
    }
    /** Where the globe is on the screen, to 16 px: its poles and four points of its equator. */
    const viewKey = (u) => [[90, 0], [-90, 0], [0, 0], [0, 90], [0, 180], [0, -90]].map(([la, lo]) => { const q = u.project(la, lo, 0); return q ? `|${Math.round(q[0] / 16)},${Math.round(q[1] / 16)}` : "|-"; }).join("");
    /** Those of `list` ({ c }) with some of their sky on the screen; without one, those on the side of the globe in view. (Every camera in service
     *  decided for the minute drawn until 2026-12-22: Yellowknife alone in view, 40 minutes behind the others, was an empty globe. S.mayBeOnScreen is
     *  the quick test, and says yes to some just past the edge: where the station is not on the screen itself, the plan is asked for that camera.)
     *  One with less than a tenth of its sky there counts only where none with more has a picture of the last LIVE_BACK (`fresh`): FSMI's rim, posted to
     *  14:09, decided over Iowa at dawn, and the screen was empty for 160 s with LUCK's 13:55 on it (a simulated night, 2026-12-22). */
    let sight = { key: "", of: new Map() };
    function inSight(list, u, fresh) {
      if (!u.project || !(u.width > 0) || !(u.height > 0)) return list;
      const S = SM(), key = `${u.width}x${u.height}${viewKey(u)}`;
      if (sight.key !== key) sight = { key, of: new Map() };
      const part = (x, h) => {                              // the share of its sky on the screen, at 48 points
        const b = S.basis(x.c.lat, x.c.lon), g = S.gammaMax(S.minElevationDeg(x.c.net), h);
        let on = 0, of = 0;
        for (let r = 1; r < 8; r += 2) for (let a = 0; a < 12; a++) {
          const q = g * r / 8, phi = a * Math.PI / 6, p = [0, 1, 2].map(k => Math.cos(q) * b.s[k] + Math.sin(q) * (Math.cos(phi) * b.e[k] + Math.sin(phi) * b.n[k])), at = u.project(Math.asin(p[2]) * 180 / Math.PI, Math.atan2(p[1], p[0]) * 180 / Math.PI, h);
          of += r; if (at && at[0] >= 0 && at[1] >= 0 && at[0] <= u.width && at[1] <= u.height) on += r;
        }
        return on / of;
      };
      const near = (x) => {                                 // 3: on the screen, 2: its edge is, 1: on the side in view
        const k = `${camKey(x.c)}|${x.c.lat}`, h = x.c.net === "rego" ? 230 : 110;
        if (!sight.of.has(k)) {
          const sky = { latDeg: x.c.lat, lonDeg: x.c.lon, altitudeKm: h, minElevationDeg: S.minElevationDeg(x.c.net), condition: S.CONDITION.clear }, p = u.project(x.c.lat, x.c.lon, h);
          const may = p && p[0] >= 0 && p[1] >= 0 && p[0] <= u.width && p[1] <= u.height ? 3 : !S.mayBeOnScreen(sky, u) ? 0 : part(x, h) >= 0.1 ? 3
            : S.coveragePlan([sky], { width: u.width, height: u.height, blend: true, project: u.project }).order.length > 0 ? 2 : 0;
          sight.of.set(k, may || (p ? 1 : 0));
        }
        return sight.of.get(k);
      };
      const on = list.filter(x => near(x) > 1), main = on.filter(x => near(x) > 2);
      return !on.length ? list.filter(x => near(x) > 0) : main.some(fresh) ? main : on;
    }
    /** For a time `t` within LIVE_FOR of the present, the posted minute that shows the most, as Helios's SkyPosted.newest: of the sites in view (`inSight`)
     *  dark enough to record it, the share that has a picture of it, worth half as much for each LIVE_HALF of age. (UCalgary writes its networks
     *  up to ten minutes apart: the newest minute of all had 13 of 20 cameras, one eleven minutes older had every one. The sites the Sun had stopped
     *  counted too until 2026-12-22: at dawn the picture stayed up to 90 minutes behind.) A site counts by the newest of its cameras. UCalgary writes a
     *  network's files together, so those of the newest writing seen, and those read since it came, tell for the others; an hour whose last
     *  writing was LIVE_DONE ago is whole, unless two read since say otherwise, or none can be read for LIVE_PATIENCE: then as far as those in hand go.
     *  { ms, waiting: too few are in hand to tell, read: a file in hand has it, probe: the cameras, with their hours, whose montages would, and those in
     *  hand that may have grown, play: while playing, the minute to draw: the clock's own as long as half as many as could be have it, else the newest
     *  that they have }; { none: true, probe }: no picture of the last three hours in them yet; or null: `t` is not recent, or nothing is posted.
     *  (Those in hand were not asked for again until 2026-12-22: the new hour's color ended at :08, the hour before was drawn for having more cameras,
     *  and nothing asked for the new hour again until THEMIS's came, 40 minutes later.) */
    const probed = new Map();                              // "<net>|<hour ms>" → since when its montages are awaited
    function newestPosted(t, line, sites, u) {
      const now = Date.now(), H = Math.floor(t / HOUR) * HOUR, stamp = Math.floor(t / MIN) * MIN, asks = !u.playing;
      if (now - t > LIVE_FOR || t > now + 5 * MIN) return null;
      // each camera with the newest hour listed for it
      const all = [], files = new Map(), probe = [];
      for (const s of sites) {
        let n = 0;
        for (const net of LINES[line]) {
          if (!s.nets.includes(net) || (net === "smile" && !VERIFIED_SMILE.has(s.code))) continue;
          for (let h = H; h > t - LIVE_BACK - HOUR; h -= HOUR) {
            const day = Math.floor(h / DAY) * DAY, l = listOf(net, day), key = `${net}:${s.code}|${h}`;
            if (!(l && l.bySite && l.bySite[s.code] && l.bySite[s.code][(h - day) / HOUR])) continue;
            const p = position(s, net, h), m = montages.get(key), last = m ? lastMinute(m) : null, miss = montageMiss.get(key), until = darkUntil(p.lat, p.lon, stamp);
            if (until < h || until < stamp - LIVE_BACK || lookupNone.has(`${net}:${s.code}|${day}`)) continue;      // (the last: no skymap, never drawn)
            if (!m && miss > now) { if (asks) later(miss - now + 50); continue; }
            // (`past`: its last picture in hand of the hour before, for as long as this hour's file is on its way)
            const past = !m && montages.get(`${net}:${s.code}|${h - HOUR}`), to = past ? h - HOUR + lastMinute(past) * MIN : -Infinity;
            all.push({ c: { net, site: s.code, lat: p.lat, lon: p.lon, s }, id: `${net}|${h}`, h, m, last, until, drawn: last !== -1 && !n++, behind: false,
                       past: to >= h - HOUR && stamp - to <= LIVE_BACK ? Math.min(to, until) : -Infinity });
            if (last !== -1) break;                         // (without a picture yet: the hour before counts)
          }
        }
      }
      const sees = inSight(all, u, x => x.last == null || (x.last >= 0 && stamp - x.h - x.last * MIN <= LIVE_BACK)), cams = sees.filter(x => x.last !== -1), begun = sees.filter(x => x.last === -1 && againAt(x.m, x.h, x.c.net) < Infinity);
      if (!cams.length && !begun.length) return null;
      for (const x of cams) { const f = files.get(x.id) || { id: x.id, h: x.h, cams: [], end: null, none: false }; f.cams.push(x); files.set(x.id, f); }
      /** The montage in hand may get later minutes. (Read before the camera's dawn was well over, it may lack the last: in a simulated night a picture of
       *  11:39 was on show at 12:14, and 11:52 was posted.) */
      const grows = (x) => x.last < 59 && againAt(x.m, x.h, x.c.net) < Infinity && (x.h + x.last * MIN < x.until - STOPS_EARLY || x.m.at < x.until + SEEN_BY + (WRITTEN_LATE[x.c.net] || 0));
      for (const f of files.values()) {
        const over = lastWriting(f.cams[0].c.net, f.h), whole = now > over + LIVE_DONE, held = f.cams.filter(x => x.m).sort((x, y) => y.m.at - x.m.at);
        // (the newest writing seen: the files of it, and when the first of them came; those read in the minute before that are not older)
        const far = Math.max(-1, ...held.map(x => x.last)), newest = held.filter(x => x.last >= far - SAME_WRITING), since = Math.min(...newest.map(x => x.m.since)) - MIN;
        f.far = far < 0 ? -Infinity : f.h + far * MIN; f.came = since + MIN;
        const tell = held.filter(x => (whole ? x.m.at >= over : newest.includes(x) || x.m.at >= since)), lasts = tell.map(x => x.last).sort((x, y) => x - y);
        // (two have to tell, or as many as there are: one that the Sun has stopped has no more to say)
        const two = Math.min(2, whole ? f.cams.length : f.cams.filter(x => !x.m || grows(x)).length);
        const late = tell.length < two && now - (probed.get(f.id) ?? now) > LIVE_PATIENCE;
        // (when none can be read again, what is in hand counts: with a server that did not answer from 07 to 08 UT, a view turned to was empty for 11 minutes,
        // THEMIS's files to 06:29 in hand)
        if (whole) f.end = tell.length >= two ? lasts[lasts.length - 1] : late && far >= 0 ? far : 59;
        else if (tell.length >= two || (late && tell.length)) f.end = lasts[lasts.length >> 1];
        else if (late) f.none = true;
        for (const x of held) x.behind = !tell.includes(x) && grows(x);
        if (!asks) continue;
        if (tell.length >= two) probed.delete(f.id);
        else if (!late) { if (!probed.has(f.id)) probed.set(f.id, now); later(LIVE_PATIENCE - (now - probed.get(f.id)) + 50); }
        // Asked for again: two of those that got farthest and may go on, where it is dark still if there are, and those behind the newest writing until they
        // have been read well after it came. (Every file that could still change was, every 5 minutes, until 2026-12-22.)
        // For the first time: as many as make two (a group given up on too: a failure of three minutes cost the hour's color pictures 40), those that
        // would be drawn first: a site's color camera, THEMIS where there is none
        const more = held.filter(grows).sort((x, y) => (x.until === y.until ? 0 : y.until > x.until ? 1 : -1)), most = Math.max(-1, ...more.map(x => x.last)), short = more.filter(x => x.last < far - SAME_WRITING && x.m.at < since + LIVE_AGAIN);
        // Over, and complete: only those behind are asked for. (None was, and one read since the hour's end counted as known. In a simulated night, REGO on
        // 2026-12-22, four of eight cameras had 04:59 at 06:48, the other four, read at 06:33, were not asked for again, and the picture stayed at 04:29
        // until the next hour's files came at 07:00.)
        const done = whole && f.end === 59, pair = done ? [] : more.filter(x => x.last >= most - SAME_WRITING).slice(0, 2);
        if (done && !short.length) continue;
        // (one behind the newest writing is asked for at once: while it waited out its 5 minutes, the minute could not be told for LIVE_PATIENCE)
        for (const x of more) if (x.last < far - SAME_WRITING) x.to = far;
        probe.push(...pair, ...short.filter(x => !pair.includes(x)),
                   ...f.cams.filter(x => !x.m).sort((x, y) => y.drawn - x.drawn).slice(0, done ? 0 : Math.max(0, 2 - more.length)));
      }
      while (probed.size > 40) probed.delete(probed.keys().next().value);
      // THEMIS's and SMILE's files are written at the same minutes: a later picture in one network's has the other's asked for at once, and one of a new hour
      // the other's list. (Each waited out its own 5 minutes. In a simulated night, 2027-04-20, Resolute Bay went from 05:29 to 05:49 with THEMIS's four, back to
      // 05:29 as a color camera was listed, and to 05:49 again with SMILE's, within 35 s.)
      const late = (net) => WRITTEN_LATE[net] || 0, tells = (net, ok) => [...files.values()].find(f => f.far > -Infinity && late(f.cams[0].c.net) >= late(net) && ok(f));
      if (asks) {
        for (const x of probe) if (x.m && x.last >= 0) x.told = !!tells(x.c.net, f => f.far > x.h + (x.last + SAME_WRITING) * MIN && f.came > Math.max(x.m.at, x.m.asked || 0));
        for (const net of LINES[line]) {
          const top = Math.max(...all.filter(x => x.c.net === net).map(x => x.h)), f = (!stationNets || stationNets.has(net)) && tells(net, f => f.h > top);
          if (f && f.came > (listTold.get(net) || 0)) { listTold.set(net, f.came); listAsked.delete(`${net}|${Math.floor(f.h / DAY) * DAY}`); listing(net, f.h); }
        }
      }
      // (a file begun without a picture yet: two of a network's hour are asked for again, and the others once one that came later has some. None was
      // until 2026-12-22, and its camera stayed in the hour before until the next one)
      const some = new Map();
      if (asks) for (const x of begun) {
        const f = files.get(x.id), n = (some.get(x.id) || 0) + 1; some.set(x.id, n);
        if (n <= 2 || (f && f.cams.some(y => y.m && y.m.since > x.m.at))) probe.push(x);
      }
      const asked = probe.map(({ c, h, to, told }) => ({ c, h, to, told }));
      // each site's last picture, or null while it is not known: none after the minute asked for, nor later than the Sun let it. `past`: what it has in hand
      // until its next file is in, and if that hangs. (Without it, each time the next hour of the one camera still in the dark was listed, the picture went
      // back to the minute of those that had stopped at dawn.)
      const ends = new Map();
      for (const x of cams) {
        const f = files.get(x.id), last = x.behind && f.end != null ? Math.max(x.last, f.end) : x.last ?? f.end, had = ends.get(x.c.site);
        const end = f.none ? (x.past > -Infinity ? x.past : null) : last == null ? null : Math.min(stamp, x.h + last * MIN, x.until), past = Math.max(x.past, end ?? -Infinity, had ? had.past : -Infinity);
        if ((f.none && end == null) || stamp - (end ?? x.h + 59 * MIN) > LIVE_BACK) continue;
        if (!had || x.h > had.h || (x.h === had.h && (end ?? Infinity) > (had.end ?? Infinity))) ends.set(x.c.site, { h: x.h, end, until: x.until, past });
        else had.past = past;
      }
      const of = [...ends.values()], sure = of.filter(e => e.end != null).length;
      if (!of.length && ![...files.values()].some(f => f.none)) return asked.length ? { none: true, probe: asked } : null;      // (all of them longer ago, or without a picture yet)
      if (!sure || 5 * sure < 4 * of.length) {
        const hours = (of.length ? of : cams).map(e => e.h).sort((x, y) => y - x);
        return { ms: Math.min(stamp, hours[(hours.length - 1) >> 1] + 59 * MIN), waiting: true, probe: asked };
      }
      const known = of.map(e => ({ end: e.end ?? e.past, until: e.until })).filter(e => e.end > -Infinity);
      const share = (m) => known.filter(e => e.end >= m).length / Math.max(1, known.filter(e => e.end >= m || e.until >= m).length), worth = (m) => share(m) * 2 ** ((m - stamp) / LIVE_HALF);
      const minutes = [...new Set(known.map(e => e.end))].sort((x, y) => y - x), half = Math.max(...minutes.map(share)) / 2;      // (of two worth the same, the newer)
      const ms = minutes.reduce((x, y) => (worth(y) > worth(x) ? y : x));
      // (a file asked for only now, or due to be asked for again within LIVE_PATIENCE, can have the minute `m`: a camera just listed was taken to end where the
      // others of its network do. Of two files read in the same minute one was not written anew yet: 11:29, 11:09, 11:29 within 7 s of a turn)
      const awaits = (m) => cams.some(x => x.drawn && x.until >= m && (x.m ? probe.includes(x) && x.h + x.last * MIN < m && x.h + HOUR > m && againAt(x.m, x.h, x.c.net) - now < LIVE_PATIENCE
        : x.h === Math.floor(m / HOUR) * HOUR || probe.includes(x)));
      return { ms, worth, awaits, waiting: false, read: cams.some(x => (x.m ? x.h <= ms && x.h + x.last * MIN >= ms : x.h - HOUR <= ms && x.past >= ms)), probe: asked,
               play: share(stamp) >= half || !known.some(e => e.until >= stamp) ? stamp : minutes.find(m => share(m) >= half) };
    }
    /** The cameras for the line at `ms` (Helios's skyCandidates). In "All" and "Color", a site's next camera (TREx RGB, SMILE, THEMIS) is
     *  drawn when the first has no picture of the minute, or its montage of the hour failed, until it is in hand; in "All" also when the
     *  color camera is at white (`whiteHour`), once THEMIS's own montage is in. `passed` gets the one not drawn that is still to be asked for
     *  (`blank`: again, as its file in hand has no picture of the minute; `coming`: THEMIS's picture, in hand, is drawn until it is in). */
    function candidates(ms, line, sites, inView, limit, hour, passed = null) {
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
          const c = { net, site: s.code, lat: p.lat, lon: p.lon, s };
          if (colorNet(net)) {
            const h = Math.floor(ms / DAY) * DAY + hour * HOUR, key = `${camKey(c)}|${h}`;
            if (colorFailed.has(key) && !montages.has(key)) { if (passed) passed.push(c); continue; }
            const minute = new Date(ms).getUTCMinutes(), other = lst("themis"), at = position(s, "themis", ms);
            const w = line === "all" && s.nets.includes("themis") && other && other[s.code] && other[s.code][hour] ? { net: "themis", site: s.code, lat: at.lat, lon: at.lon, s } : null;
            const inHand = (x) => montages.has(`${camKey(x)}|${h}`) && !!lookupOn(x, h);
            // (near the present the site went dark each time the color camera's new hour was listed, until that file was in, 2026-12-22)
            if (passed && w && !inHand(c) && inHand(w) && !blankAt(w, h, minute)) { c.coming = true; passed.push(c); continue; }
            if (blankAt(c, h, minute)) {                    // (a file that may have grown since: TREx RGB's are written later than the others)
              if (passed && againAt(montages.get(key), h, net) < Infinity) { c.blank = true; passed.push(c); }
              continue;
            }
            if (w && whiteHour(c, h)) { if (!inHand(w)) { if (passed) passed.push(w); } else if (!blankAt(w, h, minute)) continue; }
          }
          out.push(c);
        }
        out.sort((a, b) => b.lat - a.lat);
        for (const c of out) taken.add(c.site);
        return out;
      };
      const chosen = line === "red" ? pick("rego")
        : line === "all" ? pick("trexRGB").concat(pick("smile", s => VERIFIED_SMILE.has(s.code)), pick("themis"))
        : line === "color" ? pick("trexRGB").concat(pick("smile", s => VERIFIED_SMILE.has(s.code))) : pick("themis");
      return chosen.slice(0, Math.max(0, limit));
    }

    /** The cameras in the order Helios's coverage plan gives (`coverageOrder`, 2026-12-19; S.coveragePlan): only those
     *  that draw on screen, each next the one that adds the most good sky there. Each camera's sky (clouds, the Moon) is
     *  taken every 10 data minutes, so playback does not plan again every frame; the plan is made again when the
     *  cameras, their skies, the seams or the view change (where each station falls on screen, to 16 px). While
     *  playing with `skipCloudy`, cloudy cameras the plan puts on screen are left out, except those whose montage for
     *  the hour is in hand; only those on screen are counted as skipped.
     *  Without `u.project` (no screen given), `all` as it is. */
    // near the present, at rest: the minute drawn last { line, ms, clock: the time shown then, wall: and the time it was, held: since when another waits,
    // jumped: the time shown went on by more than 150 s meanwhile, moved: it was set anew, read: a file in hand has it, full: it shows four in five of its
    // cameras }, and where the globe is on the screen, since when
    let live = null, turned = { view: null, at: 0 };
    let againAsked = 0;                                    // when a montage was asked for again last
    /** The cameras that would be drawn at rest at `ms`, in the plan's order; one of them is a color camera whose montage in hand ends before it, while
     *  that is asked for again, or due to be. */
    function camerasAt(ms, line, u) {
      const dayMs = Math.floor(ms / DAY) * DAY, hour = new Date(ms).getUTCHours(), dark = (la, lo) => SM().sunElevationDeg(la, lo, ms) <= -10, passed = [];
      const now = candidates(ms, line, u.sites, u.project && u.dark ? dark : u.inView, Infinity, hour, passed), h = dayMs + hour * HOUR;
      const may = (c) => { const key = `${camKey(c)}|${h}`; return montageAsk.has(key) || lackedAt(montages.get(key), h, c.net, ms) < Date.now() + 30e3; };
      return coverageOrder(now.concat(passed.filter(c => c.blank && may(c) && !now.some(x => x.site === c.site))), ms, u, hour, dayMs, "next").slice(0, MAX_REST);
    }
    const coverageMemo = { now: null, next: null, soon: null };
    let coverageLeftOut = 0, coverageSkipped = 0;
    /** `slot`: "now" for the time on screen (its counts go to the legend), "next" for the next hour, "soon" for later in this one. */
    function coverageOrder(all, t, u, hour, dayMs, slot = "now") {
      const S = SM();
      let leftOut = 0, skipped = 0;
      const done = (list) => { if (slot === "now") { coverageLeftOut = leftOut; coverageSkipped = skipped; } return list; };
      if (!u.project || !(u.width > 0) || !(u.height > 0) || !S || !S.coveragePlan || !all.length) return done(all);
      const t10 = Math.floor(t / 600e3) * 600e3;
      const block = clouds.get(Math.floor(t10 / HOUR) * HOUR) || null;
      const moon = moonAt(t10), skip = !!(u.playing && u.skipCloudy), hourKey = dayMs + hour * HOUR;
      const cams = [], planned = [];
      // (the globe's own place and size too: with one station in view near the center, zooming hardly moves it)
      let key = `${u.blend === false ? "s" : "b"}|${Math.round(u.width)}x${Math.round(u.height)}${viewKey(u)}`, camsKey = "";
      for (const c of all) {
        const condition = skyCondition(c, t10, block, moon).condition;
        const h = c.net === "rego" ? 230 : 110;
        cams.push({ latDeg: c.lat, lonDeg: c.lon, altitudeKm: h, minElevationDeg: S.minElevationDeg(c.net), condition, networkLayer: u.line === "all" ? 0 : S.layer(c.net) });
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

    /** Asks for `net`'s list of the hour's full frames, once; after a failure, again in a minute (a redraw at rest asked for
     *  a failing list every time, three a second, and the frames, montages and cloud verdicts waited behind it). */
    const hourAsk = new Map();                            // "<net>|<hour ms>" → { at } | { failed: ms }
    function askHour(net, t, hourStart, lane = 1) {   // (lane: with only the light drawn the frames come after the montages, and so does their list)
      const key = `${net}|${hourStart}`, had = hourAsk.get(key), now = Date.now();
      if (had && !(had.failed && now - had.failed >= RAW_RETRY)) return;
      hourAsk.set(key, { at: now });
      while (hourAsk.size > 48) hourAsk.delete(hourAsk.keys().next().value);
      Promise.resolve(D.rawListing(net, t, lane)).then((l) => { if (!l) { hourAsk.set(key, { failed: Date.now() }); later(RAW_RETRY + 50); } }, () => { hourAsk.set(key, { failed: Date.now() }); later(RAW_RETRY + 50); });
    }

    /** `net`'s cameras of the day: as listed, none (not asked for) where no station of the day has one, or null. */
    const listOf = (net, dayMs) => (stationNets && !stationNets.has(net) ? { bySite: {} } : lists.get(`${net}|${dayMs}`) || null);
    /** Every listing of `line`'s networks for the day is in, and none has a camera. */
    function dayEmpty(line, dayMs) {
      return LINES[line].every((n) => { const l = listOf(n, dayMs); return l && l.bySite && !Object.keys(l.bySite).length; });
    }

    /** The Moon at `t`: how much of it is lit, and the share of its light it has in a lunar eclipse (1 outside one). */
    const moonAt = (t) => (LS() ? { lit: LS().illuminatedFraction(t), eclipse: LS().eclipse(t) } : { lit: 0, eclipse: 1 });
    /** UCalgary's verdict on camera c's sky in minute `minute` of an hour's list: its own, else that of another camera at its site (REGO looks to
     *  the THEMIS camera first, SMILE to TREx RGB) → { cloudy, confidence, by: that camera's network, doubted: the site's other camera calls it
     *  clear }, or null. */
    const BESIDE = { rego: ["themis", "trexRGB"], smile: ["trexRGB", "themis"], trexRGB: ["trexRGB", "themis"], themis: ["themis"] };
    function verdictOf(c, block, minute) {
      const of = (net) => { const v = block.verdicts[`${net}:${c.site}`]; return (v && v[minute]) || null; };
      for (const by of BESIDE[c.net]) {
        const v = of(by), other = of(by === "themis" ? "trexRGB" : "themis");
        if (v) return { cloudy: v.cloudy, confidence: v.confidence, by, doubted: !!(v.cloudy && other && !other.cloudy) };
      }
      return null;
    }
    /** A camera's sky at `t` (Helios's skyCondition): cloudy by UCalgary's classifier, else moonlit (the Moon up, with more than a quarter
     *  of a full Moon's lit part), else clear. `moonUp`: the Moon is up there, cloudy or not. */
    function skyCondition(c, t, block, moon) {
      const C = SM().CONDITION, v = block ? verdictOf(c, block, Math.floor((t - block.start) / MIN)) : null, classified = !!v;
      const el = moon.lit * moon.eclipse > MOONLIT_FRACTION && LS() ? LS().elevationDeg(c.lat, c.lon, t) : null, moonUp = el != null && el > 0;
      if (v && v.cloudy) {
        const who = v.by !== c.net ? ` for the ${NAME[v.by]} camera here` : v.confidence != null ? ` (${Math.round(v.confidence)} % confidence)` : "";
        return { condition: C.cloudy, classified, moonUp, note: `Cloudy at ${hhmm(t)} UT, by UCalgary's classifier${who}` };
      }
      if (moonUp) return { condition: C.moonlit, classified, moonUp, note: `Moon ${Math.round(el)}° up, ${Math.round(moon.lit * 100)} % lit${moon.eclipse < 0.98 ? ", in eclipse" : ""}` };
      return { condition: C.clear, classified, moonUp, note: null };
    }
    /** How cloudy a camera's sky counts as at the minute `stamp`, by the verdicts of the CLOUD_NEAR minutes to both sides, the near ones
     *  most (past the hour's edge, those of the hour beside it once they are in): { share: of the verdicts, sure: of those with 80 %
     *  confidence or more and no doubt, both 0 to 1, known: there is one }. A verdict that changed by the minute switched a camera on and off (THEMIS at
     *  sunrise, storms: 2024-05-11 06 UT). */
    function cloudShare(c, stamp, block) {
      let all = 0, share = 0, sure = 0;
      for (let d = -CLOUD_NEAR; block && d <= CLOUD_NEAR; d++) {
        const ms = stamp + d * MIN, b = ms < block.start ? clouds.get(block.start - HOUR) : ms >= block.start + HOUR ? clouds.get(block.start + HOUR) : block;
        const v = b ? verdictOf(c, b, Math.floor((ms - b.start) / MIN)) : null, w = CLOUD_NEAR + 1 - Math.abs(d);
        if (!v) continue;
        all += w; if (v.cloudy) { share += w; if (!(v.confidence < 80) && !v.doubted) sure += w; }
      }
      return all ? { share: share / all, sure: sure / all, known: true } : { share: 0, sure: 0, known: false };
    }

    /** The UT hour's cloud verdicts (Helios's pumpClouds): the hour on screen, and while playing the next; at rest
     *  once the time has held the hour 0.4 s, and within CLOUD_NEAR minutes of its edge the hour beside it too, as those verdicts count
     *  there (`cloudShare`); one search at a time, a minute's wait after a failure. */
    function pumpClouds(t, playing) {
      const hour = Math.floor(t / HOUR) * HOUR, now = Date.now();
      const missing = (h) => !clouds.has(h) && now - (cloudFailed.get(h) || 0) >= CLOUD_RETRY;
      const into = (t - hour) / MIN, side = into < CLOUD_NEAR ? hour - HOUR : into >= 60 - CLOUD_NEAR && hour + HOUR <= now ? hour + HOUR : null;
      const rest = missing(hour) ? hour : clouds.has(hour) && side != null && missing(side) ? side : null;
      let ask = null;
      if (playing) {
        cloudRest = null;
        ask = missing(hour) ? hour : missing(hour + HOUR) ? hour + HOUR : null;
      } else if (rest != null) {
        if (!cloudRest || cloudRest.hour !== rest) cloudRest = { hour: rest, since: now };
        const held = now - cloudRest.since;
        if (held >= CLOUD_REST) ask = rest; else if (cloudInflight == null) later(CLOUD_REST - held + 20);
      }
      if (!playing) for (const h of [hour, side]) if (h != null && !clouds.has(h) && cloudFailed.has(h)) {
        const left = CLOUD_RETRY - (now - cloudFailed.get(h));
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

    /** Asks for what the minute needs and is missing (Helios's pumpSky + pumpMosaic). `next`: while playing, once the next hour is
     *  near, { h: its start, day, cams: its cameras }, and near the present those of the minute that comes next (`m`: of its hour); `soon`: this hour's
     *  cameras whose sky gets dark later in it; `passed`: `candidates`;
     *  `perSecond`: the playback speed; `probe`: `newestPosted`. */
    function pump(t, playing, cams, hour, dayMs, next, soon, line, light, passed, perSecond, probe) {
      const now = Date.now(), hourStart = dayMs + hour * HOUR;
      // only the light: the cloud verdicts are searched for first. AuroraX takes seconds to answer, and until it does a cloudy sky
      // is drawn like a clear one (each step of the search takes the next turn at the gate: the montages wait in its second lane)
      if (light && !playing && cams.length) pumpClouds(t, playing);
      let fetchMontages = true;
      if (playing) restHour = null;
      else {
        if (!restHour || restHour.key !== hourStart) restHour = { key: hourStart, since: opening ? 0 : now };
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
      // At rest the minute's full frames come first. A frame's prefix weighs as much as an hour's montage of 64-px tiles
      // (~130 KB against 80–160 KB), so asking for the montages first doubled the wait for a sharp picture. Measured
      // 2026-12-21 in white light on 2024-03-24, 14 cameras, an hour's step on a settled page: the first sharp frame after
      // 1.2 s (7.1 s before), all 14 after 5.8 s (11.1 s). A camera's montage waits for its own frame only, and for that no
      // longer than FRAME_LEAD: one frame that hung held back every montage of the hour. In "All" the color cameras' montages,
      // which are their first pictures, take every other turn at the gate with the frames.
      const minuteStart = Math.floor(t / MIN) * MIN, frameKey = (c) => `${camKey(c)}|${minuteStart}`, lookupHeld = (k) => { const m = lookupMiss.get(k); return m && now < m; };
      const noList = (net) => { const a = hourAsk.get(`${net}|${hourStart}`); return !!(a && a.failed); };
      const noFrame = (c) => { const m = rawMiss.get(frameKey(c)); return (!!m && now < m) || noList(c.net) || lookupHeld(`${camKey(c)}|${dayMs}`); };
      const framesLate = !!rawRest && rawRest.key === minuteStart && now - rawRest.since >= RAW_REST + FRAME_LEAD;
      const ready = (c) => light || playing || !hasFrames(c.net) || rawFrames.has(frameKey(c)) || noFrame(c) || framesLate;
      if (!playing && !framesLate && rawRest && cams.some(c => !ready(c))) later(RAW_REST + FRAME_LEAD - (now - rawRest.since) + 20);
      if (fetchMontages) {
        // (`m`: the minute wanted of it)
        const wanted = probe.map(({ c, h, to, told }) => ({ c, h, to, told, day: Math.floor(h / DAY) * DAY, key: `${camKey(c)}|${h}`, first: true })), m = (minuteStart - hourStart) / MIN;
        for (const c of cams) if (ready(c)) wanted.push({ c, h: hourStart, day: dayMs, key: `${camKey(c)}|${hourStart}`, m });
        for (const c of passed) wanted.push({ c, h: hourStart, day: dayMs, key: `${camKey(c)}|${hourStart}`, early: !c.coming, m });
        // only the light: a camera with too few minutes in the hour for a dark level (its first or last) takes that of the hour beside it
        // (a color camera in the whole pictures too: without a verdict its light alone says what goes past the cap)
        for (const c of cams) {
          if (!light && !colorNet(c.net)) continue;
          const m = montages.get(`${camKey(c)}|${hourStart}`);
          if (!m || darkOf(m, c.net, lookupOn(c, hourStart)) !== null) continue;
          const on = SM().imagedMinutes(m), h = hourStart + (on.length && on[on.length >> 1] < 30 ? -HOUR : HOUR), day = Math.floor(h / DAY) * DAY;
          if (day !== dayMs) listing(c.net, h);
          wanted.push({ c, h, day, key: `${camKey(c)}|${h}`, early: true });
        }
        for (const c of soon) wanted.push({ c, h: hourStart, day: dayMs, key: `${camKey(c)}|${hourStart}`, early: true });
        if (next) for (const c of next.cams) wanted.push({ c, h: next.h, day: next.day, key: `${camKey(c)}|${next.h}`, early: true, m: next.m });
        // `ready` holds back new requests only: a step of a minute used to abort every THEMIS and REGO montage of the hour
        // still coming in (36 of 42 in the review's six steps), and play then found no tiles
        // (nor is one asked ahead dropped because the plan for its hour changed a little)
        cancelMontages(new Set(wanted.map(w => w.key).concat(cams.map(c => `${camKey(c)}|${hourStart}`), next ? [...montageAsk.keys()].filter(k => k.endsWith(`|${next.h}`)) : [])));
        for (const w of wanted) {
          const asked = montageAsk.get(w.key);
          if (asked && asked.later && (w.first || (asked.early && !w.early))) { if (D.hurry) D.hurry(asked.later); asked.later = null; }   // its time has come
          if (asked || lookupNone.has(`${camKey(w.c)}|${w.day}`)) continue;                              // (no skymap: it could not be drawn)
          const have = montages.get(w.key);
          if (have) {
            // Only what can change the picture: a file that tells how far the hour has got, or without a picture of the minute wanted. (Until 2026-12-22
            // every file of the running hour was asked for again every 5 minutes: 12 requests an hour for each camera.)
            const due = w.told ? 0 : w.first ? Math.min(againAt(have, w.h, w.c.net), w.to == null ? Infinity : lackedAt(have, w.h, w.c.net, w.h + w.to * MIN)) : w.m != null && !minutesOf(have).includes(w.m) ? lackedAt(have, w.h, w.c.net, w.h + w.m * MIN) : Infinity;
            const l = due < Infinity && lists.get(`${w.c.net}|${w.day}`), url = l && l.bySite && l.bySite[w.c.site] && l.bySite[w.c.site][(w.h - w.day) / HOUR];
            if (!url || !D.montageAgain) continue;
            // (once one is due, the others that are within half a minute: the picture goes on to the new minutes once, not camera by camera)
            if (now < due && !(due - now < 30e3 && now - againAsked < 2e3)) { if (!playing) later(due - now + 50); continue; }
            if (now - againAsked >= 2e3) { againAsked = now; later(60); }
            const ac = new AbortController();
            have.asked = now; have.again = 0; montageAsk.set(w.key, ac);
            D.montageAgain(url, ac.signal, 3, have.tag).then((px) => {
              if (montageAsk.get(w.key) === ac) montageAsk.delete(w.key);
              // one that did not come is asked for again after a minute, as at its first time, and one dropped on the way when it is wanted again
              // (both waited 5 minutes until 2026-12-22)
              if (!px || ac.signal.aborted) { have.again = Date.now() + (ac.signal.aborted ? LIVE_PATIENCE : MONTAGE_RETRY); if (!ac.signal.aborted) later(MONTAGE_RETRY + 50); return; }
              if (have.tag && px.tag === have.tag) {
                have.at = px.at ?? Date.now(); later(LIVE_AGAIN);
                if (live && live.held) request();           // (another minute waits for this answer: it was looked at with the clock's next step, up to 15 s later)
                return;
              }
              const m = SM().montagePixels(px.rgba, px.w, px.h, w.c.net);
              if (m) { m.tag = px.tag; m.at = px.at ?? Date.now(); storeMontage(w.key, m); workOut(m, w.c, lookups.get(`${camKey(w.c)}|${w.day}`), w.h); }
              bump();
            }).catch(() => { if (montageAsk.get(w.key) === ac) montageAsk.delete(w.key); have.again = Date.now() + MONTAGE_RETRY; });
            continue;
          }
          const miss = montageMiss.get(w.key);
          if (miss && now < miss) { if (!playing) later(miss - now + 50); continue; }
          const l = lists.get(`${w.c.net}|${w.day}`), url = l && l.bySite && l.bySite[w.c.site] && l.bySite[w.c.site][(w.h - w.day) / HOUR];
          if (!url) continue;
          const ac = new AbortController(), early = !!w.early;
          const lane = w.first ? 1 : early ? 3 : !playing && (light || (line === "all" && colorNet(w.c.net))) ? 2 : 1;
          ac.early = early; ac.later = lane > 1 ? url : null;
          montageAsk.set(w.key, ac);
          D.montage(url, ac.signal, lane).then((px) => {
            if (montageAsk.get(w.key) === ac) montageAsk.delete(w.key);
            if (ac.signal.aborted) return;
            if (!px) {
              // dropped for an earlier caller that no longer wanted it (the request is shared): asked again at once
              const why = D.montageMiss(url);
              if (why !== "cancelled") { montageMiss.set(w.key, Date.now() + (why === "notFound" ? MONTAGE_NOT_FOUND : MONTAGE_RETRY)); if (colorNet(w.c.net)) colorFailed.add(w.key); if (colorFailed.size > 200) colorFailed.delete(colorFailed.values().next().value); }
              bump(); return;
            }
            const m = SM().montagePixels(px.rgba, px.w, px.h, w.c.net);
            if (m) { m.tag = px.tag; m.at = px.at ?? Date.now(); storeMontage(w.key, m); workOut(m, w.c, lookups.get(`${camKey(w.c)}|${w.day}`), w.h); }
            bump();
          }).catch(() => {                                   // never left asked: asked again after a minute
            if (montageAsk.get(w.key) === ac) montageAsk.delete(w.key);
            if (!ac.signal.aborted) { montageMiss.set(w.key, Date.now() + MONTAGE_RETRY); bump(); }
          });
        }
      }
      // lookups: THEMIS first (a cold start has its primary cameras up before the others take a share); the next day's
      // with its hour-0 montages
      const themisPending = cams.some(c => c.net === "themis" && !lookups.has(`${camKey(c)}|${dayMs}`) && !lookupHeld(`${camKey(c)}|${dayMs}`));
      const lookupWant = cams.concat(soon, passed).map(c => ({ c, day: dayMs }));
      if (next) for (const c of next.cams) lookupWant.push({ c, day: next.day });
      // beside 00 UT the next or the last hour is another day's, with that day's skymap
      if (hour === 0 || hour === 23) for (const c of cams) for (const h of [hourStart - HOUR, hourStart + HOUR]) if (Math.floor(h / DAY) * DAY !== dayMs && montages.has(`${camKey(c)}|${h}`)) lookupWant.push({ c, day: Math.floor(h / DAY) * DAY });
      for (const { c, day } of lookupWant) {
        const k = `${camKey(c)}|${day}`;
        if (lookups.has(k) || lookupAsk.has(k)) continue;
        if (lookupHeld(k)) { if (!lookupNone.has(k)) later(lookupMiss.get(k) - now + 50); continue; }      // (a skymap that could not be read)
        if (c.net !== "themis" && themisPending) continue;
        lookupAsk.add(k);
        D.lookupFor(c.net, c.site, day + 12 * HOUR).then((l) => {
          lookupAsk.delete(k);
          if (l) {
            lookups.set(k, l); lookupMiss.delete(k); lookupNone.delete(k);
            // the dark levels of its montages already in hand, here and not all cameras' at once in the next mosaic (190 ms)
            for (const [mk, m] of montages) if (mk.startsWith(`${camKey(c)}|`) && Math.floor(+mk.split("|")[1] / DAY) * DAY === day) workOut(m, c, l, +mk.split("|")[1]);
          } else { lookupMiss.set(k, Date.now() + LOOKUP_NOT_FOUND); lookupNone.add(k); }
          bump();
        }, () => { lookupAsk.delete(k); lookupMiss.set(k, Date.now() + LOOKUP_RETRY); bump(); });
      }
      // full frames: at rest only, once the minute has been held 0.45 s
      if (playing) {
        if (cams.length) pumpClouds(t, playing);
        rawRest = null; cancelRaw(new Set());
        // the scales' frames take the turns at the gate that an hour's montages and cloud verdicts leave: all at 60×, none at 600×
        const turns = perSecond > 0 ? 0.9 * GATE_PER_SECOND * 3600 / perSecond : 0, over = (n) => Math.floor(turns - n - CLOUD_TURNS);
        pumpScales([{ h: hourStart, cams, room: over(cams.length) }].concat(next ? [{ h: next.h, cams: next.cams, room: over(next.cams.length) }] : []));
        return;
      }
      const stamp = minuteStart;
      if (!rawRest || rawRest.key !== stamp) rawRest = { key: stamp, since: now };
      const held = now - rawRest.since;
      const wantRaw = cams.filter(c => (c.net === "themis" || c.net === "rego") && lookups.get(`${camKey(c)}|${dayMs}`));
      const keys = new Set(wantRaw.map(c => `${camKey(c)}|${stamp}`));
      cancelRaw(keys);
      if (held < RAW_REST) { if (cams.length) later(RAW_REST - held + 20); return; }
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
        D.frame(c.net, c.site, minuteStart, { signal: ac.signal, lane: light ? 3 : 1 }).then(async (f) => {
          if (rawAsk.get(key) === ac) rawAsk.delete(key);
          const why = f ? null : D.frameMiss(c.net, c.site, minuteStart);
          // REGO: the camera's calibration, once per serial and day (kept even if the minute moved on)
          if (f && c.net === "rego" && f.serial != null) await askCal(f.serial, dayMs, minuteStart);
          if (f) { f.cameAt = Date.now(); rawFrames.set(key, f); while (rawFrames.size > MAX_FULL) rawFrames.delete(rawFrames.keys().next().value); }
          else if (!ac.signal.aborted && why !== "cancelled") rawMiss.set(key, Date.now() + (why === "notFound" ? RAW_NOT_FOUND : RAW_RETRY));
          if (f || !ac.signal.aborted) later(80);           // frames that land within a moment of each other make one mosaic
        });
      }
      // a camera whose own minute has no frame: another of the hour's, to put its tile in counts by
      pumpScales([{ h: hourStart, cams: wantRaw.filter(c => { const m = rawMiss.get(`${camKey(c)}|${stamp}`); return c.net === "themis" && m && now < m; }), room: MAX_REST }]);
      if (!light && cams.length) pumpClouds(t, playing);    // after the frames: its three requests share their gate
    }
    /** One full frame for each THEMIS camera-hour without a measured scale: of its brightest minute, so that it covers the most of the hour's
     *  grays, or of the next two where that has none. `hours`: [{ h, cams, room: how many may be asked for in all }], the one on show first. */
    const scaleAsk = new Map(), scaleTried = new Map();
    function pumpScales(hours) {
      const S = SM(), now = Date.now(), want = [], keep = new Set();
      for (const { h, cams, room } of hours) {
        const some = [];
        let had = 0;
        for (const c of cams) {
          const key = `${camKey(c)}|${h}`, m = c.net === "themis" && montages.get(key), l = m && lookupOn(c, h), scale = montageScales.get(key);
          if (scaleTried.has(key)) had++;
          if (m && l && !(scale && scale.age === 0)) { some.push({ c, h, key, m, l, age: scale ? scale.age : 1000 }); keep.add(key); }
        }
        some.sort((a, b) => b.age - a.age);
        for (const w of some) if (scaleTried.has(w.key) || had++ < room) want.push(w);
      }
      for (const [k, a] of scaleAsk) if (!keep.has(k)) { a.abort(); scaleAsk.delete(k); }
      for (const w of want) {
        const tried = scaleTried.get(w.key) || { n: 0, until: 0 };
        if (!scaleTried.has(w.key)) { scaleTried.set(w.key, tried); while (scaleTried.size > 600) scaleTried.delete(scaleTried.keys().next().value); }
        if (scaleAsk.has(w.key) || tried.n > 2) continue;
        if (now < tried.until) { later(tried.until - now + 50); continue; }
        if (!w.m.bright) w.m.bright = S.brightestMinutes(w.m, S.cameraSpec("themis"), w.l);
        const minute = w.m.bright[tried.n];
        if (minute == null) { tried.n = 3; continue; }
        const ac = new AbortController(), ms = w.h + minute * MIN;
        scaleAsk.set(w.key, ac);
        D.frame(w.c.net, w.c.site, ms, { signal: ac.signal, lane: 3 }).then((f) => {
          if (scaleAsk.get(w.key) === ac) scaleAsk.delete(w.key);
          if (!f && (ac.signal.aborted || D.frameMiss(w.c.net, w.c.site, ms) === "cancelled")) return;
          const r = f && S.rawImage(f, w.l, null), tile = r && S.montageImage(w.m, minute, S.cameraSpec("themis"), w.l, false), scale = tile ? S.MontageScale.measured(tile, r.image, w.l, minute) : null;
          if (scale) keepScale(w.key, scale);
          else if (f || D.frameMiss(w.c.net, w.c.site, ms) === "notFound") tried.n++;
          else tried.until = Date.now() + RAW_RETRY;
          bump();
        }, () => { if (scaleAsk.get(w.key) === ac) scaleAsk.delete(w.key); tried.until = Date.now() + RAW_RETRY; });
      }
    }

    /** The mosaic at the minute (Helios's requestSkyMosaic): each camera's frame at rest when in hand, else its tile. */
    function build(t, line, cams, playing, light = false) {
      const S = SM(), C = S.CONDITION, stamp = Math.floor(t / MIN) * MIN, hourMs = Math.floor(t / HOUR) * HOUR, minute = (stamp - hourMs) / MIN, mode = light ? "light" : "whole", last = keeps[mode];
      t = stamp;                                           // the Sun and the Moon of the minute, whatever its second
      // What the last picture of this line leaves to this one: while playing, from up to ten minutes before; at rest, from the
      // same minute while its cameras come in. A minute looks the same whatever was looked at before it (2024-05-11 06:00 UT, by a
      // seek from 05:12 and loaded there, differed in 7,000 pixels).
      const kept = last.line === line && stamp >= last.at && stamp - last.at <= (playing ? 10 * MIN : 0) ? last : keeper();
      if (rawImagesStamp !== stamp) { rawImages = new Map(); tileMemo = new Map(); rawImagesStamp = stamp; }
      const memo = (key, make) => { if (!tileMemo.has(key)) tileMemo.set(key, make()); return tileMemo.get(key); };
      const inputs = [];
      for (const c of cams) {
        const l = lookupOn(c, hourMs);
        if (!l) continue;
        const rawKey = `${camKey(c)}|${stamp}`, raw = playing ? null : rawFrames.get(rawKey) || null;
        const mKey = `${camKey(c)}|${hourMs}`, m = montages.get(mKey) || null;
        if (!raw && !m) continue;
        // only the light: a frame waits for its montage, which holds its dark level, unless that failed or takes over FRAME_LEAD more
        if (light && !m) {
          const failed = montageMiss.get(mKey), left = FRAME_LEAD - (Date.now() - Math.max(raw.cameAt || 0, lightSince));
          if (!(failed && Date.now() < failed) && left > 0) { later(left + 20); continue; }
        }
        // The hours beside this one, by the same camera at the same place, past 00 UT too: while playing, the dark level runs on into
        // them (at rest it is held, so that a minute looks the same whatever was looked at before), and an hour with too few minutes
        // for one takes theirs
        const beside = (d) => (lookupOn(c, hourMs + d) === l && montages.get(`${camKey(c)}|${hourMs + d}`)) || null, near = (light || colorNet(c.net)) && !!m && (playing || darkOf(m, c.net, l) === null);
        const themis = c.net === "themis" && !!m, miss = rawMiss.get(rawKey);
        const cal = raw && raw.serial != null ? regoCals.get(`${raw.serial}|${Math.floor(t / DAY) * DAY}`) || null : null;
        inputs.push({ c, lookup: l, raw, cal, montage: m, key: mKey, before: near ? beside(-HOUR) : null, after: near ? beside(HOUR) : null,
                      scale: themis && !raw ? scaleOf(c, hourMs, l) : null, pending: themis && !playing && !raw && !(miss && Date.now() < miss),
                      memo: `${rawKey}|${l.id}|${cal ? "C" : ""}` });
      }
      const block = clouds.get(hourMs) || null, moonNow = moonAt(t);
      const skies = inputs.map(i => skyCondition(i.c, t, block, moonNow));
      // Only the light: how cloudy each sky counts as, by degrees, and the condition a camera is drawn with by it. (The legend and
      // the stations' notes give the minute's own verdict.)
      const cloud = inputs.map(i => cloudShare(i.c, stamp, block));
      // `unsure`: how far a THEMIS camera's light may be cloud's, 0 to 1. A gray picture does not show it, so without a verdict its light counts as
      // aurora only as far as its half hour of tiles gives a reason (S.hourSigns); with too few tiles, not at all. (Until 2026-12-24 under a bright
      // Moon only: cloud was white patches as the Moon rose, FSMI on 2026-11-28 at 03:28 UT, and on nights without one.) `sum`: what they say
      const tileOf = (k) => { const i = inputs[k]; return memo(`${camKey(i.c)}|tile`, () => S.montageImage(i.montage, minute, S.cameraSpec(i.c.net), i.lookup, colorNet(i.c.net))); };
      const unsure = inputs.map((i, k) => {
        if (!light || i.c.net !== "themis" || cloud[k].known) return null;
        const { shine } = skyOver(i.lookup, t), own = signsOf(i.montage, i.c, i.lookup, hourMs), side = (m, h, min) => (m ? S.signsAt(signsOf(m, i.c, i.lookup, h), min, shine) : null);
        const sum = (own && S.signsAt(own, minute, shine)) ?? side(i.before, hourMs - HOUR, 59) ?? side(i.after, hourMs + HOUR, 0);
        // the minute itself: a sky that is bright, even and without stars is cloud, whatever the half hour before did
        const over = sum == null || !own ? 0 : memo(`${camKey(i.c)}|overcast|${i.montage.n || ""}`, () => S.overcastAt(own, tileOf(k), minute, i.lookup, ["themis", i.c.site], skyOver(i.lookup, t).moon));
        return { sum, over, by: sum == null ? 1 : Math.max(over, 1 - S.rise(...S.SIGNS_KEEP, sum)) };
      });
      // Without a verdict, all of a white-light camera's light stays under S.UNJUDGED_TOP, whatever its signs, all of a REGO camera's, and what of a
      // color camera's has not aurora's color (`free` in `lightOf`). The shader holds it. (Until 2026-12-25 REGO had no cap: the Moon's star in RESU's
      // lens was drawn at full brightness and not named, 2026-12-24 07:30 UT)
      const capOf = (k) => (cloud[k].known ? 0 : inputs[k].c.net === "rego" ? S.UNJUDGED_RED : S.UNJUDGED_TOP);
      // Whose light alone is worked out: every camera's with only the light drawn, and in the whole pictures every color camera's where one has no verdict.
      // There it says where that one's picture may go past the cap (`wholeOf`); the others' tell how bright light must be for that
      const unjudged = inputs.some((i, k) => colorNet(i.c.net) && !!i.montage && capOf(k) > 0), alone = inputs.map(i => light || (unjudged && colorNet(i.c.net) && !!i.montage));
      const conds = skies.map((s, k) => (!light ? s.condition : cloud[k].share >= 0.5 || (unsure[k] && unsure[k].by >= 0.5) ? C.cloudy : s.moonUp ? C.moonlit : C.clear));
      // the Moon in each camera's sky, how strong its glare is, and where the lens shows it again
      const moons = inputs.map((i, k) => {
        const m = alone[k] && LS() ? LS().direction(i.lookup.siteLatDeg, i.lookup.siteLonDeg, t) : null, w = m ? S.glareOf(moonNow.lit * moonNow.eclipse, m[2]) : 0;
        return w > 0 ? { m, w, around: S.ghosts(i.c.net, i.c.site, m) } : null;
      });
      // What lights each sky besides aurora: the Sun and the Moon (`skyOver`). `open`: how sure UCalgary's classifier is that it is
      // cloudy, and town light on cloud can be anything. `slack`: how much more than the tiles' dark level the curve may take, as a
      // share of it: a third, and more in twilight and as the Moon rises or sets, when the sky's own level changes within the half
      // hour. `take`: the most it may take in all, of a color tile under the Moon, whose dark level is moonlight (a third of a full Moon's is 40 of 255,
      // and an even aurora of ten minutes went with it, until 2026-12-22); as far as it is cloud there is no such limit. `cloudy`: the share of the verdicts. `good`: how the camera stands against a neighbor that sees the same sky without twilight, a third at least: with less,
      // the sky right over it was left to a neighbor's rim (FSMI, 2024-05-11 07:10 UT).
      const lamps = inputs.map((i, k) => {
        if (!alone[k]) return null;
        const at = skyOver(i.lookup, t), edge = moons[k] ? 1 - S.rise(0.10, 0.18, Math.abs(moons[k].m[2])) : 0, share = S.duskShare(TILE_UNIT[i.c.net], at.sun), dusk = S.duskOf(at.sun);
        return Object.assign(at, { open: cloud[k].sure, cloudy: cloud[k].share, gain: 1 - (1 - S.CLOUDY_GAIN) * cloud[k].share, good: Math.max(1 / 3, 1 / (1 + share * share)), slack: Math.max(1.5 * edge, 0.35 + 1.5 * dusk),
          take: moons[k] && colorNet(i.c.net) ? (MOON_TAKE + 100 * dusk) / (1 - edge) : Infinity });
      });
      /** What a camera's light depends on besides its image and the minute: whether it is drawn alone or for the whole picture (`hazeOf` measures nothing there
       *  under a clear verdict), its cloud verdicts, and the tiles of its hour and of those beside it: which version of them (a running hour's file grows), and what
       *  THEMIS's grays beside it stand for (`scaleOf`: measured while the timeline plays). (Without the first until 2026-12-25: "only the light", switched on
       *  over the whole pictures, kept the light of a color camera as worked out for those, up to 83 of 255 off on 2025-12-20 at 05:10 UT, until the minute changed.) */
      const tilesKey = (i) => [["montage", 0], ["before", -HOUR], ["after", HOUR]].map(([k, d]) => { const m = i[k], by = m && d && i.c.net === "themis" ? scaleOf(i.c, hourMs + d, i.lookup) : null; return m ? `${k[0]}${m.n || ""}${by ? `s${by.id}` : ""}` : ""; }).join("");
      const lightKey = (k) => `${light ? "L" : "W"}${cloud[k].share}/${cloud[k].sure}${cloud[k].known ? "k" : ""}${skies[k].classified ? "c" : ""}${playing ? "p" : ""}${tilesKey(inputs[k])}`;
      /** What the Moon and twilight add in the windows of the dark level of the hour `h` (its montage: `m`), by the model: once per camera-hour. */
      const modelOf = (k, m, h) => {
        const i = inputs[k], dark = darkOf(m, i.c.net, i.lookup);
        return dark.model || (dark.model = S.modelDark(dark, TILE_UNIT[i.c.net], i.lookup, (x) => skyOver(i.lookup, h + x * MIN)));
      };
      /** How gray camera k's sky is beside a clear moonlit one (S.moonlitGray) at this minute, by its hour's own level, or null: not told. (The level
       *  carried to the minute takes on the model's color.) Measured in the hour's two windows, once. */
      const grayOf = (k, dark) => {
        const i = inputs[k], unit = TILE_UNIT[i.c.net], g = dark.gray || (dark.gray = dark.windows.map((rgba, j) => {
          const x = skyOver(i.lookup, hourMs + S.DARK_CENTERS[j] * MIN), at = x.moon && S.looks(i.lookup, dark.width, dark.height, x.moon, dark.elevation, x.west);
          return at ? S.moonlitGray({ width: dark.width, height: dark.height, elevation: dark.elevation, rgba }, S.skyMost(unit, at, x), at) : null;
        })), t = Math.min(1, Math.max(0, (minute - S.DARK_CENTERS[0]) / (S.DARK_CENTERS[1] - S.DARK_CENTERS[0])));
        return g[0] == null || g[1] == null ? g[0] ?? g[1] : g[0] + (g[1] - g[0]) * t;
      };
      /** The dark level of camera k's tiles at this minute, in the units of `tile`, the minute's own (`scale`: THEMIS gray →
       *  counts), or null. */
      const darkFor = (k, tile, scale) => {
        const i = inputs[k], n = i.c.net, unit = TILE_UNIT[n], L = lamps[k], own = i.montage && darkOf(i.montage, n, i.lookup), lit = L.shine > 0.002 || L.sun > DUSK_ENDS;
        const side = (d) => {                               // of the hour before or after, in its own grays
          const h = hourMs + d, m = d < 0 ? i.before : i.after, by = m && scale ? scaleOf(i.c, h, i.lookup) : null, x = m && (!scale || by) ? darkOf(m, n, i.lookup) : null;
          return x ? { d: S.steadied(x, by), u: by && counts(by), h, m } : null;
        };
        const level = (d) => S.skyModel(unit, S.looks(i.lookup, d.width, d.height, L.moon, d.elevation, L.west), L);
        if (!own) {
          // a camera's first or last minutes, too few for a level of their own: the nearest window of the hour beside them
          const on = i.montage ? S.imagedMinutes(i.montage) : [], d = on.length && on[on.length >> 1] < 30 ? -HOUR : HOUR, x = on.length ? side(d) || side(-d) : null;
          return x ? Object.assign(S.darkAt(x.d, x.h < hourMs ? 59 : 0, { unit: x.u, model: lit ? { unit, tile, level: level(x.d), now: modelOf(k, x.m, x.h) } : null }), { white: x.d.white }) : null;
        }
        S.steadied(own, scale);
        const join = (h) => `${camKey(i.c)}|${h}`, meet = (h, m) => { if (!joins.has(join(h))) { joins.set(join(h), m); while (joins.size > 200) joins.delete(joins.keys().next().value); } };
        const a = playing ? side(HOUR) : null;
        if (a && minute > S.DARK_CENTERS[1]) meet(hourMs, minute);
        // the hour before counts only when playback came through it (as play starts, the level is the one at rest)
        if (playing && i.before && mosaic && mosaic.summary && Math.floor(mosaic.summary.time / HOUR) * HOUR === hourMs - HOUR) meet(hourMs - HOUR, 60);
        const b = playing && joins.has(join(hourMs - HOUR)) ? side(-HOUR) : null;
        const model = lit ? { unit, tile, level: level(own), now: modelOf(k, i.montage, hourMs), before: b && modelOf(k, i.before, hourMs - HOUR), after: a && modelOf(k, i.after, hourMs + HOUR) } : null;
        return Object.assign(S.darkAt(own, minute, { before: b && b.d, after: a && a.d, from: joins.get(join(hourMs)), fromBefore: joins.get(join(hourMs - HOUR)), model, unit: scale ? { now: counts(scale), before: b && b.u, after: a && a.u } : null }), { white: own.white });
      };
      /** A REGO picture without the columns the Moon spilled into. */
      const noBloom = (k, image) => { const x = moons[k] && inputs[k].c.net === "rego" ? S.moonColumn(inputs[k].lookup, moons[k].m) : null; return x != null ? S.lessBloom(image, x) : image; };
      // More than 30 % of a color tile's sky at the rendering's white, by its green: no structure left (IOWA's moonlit overcast,
      // 2026-12-18 06:14 UT, drew as a white disc). Dim, under every other camera, and named in the legend, in gray.
      // Color tiles only (TREx RGB, SMILE): UCalgary's red montage scale clips on real aurora (LUCK and GILL in the storm
      // of 2024-05-11 06 UT, 47–92 % of the sky at white), so a REGO tile is drawn as it comes.
      // A sky UCalgary's classifier calls clear is not haze: what fills it is aurora (LUCK, 2023-04-24 04:10 UT, AL −918 nT,
      // a lower quartile of 108 of 255), and it is drawn as it comes.
      // (With only the light drawn, as far as its verdicts say so: `doubt` in `lightOf`.)
      const hazeOf = (k) => {
        const i = inputs[k];
        if (!colorNet(i.c.net) || !i.montage || (!light && skies[k].classified && skies[k].condition === C.clear)) return null;
        const image = tileOf(k);
        return image && memo(`${camKey(i.c)}|haze`, () => S.tileSky(image, i.lookup, true));
      };
      /** A camera's first or last minutes, with too few tiles for a dark level in its hour and none beside it: what is light in them cannot be told
       *  (GAKO, 2026-12-25 02:28 UT, two tiles: an almost black sky came out as white flames). */
      const tooFew = (k) => { const i = inputs[k], n = i.c.net; return !!i.montage && darkOf(i.montage, n, i.lookup) === null && ![i.before, i.after].some(m => m && darkOf(m, n, i.lookup)); };
      /** Only the light of camera k's `image`, in `unit` (a key of S.SKY; null: not measured, uncalibrated REGO): { image, levels (one
       *  per channel), glow: how surely a steady glow over the whole sky was taken out, dusk: the share of its light left out as twilight's, hazy: the share
       *  that has the Moon's own color, lamp: what most of it is, "town" light on cloud or haze, "fog": cloud, haze or snow, or "either": cloud or aurora, not told apart, else null, asked: that is so for want of a sign of aurora, and not worth naming where little is lit, maybe: that is so by a tenth to a half, white: how
       *  surely it is drawn as a saturated picture, gain: how much of it is drawn }, { few: true } without a dark level, or null when its sky cannot be measured. `scale`: a THEMIS tile's or frame's montage scale.
       *  `now`: for a full frame, the minute's tile on a linear scale (its dark level is taken by how the tiles changed). */
      const lightOf = (k, picture, unit, { scale = null, now = null } = {}) => {
        if (tooFew(k)) return { few: true };
        const i = inputs[k], n = i.c.net, L = lamps[k], moon = moons[k] && moons[k].m, glare = moons[k] ? moons[k].w : 1, around = moons[k] ? moons[k].around : [], image = noBloom(k, picture);
        // How far its light may be cloud's or haze's: not at all where UCalgary calls the sky clear, by degrees where its verdicts change, and as far as
        // the picture says where there are none
        const doubt = !colorNet(n) ? 0 : cloud[k].known ? L.cloudy : 1, haze = doubt > 0 ? hazeOf(k) : null;
        let dark = n === "themis" && !scale ? null : now || picture.width < 128 ? darkFor(k, now || image, scale) : null;
        const white = dark ? dark.white : 0;
        if (dark && now) dark = S.frameDark(image, dark, now);
        let looks = null, clear = null;                      // where the tile's pixels look, and the most a clear sky has there
        const mostOf = () => clear || (looks = S.looks(i.lookup, dark.width, dark.height, L.moon, dark.elevation, L.west), clear = S.skyMost(unit, looks, L));
        /** `open`: how far the dark level may be taken out past what a clear sky holds. `share`: how surely lamp-colored light is on cloud. `lamp`: what
         *  a first pass found, { town, glow }, each 0 to 1. `fog`: how surely it is cloud. `full`: how surely it is a saturated picture. */
        let other = 0, hue = {};                             // how far what is not green goes gray under the Moon, however little it is; and which colors count as aurora's
        const unjudged = colorNet(n) && !cloud[k].known, moonless = 1 - S.rise(...MOON_RED, L.shine), red = unjudged && moonless > 0 ? moonless * S.redHeld(i.montage, minute, S.cameraSpec(n), i.lookup) : 0;
        // Light that stands still and is no lamp's (S.stillLight), by its color, or by its shape in a gray picture without a Moon or twilight, whose own light has any
        // shape. (A THEMIS tile only where a frame has measured its grays: by an assumed scale a dark sky has bright sides.) As far as the sky is clear by its verdicts
        const night = (1 - S.rise(0.01, 0.04, L.shine)) * (1 - S.rise(-15, -14, L.sun)), sureOf = (1 - L.cloudy) * (colorNet(n) ? 1 : night);
        const stillOf = (d, open, kind) => {
          const share = sureOf * (kind === "either" ? 1 : 1 - open);
          if (!unit || !dark || !d || !(share > 0) || !(colorNet(n) || ((n === "rego" || scale && scale.age < 100) && night > 0))) return null;
          const most = mostOf(), added = L.shine > 0.002 || L.sun > DUSK_ENDS;
          const still = S.stillLight(dark, d, colorNet(n) ? S.colorHeld(dark, unit, most, looks, { added: added ? S.skyModel(unit, looks, L) : null, deep: () => (unjudged ? red : moonless > 0 ? moonless * S.redHeld(i.montage, minute, S.cameraSpec(n), i.lookup) : 0), black: cloud[k].known && S.blackSky(n, i.c.site) ? night * moonless : 0, tile: image }) : S.arcHeld(dark, most, n === "themis" ? i.lookup : null), share, colorNet(n) && moon ? S.rise(0.05, 0.2, L.shine) : 0);
          // (without a verdict it may be cloud that aurora lights from above; a camera's first minutes are told by the hour before)
          const by = still && unjudged ? S.wideShare(still, () => { const early = i.before && S.imagedMinutes(i.montage).length < 8; return S.starsAbout(early ? i.before : i.montage, early ? 59 : minute, S.cameraSpec(n), i.lookup, hourMs - (early ? HOUR : 0)); }) : 1;
          if (by < 1) for (let j = 0; j < still.light.length; j++) still.light[j] *= by;
          return still;
        };
        const left = (open, share, lamp, fog = 0, full = 0, kind = null) => {
          const limit = unit && open < 1, most = limit && dark ? mostOf() : null;
          const d = most ? S.capDark(dark, most, { white, haze: n !== "rego", unit, at: looks, open }) : dark, over = d ? S.lessDark(image, d) : image, less = d && colorNet(n) ? S.withRoom(over, dark, cloud[k].known && !(cloud[k].share > 0) ? image : null) : over;
          const nodes = limit ? S.skyMost(unit, S.nodeLooks(moon), L).map(x => x / (1 - open)) : null;
          const levels = (unit ? S.SKY[unit].dark : [0]).map((_, ch) => S.skyLevels(less, i.lookup, moon, ch, nodes, { dark: d, slack: L.slack, take: open < 1 ? L.take / (1 - open) : Infinity, glare, around }));
          if (levels.some(l => !l)) return null;
          const floors = levels.map(l => l.floor), hued = colorNet(n) ? S.trueHue(less, i.lookup, moon, floors) : less;
          // A SMILE camera has no verdict of its own, and most of its sites none at all. Light the color of lamps over most of what is lit is
          // town light on cloud or haze (SACH, RESU, TOOL; 2026-02-17). A pale yellow glow over the whole sky is town light too, in clear air
          // as well (IOWA, on every night of autumn 2026 looked at: it was the brightest disc on the globe, and every other color camera was
          // drawn to its scale). Its level is taken out whole, and what is left is light, unless that is lamp-colored or pale as well. All of it by
          // degrees, less where the light is cloud's.
          // Not in a sky with the red line in it (`S.redLine`): red aurora over green has the color of lamps too
          const town = unjudged && fog < 1 && (!lamp || lamp.glow > lamp.town) ? S.lampShare(hued, i.lookup, moon, floors) : null;
          if (town && !lamp) {
            const by = { town: (1 - red) * (1 - fog) * town.town, glow: (1 - red) * (1 - fog) * town.fills }, most = Math.max(by.town, by.glow);
            if (most > 0.02) return left(Math.max(open, most), Math.max(share, most), by, fog, full, kind);
          }
          const byTown = !lamp ? 0 : town ? Math.max(lamp.town, lamp.glow * S.rise(...S.LAMPS_MOST, Math.max(town.share, town.pale))) : lamp.town;
          const dusk = unit ? S.lessDusk(hued, i.lookup, moon, floors, unit, L) : { image: hued, out: 0 };
          // under the Moon, what has the Moon's own color (by how bright the moonlight is: a half Moon lights cloud too little to be taken for a storm's
          // gray or violet), and the blue that aurora has lost to moonlight
          const rest = (1 - fog) * (1 - byTown), hazy = haze && moon ? doubt * rest * S.rise(0.08, 0.25, L.shine) : 0, blue = colorNet(n) && moon ? rest * (1 - L.cloudy) * S.rise(0.05, 0.2, L.shine) : 0;
          const calm = hazy > 0 || blue > 0 ? S.lessMoonlit(dusk.image, i.lookup, moon, floors, hazy, { dim: 1 - L.cloudy, blue }) : { image: dusk.image, part: 0 };
          // Without a verdict a color camera's light counts as aurora as far as it has aurora's color (S.auroraHue): cloud is gray or brown, blue under
          // the Moon, and what is left of it over the dark level gold, orange or red, in patches. (Until 2026-12-24 under a bright Moon only: GILL's
          // overcast drew as a salmon disc on 2023-03-24 at 04:35 UT.) A picture without any color does not tell
          if (haze && doubt > 0 && !kind && fog < 1) {
            const x = hue = S.auroraHue(calm.image, i.lookup, moon, floors, { picture, dark: moonless, red });
            other = doubt * (1 - S.rise(...S.HUE_KEEP, x.hued));
            const by = other * S.rise(...S.HUE_LIT, x.lit);
            if (by > fog + 0.02) return left(open + (1 - open) * by, share, lamp, by, full, sure < 0.5 && (x.gray || x.hued > S.HUE_KEEP[0] / 2) ? "either" : "fog");
          }
          const every = Math.max(full, fog);
          const lit = colorNet(n) && (every > 0 || share > 0 || other > 0) ? S.grayed(calm.image, i.lookup, moon, floors, { every, share, pale: !!town, other, picture }) : calm.image;
          if (lit !== less) levels.forEach((l, ch) => { l.high = S.skyHigh(lit, i.lookup, moon, ch, l.floor, glare, around) ?? 0; });
          const still = stillOf(d, open, kind); if (still && lit !== calm.image) still.under = less;      // (`grayed` lifts what lies under the curve to it)
          return { still, image: unjudged && every < 1 ? Object.assign(S.makeImage(lit.width, lit.height, lit.rgba), { free: S.auroraSpots(lit, i.lookup, moon, floors, { picture, hue }) }) : lit, levels, glow: Math.max(lamp ? lamp.glow : 0, ((d && d.glow) || 0) * (1 - (still ? still.part : 0))), dusk: dusk.out, hazy: calm.part, white: full,
                   lamp: byTown >= 0.5 ? "town" : cloud[k].known || full >= 0.5 ? null : fog >= 0.5 ? kind || "fog" : null, asked: !!kind && byTown < 0.5 && sure < 0.5, maybe: !!kind && fog >= 0.1 && fog < 0.5 && byTown < 0.5 && full < 0.5, told: cloud[k].known ? null : kind,
                   gain: 1 - (1 - S.CLOUDY_GAIN) * Math.max(L.cloudy, every, byTown) };
        };
        // Under the Moon: a sky brighter than a clear one can be in every channel, or at white, is cloud or haze (`moonlitCloud`),
        // and one much grayer than a clear moonlit sky is cloud, haze or snow on the dome (`moonlitGray`: what PINA's had over the model was drawn
        // like a fire, 2026-12-22 05:59 UT). As far as that is sure, its level is taken out whole (the model's moonlight of a clear sky left gray fog
        // over nine cameras, 05:28 UT), and what is left is drawn dim, in gray. Aurora that fills the sky is as bright, and is known by its green and by
        // how much it moved (`moonlitAurora`); a sky that moved much is not told by its gray either
        const saturated = !!(haze && haze.isSaturated), bare = haze && moons[k] && moons[k].w > 0.5;
        let fog = bare && saturated ? 1 : 0, aurora = 0;
        if (bare && dark && L.shine > 0.1 && L.sun <= DUSK_ENDS) {
          const own = i.montage && darkOf(i.montage, n, i.lookup), most = mostOf(), gray = own ? grayOf(k, own) : S.moonlitGray(dark, most, looks), moved = own ? S.movedMean(dark) : 0;
          aurora = S.moonlitAurora(picture, dark.elevation, most, looks, moved, dark);
          fog = Math.max((1 - aurora) * S.moonlitCloud(picture, dark.elevation, most, looks, haze.saturated), gray == null ? 0 : (1 - Math.max(aurora, S.rise(...MOVED_MUCH, moved))) * S.rise(...S.MOONLIT_GRAY, gray));
        }
        const sure = fog * doubt;                            // (by its brightness or its gray)
        fog = unsure[k] ? unsure[k].by : sure;
        return left(L.open + (1 - L.open) * fog, L.cloudy, null, fog, saturated ? doubt * (1 - S.rise(0.3, 0.7, aurora)) : 0, !unsure[k] ? null : unsure[k].sum != null && unsure[k].sum > SIGNS_CLOUD && unsure[k].over < 0.5 ? "either" : "fog");
      };
      /** A THEMIS tile in counts, and with only the light what is left of it, or null without a scale. */
      const themisTile = (k) => {
        const i = inputs[k], known = i.scale || scaleOf(i.c, hourMs, i.lookup), spec = S.cameraSpec("themis");
        return known && memo(`${camKey(i.c)}|${known.id}|${light ? lightKey(k) : "W"}`, () => {
          const img = S.montageImage(i.montage, minute, spec, i.lookup, false), c = img && S.montageCounts(img, known, i.lookup), L = c && light ? lightOf(k, c.image, "counts", { scale: known }) : null;
          return !L ? c : L.few || S.tileTop(img, i.lookup) < S.TILE_BOTTOM ? { few: true } : Object.assign(c, { image: L.image, still: L.still, glow: L.glow, dusk: L.dusk, lamp: L.lamp, asked: L.asked, maybe: L.maybe, told: L.told, gain: L.gain }, L.levels[0]);
        });
      };
      /** Only the light of a color or REGO tile (`lightOf`), or null. */
      const litTile = (k) => { const image = tileOf(k); return image && memo(`${camKey(inputs[k].c)}|light|${lightKey(k)}`, () => lightOf(k, image, TILE_UNIT[inputs[k].c.net])); };
      // (a scale has a new id once it is measured, on a frame that came in after the mosaic was built)
      const key = `${light ? "L" : ""}${playing ? "P" : ""}${line}|${stamp}|${!!block}|` + inputs.map((i, k) =>
        `${camKey(i.c)}@${i.lookup.id}${i.raw ? "R" : "M"}${i.montage ? `m${i.montage.n || ""}` : ""}${alone[k] ? lightKey(k) : ""}`
        + `${alone[k] || !cloud[k].known ? "" : "k"}${i.pending ? "p" : ""}${i.cal ? "C" : ""}${conds[k]}${skies[k].condition}${i.scale ? `s${i.scale.id}` : ""}`).join(",");
      if (key === mosaicKey) { work.open = false; return; }
      const summary = { time: stamp, raw: 0, montage: 0, drawn: {}, themisTiles: 0, themisLow: null, themisHigh: null,
                        regoScale: null, regoRayleighs: false, regoOffScale: 0, regoEarly: [], cloudy: [], moonlit: [], moonUp: [], saturated: [], brightSky: [], glow: [], dusk: [], town: [], fog: [], either: [], maybe: [], hued: [], hazy: [], few: [], red: [], unjudged: 0, pressed: [], notes: {}, own: [], classified: 0, moonLit: moonNow.lit, eclipse: moonNow.eclipse, light };
      if (!inputs.length) { mosaicKey = key; mosaic = { cams: [], summary, line }; work.open = false; return; }
      const raws = new Map();
      inputs.forEach((i, k) => {
        if (!i.raw) return;
        const n = i.c.net, spec = S.cameraSpec(n), held = montageScales.get(i.key);
        let r = rawImages.get(i.memo);
        if (!r) { r = S.rawImage(i.raw, i.lookup, i.cal); if (r) rawImages.set(i.memo, r); }
        if (!r) return;
        // What the grays of the minute's THEMIS tile stand for, by its own frame: for the frame's dark level, and kept for the hour's
        // tiles until SCALE_READINGS minutes have measured them
        const tells = !held || held.age > 0 || (held.readings.length < S.SCALE_READINGS && !held.readings.some(x => x.minute === minute));
        if (n === "themis" && i.montage && r.scaledBy !== i.montage && (light || tells)) {
          const tile = S.montageImage(i.montage, minute, spec, i.lookup, false);
          r.scaledBy = i.montage; r.scale = tile ? S.MontageScale.measured(tile, r.image, i.lookup, minute) : null;
          if (tells) keepScale(i.key, r.scale);
        }
        // Only the light. Made again when the camera's cloud verdict comes in (it decides how much of a bright sky may be taken
        // out), or its hour's montage: the tiles' own dark level, taken into the frame by how this minute's tile stands to it.
        // THEMIS tiles are put in counts for that; REGO's are linear.
        if (light) {
          const dark = i.montage && (r.scale || n !== "themis"), key = `${lightKey(k)}${dark ? "D" : ""}`;
          if (r.lightKey !== key) {
            const tile = dark ? S.montageImage(i.montage, minute, spec, i.lookup, false) : null, now = !tile ? null : n === "themis" ? (S.montageCounts(tile, r.scale, i.lookup) || {}).image || null : noBloom(k, tile);
            const L = lightOf(k, r.image, n === "themis" ? "counts" : r.rayleighs ? "rayleighs" : null, { scale: now ? r.scale : null, now });
            r.lit = !L ? {} : L.few ? { few: true } : Object.assign({ few: false, image: S.lessGrain(L.image), still: L.still, glow: L.glow, dusk: L.dusk, lamp: L.lamp, asked: L.asked, maybe: L.maybe, told: L.told, gain: L.gain }, L.levels[0]); r.lightKey = key;
          }
          r = Object.assign({}, r, r.lit);
        }
        if (!(light && r.few)) raws.set(k, r);
      });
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
                    scales: Object.assign({}, kept.scales) };
      const themis = new Map([...raws].filter(([k]) => inputs[k].c.net === "themis"));
      for (const [k, r] of themis) out.camScales[camKey(inputs[k].c)] = S.cameraScale(r.high, kept.camScales[camKey(inputs[k].c)]);
      // steady: no camera's sky got worse since the last picture (clear, moonlit, cloudy)
      const ranks = new Map(inputs.map((i, k) => [camKey(i.c), conds[k]])), steady = ![...ranks].some(([c, x]) => kept.ranks.has(c) && x > kept.ranks.get(c));
      const arriving = inputs.some(i => i.pending);
      // the last stretch is kept while the new one is near it, so that playback does not flicker; at rest just until the cameras are in
      const mayKeep = playing || arriving;
      if (themis.size) {
        const set = clearest(themis), keep = mayKeep && (keptSkies || (arriving && steady));
        out.tops.themis = S.stretchTop(set.map(r => r.high), keep ? kept.tops.themis : undefined, S.cameraScaleFloor);
        out.softs.themis = S.softening(set.map(r => r.median), keep ? kept.softs.themis : undefined, S.themisSofteningFloor);
      }
      // THEMIS montage tiles in the frames' units (SkyMosaic.MontageScale)
      const tiles = new Map(), few = new Set();                // (few: `tooFew`, or too dark a tile)
      // the last picture stays up while the tiles' light is worked out: while playing, and at rest until the frames come in (a drag)
      if (work.stamp !== stamp) work = { stamp, at: clock(), open: false };
      if (alone.some(x => x) && (playing || !raws.size) && mosaic && mosaic.cams.length && mosaic.line === line && mosaic.summary.light === light && clock() - work.at < SLICE_LATE) {
        const until = clock() + SLICE;
        for (const [k, i] of inputs.entries()) {
          if (!alone[k] || !i.montage || raws.has(k)) continue;
          if (clock() >= until) { work.open = true; request(); return; }       // the rest in the next frame: what is done is kept for the minute
          if (i.c.net === "themis") themisTile(k); else litTile(k);
        }
      }
      mosaicKey = key; work.open = false;
      inputs.forEach((i, k) => { const x = i.c.net === "themis" && i.montage && !raws.has(k) ? themisTile(k) : null; if (x && x.few) few.add(k); else if (x) tiles.set(k, x); });
      if (!themis.size && tiles.size) {
        const ks = [...tiles.keys()].sort((a, b) => a - b), mask = S.stretchMask(ks.map(k => conds[k]));
        const chosen = ks.filter((k, j) => mask[j]);
        chosen.forEach(k => setters.add(k));
        const set = chosen.map(k => tiles.get(k));
        out.tops.themis = S.stretchTop(set.map(x => x.high), undefined, S.cameraScaleFloor);
        out.softs.themis = S.softening(set.map(x => x.median), mayKeep && steady ? kept.softs.themis : undefined, S.themisSofteningFloor);
      }
      // While tiles stand in for frames, the top on show is not lowered at once: gradually while playing, and at rest not while the sky's level
      // holds, until it is TOP_HOLD times too high. (Until 2026-12-22 there was no end to it: the minutes after a bright one were drawn up to five
      // times too dark.)
      const on = (stamp - kept.at) / MIN;
      if (mayKeep && ((!themis.size && tiles.size) || arriving) && steady && kept.tops.themis != null && out.tops.themis != null && kept.tops.themis > out.tops.themis) {
        if (playing) out.tops.themis = S.easedTop(out.tops.themis, kept.tops.themis, on);
        else if (kept.tops.themis <= TOP_HOLD * out.tops.themis && out.softs.themis != null && out.softs.themis === kept.softs.themis) out.tops.themis = kept.tops.themis;
      }
      // calibrated REGO: one scale for every camera, in rayleighs
      const regoR = new Map([...raws].filter(([k, r]) => inputs[k].c.net === "rego" && r.rayleighs));
      if (regoR.size) {
        const set = clearest(regoR);
        out.tops.rego = S.regoScale(set.map(r => r.high), keptSkies && mayKeep ? kept.tops.rego : undefined);
        out.softs.rego = S.softening(set.map(r => r.median), keptSkies && mayKeep ? kept.softs.rego : undefined, S.regoSofteningFloor);
      }
      const regoCounts = new Map([...raws].filter(([k, r]) => inputs[k].c.net === "rego" && !r.rayleighs));
      if (regoCounts.size) out.scales.rego = S.commonScale(clearest(regoCounts).map(r => r.high), keptSkies && mayKeep ? kept.scales.rego : undefined, 300);

      // only the light: no top under LIGHT_TOP, and one top for every color camera, from the brightest clear one (while playing,
      // kept as the frames' is); the same for REGO's tiles. In the whole pictures the color cameras' is worked out too, for `wholeOf`
      const litTiles = new Map(), lights = new Map(), ownTop = new Map();
      if (light || unjudged) {
        if (light && out.tops.themis != null) out.tops.themis = Math.max(out.tops.themis, S.LIGHT_TOP.counts);
        if (light && out.tops.rego != null) out.tops.rego = Math.max(out.tops.rego, S.LIGHT_TOP.rayleighs);
        const topFor = (high) => TILE_TOPS.find(x => x >= high) || 255;
        for (const unit of light ? ["color", "regoTile"] : ["color"]) {
          const clear = [], cloudy = [];
          inputs.forEach((i, k) => {
            if (i.c.net === "themis" || colorNet(i.c.net) !== (unit === "color") || !i.montage || raws.has(k)) return;
            const L = litTile(k);
            if (L && L.few && light) few.add(k);
            if (!L || L.few) return;
            lights.set(k, L);
            const highs = L.levels.map(l => l.high), high = Math.max(...highs);
            // (gray: the brightest light in its sky has no color, as moonlit cloud has none)
            ((light ? conds[k] === C.cloudy : cloud[k].share >= 0.5) || L.lamp || L.white >= 0.5 ? cloudy : clear).push({ k, high, gray: unit === "color" && high > 0 && high - Math.min(...highs) < 0.06 * high });
          });
          // A camera whose brightest light is gray does not set the color cameras' top while another's is not: thin cloud before the
          // Moon, called clear, darkened every aurora beside it
          const hued = clear.filter(x => !x.gray), set = hued.length ? hued : clear.length ? clear : cloudy, high = Math.max(0, ...set.map(x => x.high)), was = mayKeep ? kept.tops[unit] : null;
          const top = out.tops[unit] = was == null || high > was * 1.1 ? topFor(high) : playing ? S.easedTop(Math.min(topFor(high), was), was, on, 1) : high >= was / TOP_HOLD ? was : topFor(high);
          // one drawn dim for what its picture shows (cloud, haze, saturated) by its own top, if that is higher: at the shared one its brightest
          // light, cut off at the top, came out as an even disc
          for (const x of cloudy) { const L = lights.get(x.k); if ((L.lamp || L.white >= 0.5) && topFor(x.high) > top) ownTop.set(x.k, topFor(x.high)); }
          if (hued.length) for (const x of clear) if (x.gray && topFor(x.high) > top) { ownTop.set(x.k, topFor(x.high)); if (light) summary.own.push([inputs[x.k].c.site, topFor(x.high), "of 255"]); }
        }
        if (light) { for (const [k, L] of lights) litTiles.set(k, L); summary.colorTop = out.tops.color; summary.regoTileTop = out.tops.regoTile; }
      }

      const noteSky = (k) => {
        const site = inputs[k].c.site, L = raws.get(k) || litTiles.get(k) || tiles.get(k);
        if (light && L) { if (L.dusk > 0.1) summary.dusk.push(site); if (L.glow > 0.5 && !L.lamp) summary.glow.push(site); if (L.lamp && (L.lamp === "town" || !capOf(k))) summary[L.lamp].push(site); else if (!L.lamp && L.hazy > 0.5 && !(L.white >= 0.5) && skies[k].condition !== C.cloudy) summary.hazy.push(site); }
        if (skies[k].condition === C.cloudy) summary.cloudy.push(site); else if (skies[k].condition === C.moonlit) summary.moonlit.push(site);
        if (skies[k].moonUp) summary.moonUp.push(site);
        if (skies[k].note) summary.notes[site] = skies[k].note;
        if (skies[k].classified) summary.classified++;
      };
      /** Names camera k, drawn as `cam`, where it has no verdict and its light shows on the map: a white-light one whatever its signs say, a REGO one too, a color one
       *  for what has not aurora's color, and one with aurora's color alone as that. */
      const nameUnjudged = (k, cam) => {
        const site = inputs[k].c.site, n = inputs[k].c.net, L = raws.get(k) || litTiles.get(k) || tiles.get(k) || {}, had = ["town", "saturated", "brightSky", "hazy"].some(x => summary[x].includes(site));
        if (!cam.cap || had) return;
        const shows = (unjudged) => { const x = S.brightestDrawn(cam.image, cam.lookup, Object.assign({ unjudged }, cam.drawn)); return x.wide >= NAMED_FROM[unjudged ? "fringe" : "wide"] || x.spot >= NAMED_FROM.spot || (!unjudged && x.most >= NAMED_FROM.most); };
        if (n === "rego") { summary.unjudged++; if (shows(false)) summary.red.push(site); }
        else if (n === "themis") { summary.unjudged++; if (shows(false)) { summary[light && L.lamp === "fog" ? "fog" : "either"].push(site); if (!light || !L.lamp) summary.pressed.push(site); } }
        else if (!light) { if (shows(false)) { summary.maybe.push(site); summary.pressed.push(site); } }
        else if (L.lamp) { if (!L.asked || shows(false)) summary[L.lamp].push(site); }
        else if (shows(!L.maybe)) { summary.maybe.push(site); if (!L.maybe) summary.pressed.push(site); }
        else if (shows(false)) { const [all, other] = [false, true].map(unjudged => S.brightestDrawn(cam.image, cam.lookup, Object.assign({ unjudged }, cam.drawn)).most); if (all > other) summary.hued.push(site); else { summary.maybe.push(site); summary.pressed.push(site); } }   // (by its brightest pixel)
      };
      const say = (site, more) => { const had = summary.notes[site]; summary.notes[site] = had ? `${had.replace(/\.$/, "")}. ${more}` : more; };
      const made = [];
      /** `image`, camera k's light over its curves `floors`, with the light in it that stands still (`x.still`), as it is drawn up to `full`. Kept with that light. */
      const lightIn = (k, x, image, floors, full) => {
        const s = x && x.still; if (!s) return image;
        if (!s.drawn || s.drawn.full !== full || s.drawn.of !== image) s.drawn = { full, of: image, image: S.withStill(image, s, inputs[k].lookup, moons[k] && moons[k].m, floors, full) };
        return s.drawn.image;
      };
      /** A color camera's whole picture without a verdict: with where it goes past the cap, by its light alone of the same minute (S.wholeSpots). Without that, nowhere. */
      const wholeOf = (k, image) => {
        if (light || !alone[k] || !(capOf(k) > 0)) return image;
        const L = lights.get(k) || null, full = ownTop.get(k) || out.tops.color || 0;
        return memo(`${camKey(inputs[k].c)}|whole|${lightKey(k)}|${L ? full : ""}`, () => {
          const moon = moons[k];
          return Object.assign(S.makeImage(image.width, image.height, image.rgba), { free: S.wholeSpots(image, L && lightIn(k, L, L.image, L.levels.map(l => l.floor), full), inputs[k].lookup, { moon: moon && moon.m, glare: moon ? moon.w : 0, around: moon ? moon.around : [], floors: L && L.levels.map(l => l.floor), gain: L ? L.gain : 1, full }) });
        });
      };
      inputs.forEach((i, k) => {
        const n = i.c.net, palette = n === "rego" ? 1 : n === "themis" ? 0 : 2;
        const r = raws.get(k), tile = tiles.get(k);
        let full, soft = 0, own = null, image;
        if (few.has(k)) { summary.few.push(i.c.site); return; }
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
          if (own != null && own > full) { full = own; summary.own.push([i.c.site, own, n === "rego" && r.rayleighs ? "R" : "counts"]); }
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
          if (own != null && own > full) { full = own; summary.own.push([i.c.site, own, "counts"]); }
          summary.montage++; summary.themisTiles++;
          summary.themisLow = Math.min(summary.themisLow ?? shared, shared); summary.themisHigh = Math.max(summary.themisHigh ?? shared, shared);
        } else if (n !== "themis" && i.montage) {
          image = tileOf(k);
          if (!image) return;
          full = 255;
          summary.montage++;
          if (n === "rego") summary.regoOffScale++;
          const tile = hazeOf(k);
          if (tile && (light && litTiles.has(k) ? litTiles.get(k).white >= 0.5 : tile.isSaturated)) {
            noteSky(k);
            summary.saturated.push(i.c.site);
            say(i.c.site, `Saturated at ${hhmm(stamp)} UT: ${Math.round(tile.saturated * 100)} % of its sky is at the picture's white. It is drawn dim, in gray, under its neighbors.`);
            const gray = light ? null : S.montageImage(i.montage, minute, S.cameraSpec(n), i.lookup, false), L = litTiles.get(k);
            if (gray || L) {
              summary.drawn[n] = (summary.drawn[n] || 0) + 1;
              made.push(gray ? camera(S, line, i, gray, 0, 255 / S.saturatedLevel, 0, C.saturated, k, null, null, 1, 1, 0, capOf(k))
                             : camera(S, line, i, lightIn(k, L, L.image, L.levels.map(l => l.floor), ownTop.get(k) || out.tops.color), palette, ownTop.get(k) || out.tops.color, 0, C.saturated, k, L.levels.map(l => l.floor), moons[k], L.gain, lamps[k].good, 0, capOf(k)));
            }
            return;
          }
          // a sky lit all over (IOWA's haze, 2026-12-18 06:14 UT, a pale disc four times as bright as its neighbors):
          // its colors kept, its median drawn at 0.15, under every other camera
          // (with only the light drawn, its level is taken out below instead)
          if (tile && tile.isBright && !light) {
            summary.drawn[n] = (summary.drawn[n] || 0) + 1;
            noteSky(k);
            summary.brightSky.push(i.c.site);
            say(i.c.site, `Bright sky at ${hhmm(stamp)} UT: the whole frame is lit, as it is when haze or cloud scatters moonlight or town lights. It is drawn dim, under its neighbors.`);
            made.push(camera(S, line, i, wholeOf(k, image), palette, tile.dimmedScale, 0, C.saturated, k, null, null, 1, 1, 0, capOf(k)));
            return;
          }
        } else return;
        summary.drawn[n] = (summary.drawn[n] || 0) + 1;
        noteSky(k);
        // "only the light": the camera's dark-sky curve, per channel
        const src = r || tile, L = litTiles.get(k), lamp = light && !!(L || src || {}).lamp;
        const floor = !light ? null : L ? L.levels.map(l => l.floor) : [(src && src.floor) || new Float32Array(S.SKY_FLOOR_NODES)];
        if (L) { image = L.image; full = ownTop.get(k) || (palette === 2 ? out.tops.color : out.tops.regoTile); } else if (!light) image = wholeOf(k, image);
        if (light) image = lightIn(k, L || src, image, floor, full);
        // (an uncalibrated REGO frame has no measure of twilight: it fades out as a whole from −14° to −11°)
        const x = light && n === "rego" && r && !r.rayleighs ? Math.max(0, Math.min(1, (-11 - lamps[k].sun) / 3)) : 1;
        if (x < 0.9) summary.dusk.push(i.c.site);
        made.push(camera(S, line, i, image, palette, full, soft, lamp ? C.cloudy : conds[k], k, floor, light ? moons[k] : null, light ? ((L || src || {}).gain ?? lamps[k].gain) * x * x * (3 - 2 * x) : 1, light ? lamps[k].good : 1, r && r.rim ? r.rim : 0, capOf(k)));
        nameUnjudged(k, made[made.length - 1]);
      });
      for (const [site, top, unit] of summary.own) say(site, unit === "of 255" ? `Its brightest light is gray, as a lamp's or moonlit cloud's is, so it does not set the scale. It is drawn to its own top, ${top} of 255.`
                                                                              : `Its sky is brighter than the clear cameras', so it is drawn to its own top, ${top} ${unit}.`);
      for (const site of summary.town) say(site, `Town light over its sky at ${hhmm(stamp)} UT, by its color. It is drawn dim, under its neighbors.`);
      for (const site of summary.hazy) say(site, `Most of its light at ${hhmm(stamp)} UT is gray or blue, as moonlit haze, thin cloud and clear sky are. That part is drawn dim.`);
      for (const site of summary.fog) say(site, `Its light at ${hhmm(stamp)} UT looks like cloud, haze or snow on the dome, by its brightness, its color or how it moves. It is drawn dim, under its neighbors.`);
      for (const site of summary.either) say(site, `Its light at ${hhmm(stamp)} UT may be cloud or aurora. Its pictures do not tell the two apart. It is drawn dim${summary.pressed.includes(site) ? "" : ", under its neighbors"}.`);
      for (const site of summary.maybe) say(site, summary.pressed.includes(site) ? `Some of its light at ${hhmm(stamp)} UT does not have aurora's color and may be cloud. That part is drawn less bright.` : `Its light at ${hhmm(stamp)} UT may be cloud. It is drawn less bright.`);
      for (const site of summary.red) say(site, `The page has no cloud verdict near ${hhmm(stamp)} UT. The red line alone does not tell aurora from cloud, moonlight or twilight. Its light is drawn dim.`);
      for (const site of summary.few) say(site, `No light is drawn from it at ${hhmm(stamp)} UT: it has too few pictures yet to know its dark sky by, or they are too dark to measure.`);
      for (const site of summary.glow) say(site, `A steady glow over the whole sky at ${hhmm(stamp)} UT, as from town light, haze or snow on the dome, is taken out. Still aurora can look the same. The whole pictures show it.`);
      for (const [k, i] of inputs.entries()) if (light && summary.dusk.includes(i.c.site)) say(i.c.site, `Twilight at ${hhmm(stamp)} UT: the Sun is ${Math.round(-lamps[k].sun)}° below the horizon. Light that twilight could be is left out.`);
      made.sort((a, b) => a.layer - b.layer || a.order - b.order);
      keeps[mode] = { camScales: out.camScales, tops: out.tops, softs: out.softs, scales: out.scales, skies: skiesKey, ranks, line, at: stamp };
      mosaic = { cams: made, summary, line };
    }

    /** One camera for the GPU (LEOSkyCam): its basis and edge, scale, palette, layer, crossfade and dark-sky level. In "All"
     *  every network shares a layer, so each spot is drawn by the cameras that see it highest, whatever their color. */
    function camera(S, line, i, image, palette, fullScale, softening, condition, order, floor = null, moon = null, gain = 1, good = 1, rim = 0, cap = 0) {
      const dark = [];                                   // nine rows: 12 nodes per channel, in the scale's units
      for (let ch = 0; ch < 3; ch++) { const f = floor ? floor[ch] || floor[0] : null; for (let q = 0; q < 12; q += 4) dark.push([0, 1, 2, 3].map(j => (f ? f[q + j] / Math.max(1e-9, fullScale) : 0))); }
      const l = i.lookup, h = l.altitudeKm, b = S.basis(l.siteLatDeg, l.siteLonDeg);
      const g = S.gammaMax(l.minElevationDeg, h), layer = S.cameraLayer(line === "all" ? "themis" : i.c.net, condition);
      return { network: i.c.net, site: i.c.site, lookup: l, image, layer, order, condition, fullScale, softening, cap,
               drawn: { moon: moon && moon.m, glare: moon ? moon.w : 0, around: moon ? moon.around : [], floors: floor, full: fullScale, softening, gain, cap, color: palette === 2, heat: palette === 1 },
               k: [[...b.s, Math.cos(g)], [...b.e, 1 / Math.sin(g)], [...b.n, R_E / (R_E + h)],
                   [0, 0, 1 / Math.max(1e-9, fullScale), palette], [0, 0, TABLE_ROW[i.c.net], layer],
                   [softening > 0 ? fullScale / softening : 0, S.blendTau(h), S.edgeFade(h), g], moon ? [...moon.m, moon.w] : [0, 0, 1, 0], ...dark, [gain, good, rim, cap],
                   ...[0, 1].map(j => { const g = moon && moon.around[j]; return g ? [g[0], g[1], g[2], g[3] * Math.PI / 180] : [0, 0, 0, 0]; })] };
    }

    let tables = null;
    function viewingTables() {
      if (tables) return tables;
      const S = SM(), t = new Float32Array(92 * 3);
      t.set(S.viewingTable(110, "themis"), 0); t.set(S.viewingTable(110, "trexRGB"), 92); t.set(S.viewingTable(230, "rego"), 184);
      return (tables = t);
    }

    /** The line's stations in view where it is dark, for the legend: { dark: how many, without: how many of them have no picture of the minute
     *  (a site whose list is not in is not counted), listed: one has a montage of the hour }. `named`: the cameras that have one, or are awaited. */
    function standing(t, line, u, named, hour, dayMs) {
      const have = new Set(named.map(c => c.site)), up = u.project && u.dark ? (la, lo) => u.dark(la, lo) && !!u.project(la, lo, 0) : u.inView, out = { dark: 0, without: 0, listed: false };
      for (const s of u.sites || []) {
        const nets = LINES[line].filter(n => s.nets.includes(n) && (n !== "smile" || VERIFIED_SMILE.has(s.code)));
        if (!nets.length) continue;
        const p = position(s, nets[0], t);
        if (!up(p.lat, p.lon)) continue;
        out.dark++;
        const ls = nets.map(n => listOf(n, dayMs)), hours = ls.some(l => l && l.bySite && l.bySite[s.code] && l.bySite[s.code][hour]);
        if (hours) out.listed = true;
        if (!have.has(s.code) && ls.every(l => l && l.bySite)) out.without++;
      }
      return out;
    }
    /** What the legend says (Helios's skyCaption, scaleText and conditionText). */
    /** What the coverage plan left out (`coverageOrder`), for the sky line. */
    const leftOutText = (play) => (coverageLeftOut > 0 ? ` · ${coverageLeftOut} off screen or covered` : "")
      + (play && coverageSkipped > 0 ? ` · ${coverageSkipped} cloudy, skipped while playing` : "");
    function captions(t, line, cams, dayMs, play, instead, onShow, held, late = null, seen = null) {
      const nets = LINES[line], ls = nets.map(n => listOf(n, dayMs)), asks = ls.filter((l, k) => !stationNets || stationNets.has(nets[k])), h0 = Math.floor(t / HOUR) * HOUR;
      const m = onShow && onShow.summary, shown = m ? Object.values(m.drawn).reduce((a, b) => a + b, 0) : 0, kept = held === "day" && shown > 0;
      if (kept) { /* past 00 UT the last day's picture is on show: it is described, whatever the new day has so far */ }
      else if (ls.every(l => l && l.bySite) && nets.every((n, k) => !Object.keys(ls[k].bySite).length)) {
        if (t < FIRST_LIGHT) return { sky: "Sky images · THEMIS ASI, the first cameras drawn here, began in December 2005" };
        if (dayOpen(dayMs)) return { sky: "Sky images · none posted yet for this UT day" };
        const asked = instead || line;                    // (white light stood in and has no camera either)
        return { sky: asked === "red" ? "Red line · no REGO camera recording this day (REGO began July 2014)"
                                      : `Sky images · no ${asked === "color" || asked === "all" ? "THEMIS, TREx or SMILE" : "THEMIS"} camera recording this day` };
      }
      else if (!asks.some(l => l && l.bySite)) return { sky: asks.some(l => l && l.failed) ? "Sky images · UCalgary listing unavailable" : "Sky images · loading the day…" };
      else if (!cams.length && !shown) {
        const of = seen && seen.listed ? "minute" : "hour";
        return { sky: seen && !seen.dark ? "Sky images · it is not dark at any camera in view"
                    : Date.now() < h0 + HOUR || Date.now() - t < LIVE_FOR ? `Sky images · none posted yet for this ${of}` : `Sky images · no picture of this ${of} from a dark camera in view` };
      }
      const when = `${hhmm(m && shown > 0 ? m.time : t)} UT`;   // (the picture's own minute: the clock may have gone on while its light was worked out)
      let sky;
      if (m && shown > 0) {
        const parts = ["themis", "trexRGB", "smile", "rego"].filter(n => m.drawn[n]).map(n => `${NAME[n]} ${m.drawn[n]}`);
        // of every camera imaging in view: while playing fast, more than the speed can draw (`playLimit`), and said so
        const total = kept ? shown : Math.max(shown, cams.length, play ? play.total : 0);
        const behind = late ? Math.round((late.stamp - Math.floor(m.time / MIN) * MIN) / MIN) : 0, newest = behind > 0 ? `, ${behind} min before the time shown` : "";
        const without = !kept && !held && seen && seen.without > 0 ? ` · ${seen.without} dark station${seen.without === 1 ? " has" : "s have"} no picture of it${Date.now() - t < 36 * HOUR ? " yet" : ""}` : "";
        sky = `UCalgary 1-min frames ${held ? `${hhmm(m.time)} UT, held while the ${kept ? "new day comes" : "tiles come"} in` : when}${newest} · ${shown} of ${total} camera${total === 1 ? "" : "s"}` + (parts.length ? ` (${parts.join(", ")})` : "")
          + (m.raw > 0 ? ` · ${m.raw} at full resolution` : "") + without
          + (play && !kept && play.total > play.limit ? ` · at most ${play.limit} at ${Math.round(play.rate)}×, all at 60×` : "")
          + leftOutText(play);
      } else {
        // a camera with no skymap for the day (REGO RABB has none) can never be drawn: not "loading" forever
        const noMap = cams.filter((c) => lookupNone.has(`${camKey(c)}|${dayMs}`)).length;
        // (a color camera's hour in hand without this minute: it is not on its way)
        const blank = cams.every((c) => lookupNone.has(`${camKey(c)}|${dayMs}`) || blankAt(c, h0, Math.floor((t - h0) / MIN)));
        // (nor one whose light is left out because it has too few or too dark pictures: with no other camera, that is what is said)
        const few = m && m.light && Math.floor(m.time / MIN) === Math.floor(t / MIN) ? m.few : [];
        sky = noMap === cams.length ? `Sky images · no skymap for the camera${cams.length === 1 ? "" : "s"} in view`
            : few.length && few.length >= cams.length - noMap ? `Sky images · too few or too dark pictures at ${when}, light left out: ${few.map(x => x.toUpperCase()).sort().join(", ")}`
            : blank && !(late && late.waiting) ? `Sky images · ${Date.now() - t < LIVE_FOR ? "none posted yet for this minute" : "no picture of this minute"}`
            : late ? `Sky images · the newest posted are of ${hhmm(h0).slice(0, 2)} UT · ${cams.length - noMap} camera${cams.length - noMap === 1 ? "" : "s"} · loading…`
            : `UCalgary 1-min frames ${when} · 0 of ${cams.length - noMap} camera${cams.length - noMap === 1 ? "" : "s"} · loading…` + leftOutText(play);
      }
      const failed = kept ? [] : nets.filter((n, k) => ls[k] && ls[k].failed);
      if (failed.length) sky += ` · ${failed.map(n => NAME[n]).join(" and ")} unavailable at UCalgary`;
      // with only the light drawn, what is taken out is said, and the top each kind of picture is drawn to
      const lit = m && m.light, montageScale = "UCalgary's montage scale";
      // (cloudy and moonlit cameras brighter than the clear ones' stretch have their own top, and a color camera whose brightest light is gray)
      const own = (m && m.own) || [], theirs = (color) => { const a = own.filter(x => (x[2] === "of 255") === color).sort((x, y) => x[1] - y[1]); return !a.length ? "" : a.length <= 3 ? ` (${a.map(([s, top]) => `${s.toUpperCase()} ${top}`).join(", ")})` : ` (${a.length} brighter cameras have their own)`; };
      const color = !lit ? `Color: ${montageScale}` : m.colorTop != null ? `Color: full brightness is ${Math.round(m.colorTop)} above the dark sky, on the pictures' 0–255 scale${theirs(true)}` : "Color: the dark sky is taken out", above = lit ? "above the dark sky" : "above dark";
      let scale = lit ? "Dark sky out" : montageScale;
      if (line === "color") scale = lit ? color : `True color, ${montageScale}`;
      const rough = (m && m.raw === 0 && m.themisTiles > 0 ? "; from montage tiles, approximate" : "") + (m && m.unjudged > 0 ? `; without a cloud verdict, light stays under ${Math.round(100 * SM().UNJUDGED_TOP)} % of white` : "");
      if (line === "all" && m && m.themisHigh != null) scale = `THEMIS: white is ${Math.round(m.themisHigh)} counts ${above}${theirs(false)}${rough}` + (m.drawn.trexRGB || m.drawn.smile ? `\n${color}` : "");
      else if (line === "all" && m && (m.drawn.trexRGB || m.drawn.smile)) scale = color;
      else if (line === "red" && m) {
        const held = m.unjudged > 0 ? `; without a cloud verdict, light stays under ${Math.round(100 * SM().UNJUDGED_TOP)} % of full red` : "";
        if (m.regoRayleighs) scale = `Full brightness is ${Math.round(m.regoScale ?? 5000)} R${lit ? " above the dark sky" : ""}${theirs(false)}${held}` + (m.regoOffScale > 0 ? ` · ${m.regoOffScale} not calibrated` : "")
          + (m.regoEarly && m.regoEarly.length ? " · " + m.regoEarly.map(e => `${e.site.toUpperCase()} uses its first calibration (${e.from.slice(0, 4)}-${e.from.slice(4, 6)}-${e.from.slice(6)})`).join(" · ") : "");
        else if (m.regoScale != null) scale = `Full brightness is ${Math.round(m.regoScale)} counts ${above}${theirs(false)}${held}`;
        else if (lit && m.drawn.rego) scale = `Montage tiles: full brightness is ${Math.round(m.regoTileTop)} above the dark sky, on the pictures' 0–255 scale${held}`;
        else scale += held;
      } else if (line === "white" && m && m.themisHigh != null) scale = `White is ${Math.round(m.themisHigh)} counts ${above}${theirs(false)}${rough}`;
      // the scale's ramp: gray for white light, gist_heat for the red line, none for true color
      const ramp = line === "red" ? "heat" : line === "color" || (line === "all" && m && !m.drawn.themis) ? null : "gray";
      let cond = null;
      const drawn = m ? m.raw + m.montage : 0;
      if (drawn > 0) {
        let cloud;
        if (m.cloudy.length) cloud = "Cloudy (UCalgary's classifier): " + m.cloudy.map(s => s.toUpperCase()).sort().join(", ");
        else if (m.classified > 0) cloud = m.classified < drawn ? `No camera cloudy (UCalgary's classifier, ${m.classified} of ${drawn} cameras classified)` : "No camera cloudy (UCalgary's classifier)";
        else cloud = { ready: Date.now() - t < 2 * DAY ? "Not classified for cloud by UCalgary yet" : "No cloud verdict from UCalgary for this hour", unavailable: "Cloud verdicts unavailable", loading: "Cloud verdicts · loading…" }[cloudState(t)];
        const lit = m.moonLit || 0, pct = `${Math.round(lit * 100)} % lit${m.eclipse < 0.98 ? `, in eclipse (${m.eclipse < 0.01 ? "none" : `${Math.round(m.eclipse * 100)} %`} of its light left)` : ""}`;
        let moon;
        if (lit * m.eclipse <= MOONLIT_FRACTION) moon = `Moon ${pct}`;
        else if (!m.moonUp.length) moon = "Moon down";
        else if (m.moonUp.length >= drawn) moon = `Moon up at every camera, ${pct}`;
        else moon = `Moon up, ${pct}: ` + m.moonUp.map(s => s.toUpperCase()).sort().join(", ");
        cond = `${cloud} · ${moon}` + (m.saturated.length ? " · Saturated, drawn dim in gray: " + m.saturated.map(s => s.toUpperCase()).sort().join(", ") : "")
          + (m.brightSky.length ? " · Bright sky, drawn dim: " + m.brightSky.map(s => s.toUpperCase()).sort().join(", ") : "")
          + (m.glow.length ? " · Steady glow taken out (haze or still aurora): " + m.glow.map(s => s.toUpperCase()).sort().join(", ") : "")
          + (m.fog.length ? " · Cloud, haze or snow, drawn dim: " + m.fog.map(s => s.toUpperCase()).sort().join(", ") : "")
          + (m.either.length ? " · Cloud or aurora, not told apart, drawn dim: " + m.either.map(s => s.toUpperCase()).sort().join(", ") : "")
          + (m.maybe.length ? " · May be cloud, drawn less bright: " + m.maybe.map(s => s.toUpperCase()).sort().join(", ") : "")
          + (m.red.length ? " · Without a cloud verdict, drawn dim: " + m.red.map(s => s.toUpperCase()).sort().join(", ") : "")
          + (m.hued.length ? " · Light of aurora's color, no cloud verdict: " + m.hued.map(s => s.toUpperCase()).sort().join(", ") : "")
          + (m.hazy.length ? " · Mostly gray or blue light, as moonlit haze is, drawn dim: " + m.hazy.map(s => s.toUpperCase()).sort().join(", ") : "")
          + (m.town.length ? " · Town light, drawn dim: " + m.town.map(s => s.toUpperCase()).sort().join(", ") : "")
          + (m.few.length ? " · Too few or too dark pictures, light left out: " + m.few.map(s => s.toUpperCase()).sort().join(", ") : "")
          + (m.dusk.length ? " · Twilight, light left out: " + m.dusk.map(s => s.toUpperCase()).sort().join(", ") : "");
      }
      return { sky, scale, condition: cond, ramp, nets: m ? Object.keys(m.drawn).filter(n => m.drawn[n] > 0) : [] };
    }

    /**
     * Once per drawn frame of the LEO view: `ms` (the epoch on screen), `playing`, `rate` (the playback speed, data
     * seconds a second; measured when not given), `line` ("white" | "color" | "red"),
     * `sites` (the stations of the day on show), `nextSites` (the next day's, while playing in hour 23), `inView(latDeg, lonDeg)` (the Sun 10° or more below the horizon there, on the side in view);
     * for the coverage plan (`coverageOrder`) `dark(latDeg, lonDeg)` (the Sun 10° or more below the horizon there),
     * `project(latDeg, lonDeg, altKm)` → [x, y] on screen or null, `width`, `height`, `blend`; `skipCloudy`.
     * → { mosaic: { cams, summary } | null, cams (the candidates), captions, tables }.
     */
    function update(u) {
      if (!D || !SM()) return { mosaic: null, cams: [], captions: { sky: "Sky images · could not load" }, tables: null };
      const clockMs = u.ms;                                 // the time shown (near the present the sky can be of an earlier minute)
      let late = null, ahead = null, probe = [];
      nearNow = !u.playing && Date.now() - u.ms <= LIVE_FOR;
      if (Date.now() - u.ms <= LIVE_FOR) {
        // near the present: a minute posted, and the sky it was dark under
        // (`now`: a clock played past the present shows the newest picture there is, with its age, for LIVE_BACK; the sky went blank, until 2026-12-24)
        const wall = Date.now(), now = u.ms > wall && u.ms - wall < LIVE_BACK ? wall : u.ms, today = Math.floor(now / DAY) * DAY, stamp = Math.floor(u.ms / MIN) * MIN;
        for (const n of LINES[u.line]) {
          listing(n, today); listLater(n, today);
          // (the day before's once this day's is in or has failed, and after the pictures of this day: three lists held those back by a second)
          if (now - LIVE_BACK - HOUR < today && lists.has(`${n}|${today}`)) { listing(n, today - DAY, 3); listLater(n, today - DAY); }
        }
        const x = newestPosted(now, u.line, u.sites || [], u);
        const go = (ms, waiting) => { late = { stamp, waiting }; u = Object.assign({}, u, { ms, dark: u.dark && ((la, lo) => SM().sunElevationDeg(la, lo, ms) <= -10) }); };
        if (x && u.playing) {
          // played over minutes not posted yet: the newest one stays, and nothing is asked for to learn of a newer one. (The sky went dark, and the
          // legend said that no camera had a picture, until 2026-12-22.)
          // (past the present, with too few files in hand to tell: the picture on show)
          const newest = !x.waiting && !x.none ? x.play : u.ms > now && live && live.line === u.line ? live.ms : stamp;
          if (newest < stamp && stamp - newest < LIVE_BACK) go(newest, false);
        } else if (x && x.none) probe = x.probe;
        else if (x) {
          probe = x.probe;
          // The minute drawn last stays while the montages that tell of another are on their way; while the globe is turned, as the cameras in view
          // decide for the minute, and the sky would flicker between two; and until four in five of the other's montages hold it and no more are on
          // their way, for LIVE_HOLD, or, when the clock only went on, until the first is in. (On the first of these for LIVE_HOLD too until 2026-12-22:
          // with montages that hung, the sky went blank for 150 s of every 255. And a file of the hour counted, whether it held the minute or not.)
          const had = live && live.read && live.line === u.line && live.ms <= u.ms && u.ms - live.ms < LIVE_BACK ? live : null, view = u.project ? viewKey(u) : "";
          // (each wait begins anew with a turn: the other minute's files are asked for once the globe stands still. In a simulated night, two hours asleep and then
          // turned for 33 s, 11:49 gave way to an empty screen before they were, and came back 3 s later)
          if (view !== turned.view) { turned = { view, at: wall }; if (had) had.held = 0; }
          // (`moved`: the time shown was set anew. In real time it goes on as the clock on the wall does)
          if (had) { const by = u.ms - had.clock; had.jumped = had.jumped || Math.abs(by) > 150e3; had.moved = had.moved || (Math.abs(by) > 30e3 && Math.abs(by - wall + had.wall) > 30e3); had.clock = u.ms; had.wall = wall; }
          let hold = !!had && x.waiting;
          if (had && !x.waiting && x.ms !== had.ms) {
            const h = Math.floor(x.ms / HOUR) * HOUR, m = (x.ms - h) / MIN, still = LIVE_SETTLE - (wall - turned.at), day = Math.floor(h / DAY) * DAY;
            // (`on`: how many cameras the minute on show has in this view; `old`: it is worth less than half of the other here)
            const on = mosaic && mosaic.summary.time === had.ms ? mosaic.cams.length : Infinity, old = 2 * x.worth(had.ms) < x.worth(x.ms);
            const next = still > 0 && !(old && on && x.ms > had.ms) ? [] : camerasAt(x.ms, u.line, u).filter(c => !lookupNone.has(`${camKey(c)}|${day}`));
            const file = (c) => montages.get(`${camKey(c)}|${h}`), has = (c) => { const f = file(c); return !!f && lastMinute(f) >= m && !!lookupOn(c, h); }, n = next.filter(has).length;
            // A picture that is itself still coming in goes when the other's cameras in hand are worth more, by the measure of `newestPosted`. (With TREx's
            // file in first, posted to 05:08, that minute stayed for 30 s beside THEMIS's and SMILE's, posted to 05:28.)
            const gain = n * 2 ** ((x.ms - had.ms) / LIVE_HALF), better = !had.full && gain > on;
            // While the globe is turned the minute stays, but for a later one worth more than twice as much here (WASH's 11:14, alone at the edge of one view,
            // was drawn for all of North America at 12:35, for up to 15 s after turning back). And files on their way can tell of a later minute still: a change
            // waits for them for LIVE_PATIENCE, one back unless nothing is drawn, one forward unless it is worth half as much again (08:59, 08:49, 08:59 within
            // 3 s of a turn, and 14:04, 14:09, 14:04 at rest). A step back is made for a picture worth a tenth more, and one forward within
            // the same writing for that, or after LIVE_HOLD, the files that decide it asked for (06:27, 06:28, 06:27 within 2 s). The clock's own minute waits for
            // none of this, nor does a small step when the time shown was just set: that is followed at once. (Simulated nights, 2026-12-22.)
            const asks = x.ms < stamp && ((x.ms < had.ms && x.awaits(had.ms)) || [...montageAsk.keys()].some(k => +k.slice(k.indexOf("|") + 1) >= Math.floor(Math.min(x.ms, had.ms) / HOUR) * HOUR));
            const little = on && x.worth(x.ms) < 1.1 * x.worth(had.ms);
            if (little && x.ms < had.ms) hold = true;
            else if (little && x.ms < stamp && !had.moved && x.ms - had.ms <= SAME_WRITING * MIN && wall - (had.held = had.held || wall) < LIVE_HOLD) { hold = true; ahead = { h, m, day, cams: next }; later(LIVE_HOLD - (wall - had.held) + 50); }
            else if (still > 0) { hold = !(gain > 2 * on); if (hold) later(still + 20); }
            else if (!next.length) hold = true;             // (no camera on the screen would be drawn then)
            else if (asks && wall - (had.held = had.held || wall) < LIVE_PATIENCE && !(better && (x.ms > had.ms ? gain > 1.5 * on : !on))) { hold = true; later(LIVE_PATIENCE - (wall - had.held) + 50); ahead = { h, m, day, cams: next }; }
            else if (!better && (n < 0.8 * next.length || next.some(c => montageAsk.has(`${camKey(c)}|${h}`))) && (x.ms < stamp || next.some(c => file(c) && !has(c)))) {
              had.held = had.held || wall;
              const left = LIVE_HOLD - (wall - had.held);
              hold = left > 0 || (!n && !had.jumped);
              if (hold) { if (left > 0) later(left + 50); ahead = { h, m, day, cams: next }; }
            }
          }
          if (!hold && !x.waiting) live = { line: u.line, ms: x.ms, clock: u.ms, wall, held: 0, jumped: false, moved: false, read: x.read };
          const ms = hold ? had.ms : x.ms, waiting = x.waiting && !hold;
          if (ms < stamp || waiting) go(ms, waiting);
        }
      }
      const t = u.ms, dayMs = Math.floor(t / DAY) * DAY, hour = new Date(t).getUTCHours(), minute = new Date(t).getUTCMinutes();
      if (!!u.light !== lightOn) { lightOn = !!u.light; lightSince = Date.now(); }
      stationNets = u.sites && u.sites.length ? new Set(u.sites.flatMap(s => s.nets)) : null;
      const ask = (n, ms) => { if (!stationNets || stationNets.has(n) || ms >= dayMs + DAY) listing(n, ms); };
      for (const n of LINES[u.line]) ask(n, t);
      // The line chosen has no camera recording this day (Color on 2015-10-16, four years before TREx RGB; Red line
      // before REGO): white light is drawn in its place and the legend says so. Until 2026-12-18 nothing was drawn, with
      // one gray line in the legend to say why (the user: "the mosaic never forms").
      let line = u.line, instead = null;
      if (line !== "white" && dayEmpty(line, dayMs)) { instead = line; line = "white"; ask("themis", t); }
      // at rest, the hour's list of full frames is asked for beside the day's list of cameras, not after it
      if (!u.playing) {
        const now = Date.now(), hourStart = dayMs + hour * HOUR;
        if (!listRest || listRest.key !== hourStart) listRest = { key: hourStart, since: opening ? 0 : now };
        if (now - listRest.since < REST_BEFORE_FETCH) later(REST_BEFORE_FETCH - (now - listRest.since) + 20);
        else for (const n of LINES[line]) if (hasFrames(n) && !((l) => l && l.bySite && !Object.keys(l.bySite).length)(listOf(n, dayMs))) askHour(n, t, hourStart, u.light ? 3 : 1);
      } else listRest = null;
      // The speed: the one chosen, else measured over a quarter of a second. (Until 2026-12-21 the next hour was asked for by a
      // speed measured from frame to frame, and only over 20 ms apart: at 60 frames a second never, so no hour was fetched ahead.)
      // (by the time shown, not by the picture's own minute, which stands still near the present)
      const wall = Date.now();
      if (!u.playing) { rate = 0; lastPump = null; }
      else if (!lastPump || clockMs < lastPump.t || clockMs - lastPump.t >= 6 * HOUR) lastPump = { t: clockMs, wall };
      else if (wall - lastPump.wall >= 250) { const r = (clockMs - lastPump.t) / (wall - lastPump.wall); rate = rate > 0 ? 0.7 * rate + 0.3 * r : r; lastPump = { t: clockMs, wall }; }
      const playRate = u.rate > 0 ? u.rate : rate, hourStart = dayMs + hour * HOUR, nextStart = hourStart + HOUR;
      // playing through 23 UT: the next day's listing now
      if (u.playing && hour === 23) for (const n of LINES[line]) ask(n, dayMs + DAY);
      // The next hour, once playback reaches it within PREFETCH_LEAD_S: its own cameras, dark at any time in it, in the plan's order.
      // (This hour's were asked for before: one that began in that hour came late, Kiana and McGrath on 2023-03-24 at 07 UT.)
      let next = null;
      if (u.playing && playRate > 0 && (nextStart - t) / 1000 / playRate < PREFETCH_LEAD_S) {
        const day = hour === 23 ? dayMs + DAY : dayMs, h = (hour + 1) % 24, darkThen = (la, lo) => [0, 20, 40, 59].some(m => SM().sunElevationDeg(la, lo, nextStart + m * MIN) <= -10);
        next = { h: nextStart, day, cams: coverageOrder(candidates(nextStart, line, (hour === 23 && u.nextSites) || u.sites, u.project && u.dark ? darkThen : u.inView, Infinity, h), nextStart, u, h, day, "next").slice(0, playLimit(playRate)) };
      }
      if (ahead) next = ahead;
      // every camera imaging in view, in the coverage plan's order (farthest north first without a screen): at rest
      // the first 24; while playing the first `playLimit`,
      // and any other whose montage for the hour is in hand (it costs no request: a camera drawn at rest stays through
      // its hour when the timeline plays, and a stretch played before shows whole)
      // with the screen given (`project`, `width`, `height`), the plan decides what is in view: `dark` alone picks the
      // candidates, so a camera whose station is past the globe's edge but whose sky reaches over it is one
      const passed = [], named = candidates(t, line, u.sites, u.project && u.dark ? u.dark : u.inView, Infinity, hour, passed), all = coverageOrder(named, t, u, hour, dayMs);
      const seen = standing(t, line, u, named.concat(passed.filter(c => !c.blank)), hour, dayMs);
      const limit = u.playing ? playLimit(playRate) : MAX_REST;
      const hourKey = hourStart;
      const cams = u.playing ? all.filter((c, k) => k < limit || montages.has(`${camKey(c)}|${hourKey}`)) : all.slice(0, limit);
      // playing: this hour's cameras whose sky gets dark later in it are fetched ahead as well (McGrath from 06:10 on 2023-03-24)
      let soon = [];
      if (u.playing && u.project && u.dark) {
        const have = new Set(cams.map(camKey)), later = (la, lo) => [10, 20, 30, 40, 50, 59].some(m => m > minute && SM().sunElevationDeg(la, lo, hourStart + m * MIN) <= -10);
        const more = candidates(t, line, u.sites, later, Infinity, hour).filter(c => !have.has(camKey(c)));
        if (more.length) soon = coverageOrder(more, t, u, hour, dayMs, "soon").slice(0, Math.max(0, limit - cams.length));
      }
      pump(t, u.playing, cams, hour, dayMs, next, soon, line, !!u.light, passed, playRate, probe);
      opening = false;
      // a minute whose light is still being worked out is finished first; then the one on the clock
      const begun = work.open && clock() - work.at < 2 * SLICE_LATE && Math.floor(work.stamp / DAY) * DAY === dayMs ? work.stamp : null;
      build(begun ?? t, line, late && late.waiting ? [] : cams, u.playing, !!u.light);
      if (begun != null && !work.open && begun !== Math.floor(t / MIN) * MIN) request();
      // (played near the present, the picture on show is the one a pause goes on from: it went back to the minute drawn before the play)
      if (u.playing) live = mosaic && mosaic.cams.length && Date.now() - clockMs <= LIVE_FOR ? { line: u.line, ms: mosaic.summary.time, clock: clockMs, wall: Date.now(), held: 0, jumped: false, moved: false, read: true } : null;
      else if (live && mosaic && mosaic.summary.time === live.ms) live.full = mosaic.cams.length > 0 && mosaic.cams.length >= 0.8 * cams.length;
      // (past 00 UT, the last day's too while the new minute's light is worked out: the sky blinked off for a tenth of a second and more)
      const near = mosaic && mosaic.summary && (Math.floor(mosaic.summary.time / DAY) * DAY === dayMs
        || (work.open && mosaic.line === line && !!mosaic.summary.light === !!u.light && Math.abs(t - mosaic.summary.time) <= (late ? LIVE_BACK : MIDNIGHT_HOLD)));
      let shown = near ? mosaic : null;
      // The timeline has just started and the hour's montages are still coming in: the picture at rest stays up until six in ten
      // of its cameras that are still in view can be drawn again, for at most 10 minutes of data, and only once for each start
      // (a count of cameras alone froze the picture whenever playback was zoomed in).
      if (!u.playing) carry = null;
      else if (!wasPlaying && lastDrawn && lastDrawn.line === line && lastDrawn.light === !!u.light) carry = lastDrawn;
      wasPlaying = !!u.playing;
      if (carry) {
        const wanted = new Set(cams.map(camKey)), held = carry.mosaic.cams.map(c => `${c.network}:${c.site}`).filter(k => wanted.has(k));
        const now = new Set((shown ? shown.cams : []).map(c => `${c.network}:${c.site}`));
        if (carry.line !== line || carry.light !== !!u.light || t < carry.t || t - carry.t >= MIDNIGHT_HOLD || Math.floor(carry.t / DAY) * DAY !== dayMs
            || held.length < 2 || held.filter(k => now.has(k)).length >= 0.6 * held.length) carry = null;
      }
      let yesterday = false;
      if (carry) shown = carry.mosaic;
      else if (shown && shown.cams.length) lastDrawn = { mosaic: shown, line, t, light: !!u.light };
      else if (u.playing && lastDrawn && lastDrawn.line === line && lastDrawn.light === !!u.light && t - dayMs < MIDNIGHT_HOLD
               && Math.floor(lastDrawn.mosaic.summary.time / DAY) * DAY === dayMs - DAY
               && (cams.length > 0 || LINES[line].some(n => !lists.has(`${n}|${dayMs}`)))) {
        shown = lastDrawn.mosaic;                         // the day just changed: the last picture until the new day's draws
        yesterday = true;
      }
      const play = u.playing ? { total: all.length, limit, rate: playRate } : null;
      onShow = shown || mosaic;
      const cap = captions(t, line, cams, dayMs, play, instead, onShow, yesterday ? "day" : carry ? "tiles" : null, late, seen);
      if (instead && !/recording this day|none posted yet for this UT day|began in December 2005/.test(cap.sky)) cap.sky = `No ${instead === "red" ? "REGO" : "TREx or SMILE"} ${dayOpen(dayMs) ? "picture is posted yet for" : "camera recorded"} this day. White light is drawn. · ${cap.sky}`;
      return { mosaic: shown, cams, line, captions: cap, tables: viewingTables(), version, coming: comingOf(shown, cams, line, dayMs, hourKey) };
    }
    /** What is still on its way for the picture on show: { n: how many of its cameras are neither drawn, in hand nor given up, lists: while there is no picture,
     *  "wait" where a first listing of the day is awaited, "failed" where none of them came }. */
    function comingOf(shown, cams, line, dayMs, hour) {
      const on = new Set((shown ? shown.cams : []).map(c => `${c.network}:${c.site}`)), now = Date.now(), nets = LINES[line].filter(n => !stationNets || stationNets.has(n)), of = nets.map(n => lists.get(`${n}|${dayMs}`));
      const n = cams.filter(c => { const k = `${camKey(c)}|${hour}`; return !on.has(camKey(c)) && !montages.has(k) && !(montageMiss.get(k) > now) && !lookupNone.has(`${camKey(c)}|${dayMs}`); }).length;
      return { n, lists: on.size || of.some(l => l && l.bySite) ? "" : of.some(l => !l) ? "wait" : of.length ? "failed" : "" };
    }
    /** The minute the picture on show is of [ms], or null: near the present it is not the clock's. */
    const shownAt = () => (onShow && onShow.summary && onShow.cams.length ? onShow.summary.time : null);
    /** A station's sky note at the minute drawn (the hover card), or null. */
    const note = (site) => (onShow && onShow.summary.notes[site]) || null;
    const conditionOf = (site) => (onShow ? (onShow.summary.saturated.includes(site) ? "saturated" : onShow.summary.brightSky.includes(site) ? "bright sky" : onShow.summary.cloudy.includes(site) ? "cloudy" : onShow.summary.moonlit.includes(site) ? "moonlit" : null) : null);
    return { update, note, conditionOf, shownAt, stats: () => D.stats() };
  }

  const api = { create, position, LINES, playLimit };
  root.LeoSky = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

/* Helios live (prototype): the HSO screen and survey data for any moment, fetched in the browser from the public
 * archives — CDAWeb's HAPI server (MMS FGM, FPI and MEC; THEMIS; Cluster; OMNI) and SSCWeb (the rest of the fleet) —
 * and handed to hso.js in the shapes the demo's prepared files give it (prepare_hso_demo.py, prepare_hso_missions.py,
 * prepare_hso_scene.py). live.html?t=2015-10-16T13:07Z loads the four hours around that moment.
 *
 * Tier 1: survey data only. Burst data, VDFs, the Sun from SDO and the field topology stay with the demo for now.
 */
(function () {
  "use strict";

  const Omni = window.Omni;                                // OMNI's rules (js/omni.js)
  const q = new URLSearchParams(location.search);
  if (window.HSO_GATED) return;                            // app.html held back (a small screen, or a browser missing a piece)
  // app.html names a moment on <body>, for an address without a time (js/app-page.js makes most of those the present), so the app never opens empty
  const raw = (q.get("t") || (document.body && document.body.dataset.defaultT) || "").trim();
  // ?t=now: the present, following the clock (hso-now.js has the real-time feeds and names the minute it opened on)
  const NOW = raw.toLowerCase() === "now" && !!window.HSO_NOW;
  // (the present cannot start without hso-now.js: the moment named on <body> opens in its place, and the page says so, hso.js)
  const named = document.body && document.body.dataset.defaultT;
  if (raw.toLowerCase() === "now" && !NOW && named) {
    try { sessionStorage.setItem("helios-live-no-now", "1"); } catch (e) { /* the bar and the time on the rail say which moment it is */ }
    const u = new URL(location.href); u.searchParams.set("t", named); location.replace(u); return;
  }
  const AT = NOW ? window.HSO_NOW.at : raw ? Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(raw) ? raw : raw + "Z") : NaN;
  if (!isFinite(AT)) return;                               // no moment picked: the page shows its picker only

  const HALF = 2 * 3600, SPAN = 2 * HALF, T0 = AT - HALF * 1000;   // the overview runs two hours either side
  const PRESENT_VIEW = !!window.NOW_GLOBE;                  // its strip of time runs a day back and three days on (js/now-globe.js)
  /** The present that opens on its globe. Nothing of the craft is needed to draw it, so it opens without them, and they are asked for once it is complete, or as
   *  soon as another view, or the part on the spacecraft, is opened (scene, craftWanted). An address that opens a data window asks for them at once. (Until 2026-12-29 the globe waited 1.5 s for the positions, and the bar
   *  counted them: with NASA's archives silent it read "Loading 9…" for 20 s, then "9 failed", while all that this view shows was there.) */
  const GLOBE_FIRST = PRESENT_VIEW && !/rung=(?!leo)/.test(location.hash) && !q.get("open") && !q.get("solo");
  const KEEP = PRESENT_VIEW ? [HALF - 43 * 3600, HALF + 62 * 3600] : [-3 * 3600, SPAN + 3 * 3600];   // ephemeris kept around it, as the demo's scene; there all that was asked for
  let HAPI = "https://cdaweb.gsfc.nasa.gov/hapi", SSC = "https://sscweb.gsfc.nasa.gov/WS/sscr/2";
  const RE_KM = 6371.2, MK_EV = 86.1733, DEG = Math.PI / 180;
  // log10 keV/(cm² s sr keV) the 8-bit spectra are stored over: wide, so no flux is clipped; each window then picks
  // its own color range from the data, as Helios does (hso.js specRange)
  // (swea: MAVEN SWEA, eV/(eV cm² sr s); radio: STEREO S/WAVES, sfu; nflux: number flux, 1/(cm² s sr keV), Arase HEP-L
  // and LEP-i and Geotail EPIC; counts: Geotail LEP's key-parameter counts)
  const SPEC_RANGE = { dis: [0.5, 10.0], des: [1.5, 10.0], hpca: [-1.0, 9.0], epsd: [-16.0, -2.0], swea: [1.0, 11.0], radio: [-3.0, 9.0], nflux: [-4.0, 10.0], counts: [-0.5, 6.5] };
  // FPI's fast-survey energy tables (eV), which HAPI does not serve: the same on all four probes in the demo's files
  const FPI_E = {
    dis: [11.33, 14.55, 18.69, 24.0, 30.83, 39.6, 50.87, 65.34, 83.92, 107.8, 138.46, 177.86, 228.45, 293.44, 376.92, 484.15,
          621.88, 798.8, 1026.04, 1317.93, 1692.86, 2174.45, 2793.05, 3587.62, 4608.24, 5919.2, 7603.11, 9766.07, 12544.35,
          16113.01, 20696.88, 26584.79],
    des: [11.66, 14.95, 19.17, 24.58, 31.52, 40.42, 51.83, 66.45, 85.21, 109.26, 140.09, 179.63, 230.33, 295.33, 378.69, 485.56,
          622.6, 798.32, 1023.63, 1312.53, 1682.97, 2157.95, 2766.99, 3547.92, 4549.25, 5833.18, 7479.48, 9590.41, 12297.11,
          15767.72, 20217.84, 25923.91],
  };
  const FPI_P2 = { dis: [2.16, 3.91, 7.07, 10.93, 14.47, 19.16, 25.37, 33.59, 44.48, 58.89, 77.98, 103.24, 136.7, 180.99, 239.63, 317.28,
                         420.09, 556.22, 736.45, 975.08, 1291.03, 1709.37, 2263.26, 2996.62, 3967.62, 5253.24, 6955.46, 9209.24, 12193.31, 16144.31, 21375.56, 28301.89] };
  const FPI_P3 = { dis: [2.16, 3.91, 7.07, 10.93, 14.24, 18.54, 24.14, 31.44, 40.94, 53.32, 69.44, 90.43, 117.77, 153.36, 199.72, 260.1,
                         338.72, 441.11, 574.45, 748.1, 974.23, 1268.72, 1652.24, 2151.68, 2802.1, 3649.12, 4752.19, 6188.69, 8059.43, 10495.65, 13668.31, 17800.0],
                   des: [6.52, 8.54, 11.17, 14.63, 19.15, 25.07, 32.81, 42.95, 56.23, 73.6, 96.34, 126.12, 165.09, 216.11, 282.89, 370.31,
                         484.74, 634.54, 830.63, 1087.31, 1423.32, 1863.16, 2438.92, 3192.61, 4179.2, 5470.68, 7161.25, 9374.25, 12271.12, 16063.2, 21027.11, 27525.0] };
  /** The table a record most likely flew when its own file could not be read (Helios's FPIEnergyTables.assumed): P1
   *  before 2016-09-26, then the P2 ions to 2018-02-01 and the P3 ("sheath") ions after; the electrons' P2 = P3. */
  const fpiAssumed = (sp, ms) => (ms < Date.UTC(2016, 8, 26) ? FPI_E[sp] : sp === "des" ? FPI_P3.des : ms < Date.UTC(2018, 1, 1) ? FPI_P2.dis : FPI_P3.dis);
  // FPI's two burst energy tables per species, alternating record by record: table k serves step-table parity k
  const FPI_EB = {
    dis: [[10.64, 13.66, 17.55, 22.55, 28.96, 37.2, 47.78, 61.37, 78.83, 101.26, 130.06, 167.06, 214.59, 275.64, 354.05, 454.78, 584.15,
           750.33, 963.79, 1237.97, 1590.15, 2042.53, 2623.59, 3369.96, 4328.65, 5560.08, 7141.83, 9173.56, 11783.28, 15135.42, 19441.19, 24971.88],
          [12.06, 15.49, 19.89, 25.55, 32.82, 42.16, 54.15, 69.56, 89.34, 114.76, 147.41, 189.34, 243.21, 312.4, 401.27, 515.42, 662.05,
           850.39, 1092.31, 1403.06, 1802.2, 2314.9, 2973.45, 3819.34, 4905.88, 6301.52, 8094.19, 10396.85, 13354.58, 17153.73, 22033.68, 28301.89]],
    des: [[10.96, 14.05, 18.02, 23.1, 29.62, 37.98, 48.7, 62.45, 80.07, 102.67, 131.65, 168.81, 216.45, 277.54, 355.87, 456.3, 585.09,
           750.22, 961.95, 1233.44, 1581.56, 2027.92, 2600.26, 3334.13, 4275.12, 5481.68, 7028.78, 9012.51, 11556.1, 14817.58, 18999.54, 24361.78],
          [12.41, 15.91, 20.4, 26.16, 33.54, 43.01, 55.15, 70.71, 90.67, 116.26, 149.08, 191.15, 245.1, 314.27, 402.97, 516.7, 662.53,
           849.51, 1089.27, 1396.69, 1790.88, 2296.32, 2944.42, 3775.42, 4840.95, 6207.21, 7959.08, 10205.36, 13085.62, 16778.78, 21514.25, 27586.21]],
  };
  const BURST_HALF = 600;                                    // burst data are fetched ±10 minutes around the moment
  // Helios's THEMIS ESA sweeps (ascending eV), THEMIS-A's as its L2 files give them: HAPI does not serve them either. The other probes' are these times
  // a factor (CAL in themis()).
  const ION32 = [5.771, 7.31, 10.003, 12.697, 16.544, 22.316, 29.241, 38.475, 50.402, 66.562, 87.723, 115.04, 151.207, 199.301, 262.015, 345.121, 453.62,
    597.517, 787.199, 1035.362, 1363.169, 1794.474, 2362.75, 3109.55, 4093.355, 5388.424, 7092.866, 9336.729, 12290.454, 16178.354, 21296.297, 25213.438];
  const ION24 = [6.541, 11.35, 19.43, 33.858, 58.482, 101.382, 175.254, 303.568].concat(ION32.slice(16));
  // the ions' two other sweeps: the solar wind's, 16 channels (ARTEMIS-P1, 2008-08-02, and P2, 2009-10-15, less their factors), and the low-energy one,
  // 32 or 24 channels as the magnetosphere's (THEMIS-A, 2016-11-20 and 2017-03-01; the lowest of the 32 has no energy in the file)
  const ION_SOLAR = [115.04, 151.207, 199.301, 262.015, 345.121, 453.62, 597.517, 787.199, 1035.752, 1363.56, 1794.867, 2362.76, 3110.332, 4093.758,
    5388.447, 6380.72];
  const ION32_LOW = [NaN, 1.539, 3.078, 4.617, 6.156, 7.695, 9.234, 10.773, 12.312, 13.851, 15.39, 16.929, 18.468, 20.007, 21.931, 23.854, 26.163, 29.241,
    33.858, 41.168, 53.48, 76.181, 116.964, 193.529, 338.58, 611.753, 1129.626, 2114.586, 3986.01, 7542.639, 14305.005, 23757.543];
  const ION24_LOW = [0.7695, 3.848, 6.925, 10.003, 13.082, 16.16, 19.237, 22.893].concat(ION32_LOW.slice(16));
  const GMOM_E = [7.271, 9.21, 12.604, 15.997, 20.844, 28.115, 36.841, 48.475, 63.502, 83.862, 110.523, 144.94, 190.507, 251.1, 330.115, 434.821, 571.52,
    752.817, 991.799, 1304.462, 1717.469, 2260.874, 2976.85, 3917.75, 5157.255, 6788.924, 8936.366, 11763.429, 15484.854, 20383.252, 26831.396];
  const ELEC32 = GMOM_E.concat([31766.637]);                 // the electrons' magnetosphere sweep
  // the two other sweeps, sent in the same 32 channels: the solar wind's (the L2 files of ARTEMIS-P1, 2009-12-09, and P2, 2009-10-15, less their
  // factors) and the low-energy one (THEMIS-A, 2016-12-01; its lowest channel has no energy in the file)
  const ELEC_SOLAR = [4.848, 5.817, 7.756, 10.18, 12.604, 16.482, 20.844, 26.176, 33.932, 42.658, 54.777, 69.804, 88.709, 112.947, 143.971, 182.751,
    232.195, 296.182, 376.651, 480.873, 610.786, 778.509, 991.315, 1261.806, 1606.464, 2045.163, 2604.08, 3315.209, 4221.208, 5373.946, 6842.74, 7940.215];
  const ELEC_LOW = [NaN, 1.939, 3.878, 5.817, 7.756, 9.695, 11.634, 13.573, 15.512, 17.451, 19.39, 21.329, 23.268, 25.207, 27.631, 30.055,
    32.963, 36.841, 42.658, 51.868, 67.38, 95.98, 147.364, 243.829, 426.58, 770.753, 1423.226, 2664.186, 5022.01, 9503.039, 18023.006, 29932.344];
  // Helios's fallback tables: GMOM's combined ESA∪SST sweeps (ascending; ions 40- and 48-live, 32 in the solar wind's sweep; electrons 46-live) and
  // ESA full mode (served high → low; ions as in reduced mode; electrons in 15 channels, or in the 32 of reduced mode with the highest always empty)
  const GMOM_SST = [25000, 26000, 28000, 30000, 34000, 41000, 53000, 67400, 95400, 142600, 207400, 297000, 421800, 654600, 1134600, 2329800, 4005000];
  const GMOM_I40 = ION24.slice(0, 23).concat(GMOM_SST), GMOM_I48 = ION32.slice(0, 31).concat(GMOM_SST), GMOM_I32_SOLAR = ION_SOLAR.slice(0, 15).concat(GMOM_SST);
  const GMOM_I40_LOW = ION24_LOW.slice(0, 23).concat(GMOM_SST), GMOM_I48_LOW = ION32_LOW.slice(0, 31).concat(GMOM_SST);
  const GMOM_SSTE = [27000, 28000, 29000, 30000, 31000, 41000, 52000, 65500, 93000, 139000, 203500, 293000, 408000, 561500, 719500];
  const GMOM_E46 = GMOM_E.concat(GMOM_SSTE), GMOM_E46_SOLAR = ELEC_SOLAR.slice(0, 31).concat(GMOM_SSTE);
  const ESAF_E15 = [10.907, 18.42, 32.478, 55.989, 97.192, 167.723, 290.608, 503.171, 872.308, 1510.966, 2618.862, 4537.502, 7862.645, 13624.142, 23607.324];

  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
  const isoMs = (ms) => new Date(ms).toISOString();           // with its milliseconds
  const sec = (ms) => (ms - T0) / 1000;
  /** A value as an archive sends it: a number, or a text that is a number from end to end. Anything else ("1junk", a blank, null, false, a list) is
   *  missing, NaN: parseFloat makes 1 of the first, and + makes 0 of the others. */
  const NUMERAL = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?\s*$/;
  const num = (x) => (typeof x === "number" ? x : typeof x === "string" && NUMERAL.test(x) ? +x : NaN);
  let bytes = 0;

  // ───────────────────────── what is loading, for the page ─────────────────────────
  const tasks = new Map(), taskSeq = new Map(), taskNote = new Map();
  let taskN = 0;                                            // each fetch's start, in order: a window shows the ones it began
  const lacks = (v) => !!v && (!!v.short || (Array.isArray(v) && v.some(x => x && x.short)));   // an answer that stayed short (toEnd), or a list with one in it
  function track(label, p) {
    tasks.set(label, "loading"); taskNote.delete(label); taskSeq.set(label, ++taskN); emit();
    return p.then((v) => { tasks.set(label, lacks(v) ? "short" : v && v.empty ? "none" : "ok"); taskNote.set(label, v && v.empty && v.note || ""); emit(); return v; },
                  (e) => { tasks.set(label, e && e.told ? "none" : "error"); emit(); console.warn(label, e); throw e; });
  }
  /** The same for what the view itself asks for: a window that waits does not list it as its own, whenever it was asked for. */
  const ofView = new Set(), trackView = (label, p) => { ofView.add(label); return track(label, p); };
  /** Whether what a line of the data list stands for is still missing, or a part of it. */
  const failed = (label) => tasks.get(label) === "error" || tasks.get(label) === "short";
  /** The positions of the spacecraft: of the views other than the present's globe. */
  const ofCraft = (k) => /^(?:Fleet: |MMS)|position \((?:SSCWeb|CDAWeb HELIO1HR)\)$/.test(k);
  /** [label, status, the order it (last) began in, what is missing in place of "no data", whether it is the view's, whether it is a craft's position]. */
  const taskList = () => [...tasks].map(([k, v]) => [k, v, taskSeq.get(k), taskNote.get(k) || "", ofView.has(k), ofView.has(k) && ofCraft(k)]);
  let emitQueued = false;
  function emit() {                                         // at most once a frame: a download reports every chunk
    if (emitQueued) return;
    emitQueued = true;
    setTimeout(() => { emitQueued = false; window.dispatchEvent(new CustomEvent("hso-live", { detail: { tasks: taskList(), bytes, kept: keptBytes, relay: viaRelay, short: shortNote() } })); }, 60);
  }

  // ───────────────────────── the relay (server/live_cache.py): the archives behind one cached origin ─────────────────────────
  // assets/data/live/config.json's "cache" names it (an https origin); no config within 2.5 s, or no answer within 2.5 s more,
  // means the archives directly. Never from the page's URL: a link must not be able to put another server behind the figures.
  let viaRelay = false;
  const relay = (async () => {
    const said = await fetch("assets/data/live/config.json", { signal: AbortSignal.timeout(2500) }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    const url = String(said && said.cache || "").replace(/\/$/, "");
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?(\/[\w./-]*)?$/i.test(url)) return false;
    try {
      const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(2500) });
      if (r.ok) { HAPI = `${url}/hapi`; SSC = `${url}/sscweb`; viaRelay = true; emit(); return true; }
    } catch (e) { /* the archives directly */ }
    return false;
  })();

  // ───────────────────────── a polite client: a few requests at a time, retried when the server is busy ─────────────────────────
  let MAXQ = 6;                                             // Helios's RequestGate width
  const queue = [];
  let active = 0;
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  /** A pause that ends when `sig` does. */
  const pause = (ms, sig) => new Promise((r) => {
    if (sig.aborted) { r(); return; }
    const end = () => { clearTimeout(timer); sig.removeEventListener("abort", end); r(); }, timer = setTimeout(end, ms);
    sig.addEventListener("abort", end);
  });
  /** What `p` gives, or `none` where that takes longer than `ms`. */
  const inTime = (p, ms, none = null) => Promise.race([p, sleep(ms).then(() => none)]);
  /** The view opens on what the archives and the page's own files have sent by OPEN_BY, counted from the page's start. The Earth, the oval, the cameras and
   *  the planets need none of them, the frames are worked out here (framesOnly), and the boundaries are drawn for 2 nPa until the wind is in. Craft, wind and
   *  Kp that answer later join the open view ("hso-fleet", "hso-wind", "hso-kp"); S.waits and S.lacks tell the view what to write of them. (2026-12-25: with
   *  SSCWeb silent it opened after 6 minutes, with one stuck request after 1 to 3.) */
  const OPEN_BY = 1500, openBy = sleep(OPEN_BY);
  const FRAME_BY = 1200;                                    // and this much longer for MMS alone, where the archives do answer: the Magnetosphere view is framed on its orbit, and would widen a moment after it opened (CDAWeb's last three answers of it are asked for after 2 s: turn(). While only SSCWeb has said anything: 500)
  const LATE = Symbol("late");                              // what byThen gives for an answer that has not come
  const byThen = (p) => Promise.race([p, openBy.then(() => LATE)]);
  /** One of the page's own files, or null where it did not come or `read`(response) finds something else in it. The page goes on without any of them. */
  const ownFile = (path, read) => get(path, undefined, 20000, null, 2).then(r => (r.ok ? read(r) : null)).catch(() => null).then((x) => { if (!x) console.warn(`${path} did not load`); return x; });
  // A page that is left asks for nothing more. A browser keeps a left page for a while, to come back to: its requests and their further tries held all six
  // connections to CDAWeb for a minute, and the next moment waited in line behind them (2026-12-25).
  let visit = new AbortController(), going = 0, cutOff = false;   // going: requests on their way, with the pauses between their tries
  window.addEventListener("pagehide", () => { cutOff = going > 0 || active > 0 || queue.length > 0; visit.abort(); next(); });
  window.addEventListener("pageshow", (e) => { if (!e.persisted) return; if (cutOff) location.reload(); else visit = new AbortController(); });
  /** Runs fn when one of MAXQ slots is free; `first` jumps the queue (a VDF cut the viewer is waiting on). `view`: a request of the view's own, "later" for one
   *  that it can do without at first. These leave one slot to a window that the address opens, and to any once the view is up: with the positions silent they held
   *  all six, and a window stood empty for a minute. `url`: what fn asks for. One for CDAWeb begins only when a request to it may leave (turn): until then it
   *  holds no slot, and those for other archives go before it. */
  let viewing = 0, spare = q.get("solo") || q.get("open") ? 1 : 0;   // viewing: the view's among the active
  openBy.then(() => { spare = 1; });
  let batch = 0, asked = 0, windowsTurn = false;            // batch: what is asked for at the same moment, which stays in its order
  async function slot(fn, first, view = false, url = "") {
    await relay;
    return new Promise((res, rej) => {
      const cda = hostOf(url) === "CDAWeb", now = Date.now(); if (Math.abs(now - asked) > 50) batch++; asked = now;
      const run = () => {
        active++; viewing += !!view;
        if (cda) { coming++; setTimeout(() => { coming--; next(); }, 0); }   // (it is at turn() by then, or waits for something else)
        fn().then(res, rej).finally(() => { active--; viewing -= !!view; next(); });
      };
      queue.push({ run, view, cda, first, batch, who: cda ? "CDAWeb" : "", at: now }); next();
    });
  }
  // CDAWeb is sent STARTS requests in any second and no more, whoever asks: a window, the view, the ground magnetometers; also those asked again, what follows an
  // answer, and the file that its subset service has made. Answers that this browser has kept do not count. (Until 2026-12-27 up to eleven left in one second.)
  const STARTS = 3, STARTS_IN = 1000, LOW_FOR = 2000;       // LOW_FOR: how long a request in the background lets the others go before it
  const sent = [], line = [];                               // when the last ones left; those that wait to leave
  let coming = 0, tick = 0;                                 // coming: slots given this instant to a request that is not in the line yet
  /** How many may leave now. (A clock that was set back does not stop them, and those of a page that is left end by themselves.) */
  const room = () => { const now = Date.now(); while (sent.length && !(now >= sent[0] && now - sent[0] < STARTS_IN)) sent.shift(); return visit.signal.aborted ? Infinity : STARTS - sent.length; };
  /** Resolves when a request to CDAWeb may leave, and rejects where `sig` ends before. `low`: in the background. */
  const turn = (sig = null, { view = false, low = false } = {}) => new Promise((res, rej) => {
    const end = () => { const k = line.indexOf(x); if (k >= 0) line.splice(k, 1); rej(new DOMException("cancelled", "AbortError")); };
    const x = { view, low, at: Date.now(), go: () => { line.splice(line.indexOf(x), 1); if (sig) sig.removeEventListener("abort", end); sent.push(Date.now()); res(); } };
    if (sig && sig.aborted) { end(); return; }
    if (sig) sig.addEventListener("abort", end, { once: true });
    line.push(x); next();
  });
  /** The next of the queue: the view's first requests in turn with what a window waits for (the latest first), then the view's later ones, then the rest. -1: none may begin. */
  function pick() {
    const free = room() > coming, may = (x) => (!x.view || viewing < MAXQ - spare) && (!x.cda || free), at = (f) => queue.findIndex(x => may(x) && f(x));
    const late = Math.max(0, ...queue.map(x => (!x.view && x.first && may(x) ? x.batch : 0))), v = at(x => x.view && x.view !== "later"), w = at(x => !x.view && x.first && x.batch === late);
    if (v >= 0 && w >= 0) { windowsTurn = !windowsTurn; return windowsTurn ? v : w; }
    return [v, w, at(x => x.view), at(() => true)].find(k => k >= 0) ?? -1;
  }
  /** Lets go all that may: the line, then the queue, then what is in the background. */
  function next() {
    for (let x; room() > 0 && (x = line.find(y => y.view) || line.find(y => !y.low || Date.now() - y.at >= LOW_FOR));) x.go();
    for (let k; active < MAXQ && (k = pick()) >= 0;) queue.splice(k, 1)[0].run();
    while (line.length && room() > coming) line[0].go();
    clearTimeout(tick);
    if (room() <= 0 && (line.length || queue.some(x => x.cda))) tick = setTimeout(next, Math.min(STARTS_IN, Math.max(1, sent[0] + STARTS_IN - Date.now())));
  }
  /** What the view needs from an archive (`who`: "cda" for CDAWeb, "ssc" for SSCWeb; `view` as slot()'s). `ask` is given { view, signal, add } to pass on to hapi() or ssc().
   *  The request is dropped, and the view says what is missing, once that archive has been silent for SILENT from the start, or for STALLED after its last
   *  answer or bytes: long enough for a request it sits on to be asked again. (On 2026-12-21, and again on the 25th, CDAWeb took every request and
   *  answered none.) */
  const SILENT = 20e3, STALLED = 60e3;
  let patience = SILENT;                                    // (what is asked for a second time has STALLED for its first word: an archive that takes 25 s for each answer is still used)
  const heard = { cda: 0, ssc: 0 };                         // when each last sent anything
  const hanging = new Set();                                // for "Ask again": each gives up its request where that has had no word for HANGS (the link is not there while all is awaited, so no click follows on another)
  const HANGS = 5e3;
  function opening(ask, who = "cda", view = true) {
    return new Promise((res, rej) => {
      const ac = new AbortController(), from = Date.now(); views.add(ac.signal);
      let timer = 0, word = from;
      const end = () => { ac.abort(); rej(new Error(`${who === "ssc" ? "SSCWeb" : "CDAWeb"} does not answer`)); }, drop = () => { if (Date.now() - word > HANGS) end(); };
      const look = () => {
        const left = (heard[who] ? Math.max(from, heard[who]) + STALLED : from + patience) - Date.now();
        if (left > 0) timer = setTimeout(look, left); else end();
      };
      look(); hanging.add(drop);
      ask({ view, signal: ac.signal, add: () => { heard[who] = word = Date.now(); } }).then(res, rej).finally(() => { clearTimeout(timer); hanging.delete(drop); });
    });
  }
  /** fetch, retried three times (1.5, 3, 6 s apart; `tries` in all) on a network error, a 5xx/429 answer, or nothing new
   *  within `wait` ms: no answer (CDAWeb sometimes sits on a request under load, then answers a retry in seconds), or no
   *  further byte of one. A refusal that names its own time (Retry-After) is not asked again before it, and not at all by the same call where that is more than NAMED
   *  away. The wait begins again with each piece, so a slow line has the time it needs. A request to CDAWeb leaves when it may
   *  (turn), and its wait begins then; left(): told of it. */
  async function get(url, init, wait = 45000, onBytes = null, tries = 4, left = null) {
    const stop = new AbortController(), end = () => stop.abort(), by = [visit.signal, init && init.signal].filter(Boolean);   // the page is left, or the caller's own cancel: at once, and no retry after it
    for (const x of by) if (x.aborted) end(); else x.addEventListener("abort", end);
    const me = { who: hostOf(url), at: Date.now(), left, view: !!(init && init.signal && views.has(init.signal)) }, short = isShut(me.who);
    if (short && Date.now() - (mute.get(me.who) ?? -Infinity) < REST) throw new Error(`${me.who} does not answer`);
    going++; if (me.who) waiting.add(me);
    try { return await tried(url, init, wait, onBytes, short ? 1 : tries, stop.signal, me, short); }
    catch (e) {
      if (me.who && !stop.signal.aborted && !(word.get(me.who) >= me.at)) {
        shut.set(me.who, Date.now()); if (short && Date.now() - me.at >= ONCE) mute.set(me.who, Date.now());
        if (Date.now() - me.at > WHOLE) for (const x of waiting) if (x !== me && x.who === me.who && !x.view && x.drop) x.drop();   // (it told nobody anything in all that time; the view's have a limit of their own: opening)
      }
      throw e;
    }
    finally { going--; waiting.delete(me); for (const x of by) x.removeEventListener("abort", end); }
  }
  // An archive that sends no word to anyone through a whole try of a request (WHOLE) and a shorter second one (NEXT) does not answer: that request gives up, and
  // so do the others that wait for it. An archive that sits on a request answers the next in seconds, so the second try need not be long. After that it is asked
  // once, for ONCE, by those that come later, and where it is silent then too, not at all for REST. All this holds until it says something, or the reader asks
  // again, or SHUT_FOR has passed. (With CDAWeb silent a window waited its three minutes. It asks for one data set in place of another, so THEMIS's stood empty
  // for 19.) ESA's archive packs a file for each question: its second try is whole.
  const WHOLE = 45e3, NEXT = 20e3, ONCE = 10e3, REST = 30e3, NAMED = 30e3, SHUT_FOR = 120e3, shut = new Map(), mute = new Map(), trust = () => { shut.clear(); mute.clear(); }, isShut = (who) => Date.now() - (shut.get(who) ?? -Infinity) < SHUT_FOR;
  // Which archives have not said a word yet to what was asked of them: a window's loading card says so (hso.js fetchCard).
  const HOSTS = { "cdaweb.gsfc.nasa.gov": "CDAWeb", "sscweb.gsfc.nasa.gov": "SSCWeb", "csa.esac.esa.int": "ESA", "lasp.colorado.edu": "LASP", "services.swpc.noaa.gov": "NOAA SWPC", "www.ncei.noaa.gov": "NOAA/NCEI", "amda.irap.omp.eu": "CDPP/AMDA" };
  const waiting = new Set(), word = new Map(), views = new WeakSet();   // the requests on their way; when each archive last sent anything; the signals of the view's own requests
  const hostOf = (url) => (url.startsWith(HAPI) ? "CDAWeb" : url.startsWith(SSC) ? "SSCWeb" : HOSTS[(/^https:\/\/([^/]+)/.exec(url) || [])[1]]);   // (the relay's answers are the archives')
  /** The archives that a window asked something of since `from` (ms), and that have sent nothing for `ms`. (Also one that does not answer, whose next request is still in the queue.) */
  const silentOnes = (ms, from = 0) => [...new Set([...waiting, ...queue.filter(x => x.cda && isShut(x.who))].filter(x => !x.view && x.at >= from && (isShut(x.who) || Date.now() - Math.max(x.at, word.get(x.who) || 0) >= ms)).map(x => x.who))];
  async function tried(url, init, wait, onBytes, tries, stop, me, once = false) {
    const heardOf = () => word.get(me.who) >= me.at;
    let whole = me.who === "CDAWeb" && !word.has(me.who) ? Math.min(wait, WHOLE) : wait, quiet = 0;   // (its subset service has longer, but not before CDAWeb has said anything); quiet: tries that heard nothing from it
    for (let k = 0; ; k++) {
      if (stop.aborted) throw new DOMException("cancelled", "AbortError");
      const ac = new AbortController(); me.drop = () => ac.abort();
      let timer = 0, spent = false;
      const late = (ms = wait) => { clearTimeout(timer); timer = setTimeout(() => { spent = true; ac.abort(); }, ms); };
      stop.addEventListener("abort", () => ac.abort(), { once: true });
      try {
        if (me.who === "CDAWeb") { await turn(ac.signal, me); if (!k) me.at = Date.now(); }
        if (me.left) me.left();
        late(once ? Math.min(ONCE, wait) : quiet && me.who !== "ESA" ? Math.min(NEXT, whole) : whole);
        const r = await fetch(url, Object.assign({}, init, { signal: ac.signal }));
        const came = () => { const who = url.startsWith(HAPI) ? "cda" : url.startsWith(SSC) ? "ssc" : "", at = Date.now(); if (who) heard[who] = at; word.set(me.who, at); shut.delete(me.who); mute.delete(me.who); whole = wait; late(); };
        came();
        if (r.ok && r.body) {                               // read in pieces: each begins the wait again, and a progress bar can follow them
          const rd = r.body.getReader(), parts = [];
          let n = 0;
          for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; came(); if (onBytes) onBytes(value.length); }
          const body = new Uint8Array(n); let o = 0; for (const p of parts) { body.set(p, o); o += p.length; }
          clearTimeout(timer);
          return new Response(n ? body : null, { status: r.status, headers: r.headers });   // (a 204 takes no body, not even an empty one)
        }
        if (r.ok) { const body = await r.arrayBuffer(); clearTimeout(timer); return new Response(body.byteLength ? body : null, { status: r.status, headers: r.headers }); }
        clearTimeout(timer);
        const named = window.NowRules ? window.NowRules.retryAfter(r.headers, Date.now()) : 0;
        if ((r.status >= 500 || r.status === 429) && k < tries - 1 && named <= NAMED) { await pause(Math.max(1500 * 2 ** k, named), stop); continue; }
        return r;
      } catch (e) {
        clearTimeout(timer);
        if (spent && me.who && !heardOf()) quiet++; else quiet = 0;
        if (k >= tries - 1 || quiet >= 2 || stop.aborted || isShut(me.who)) throw e;
        await pause(1500 * 2 ** k, stop); if (isShut(me.who)) throw e;
      }
    }
  }

  // ───────────────────────── kept between visits (Cache Storage) ─────────────────────────
  // The archives send no cache headers, so a reload, a window opened in its own tab or a shared link fetched everything
  // again. A moment more than 45 days old is settled data: its answers are kept in this browser for a week (400 MB at
  // most, the oldest dropped first), keyed by the request. Nothing is kept for recent moments, whose files still change.
  const KEEP_MS = 7 * 864e5, KEEP_MAX = 400e6, KEEP_ITEM = 60e6;
  const KEPT_BY = 2000;                                     // a browser whose own store does not answer by then: from the archive
  let keptBytes = 0, deaf = false;                          // deaf: the store did not answer, and is not asked again in this visit
  // Where the browser keeps nothing (a moment of the last 45 days, a private window, a full disk), the page holds what came whole for as long as it is
  // open. A window that is asked for again asks for what it lacks, and a refusal takes away nothing that was drawn. Past HELD_MAX the oldest go first.
  const HELD_MAX = 200e6, held = new Map();                 // request → bytes
  let heldBytes = 0;
  function hold(key, b) {
    if (NOW || /MMS\d_FPI[^&]*-DIST&/.test(key)) return;    // (the present's answers grow: records(). MMS's distributions have a store of their own)
    if (held.has(key)) heldBytes -= held.get(key).length;
    held.delete(key); held.set(key, b); heldBytes += b.length;
    for (const [k, v] of held) { if (heldBytes <= HELD_MAX) break; held.delete(k); heldBytes -= v.length; }
  }
  const unhold = (key, b) => { if (held.get(key) === b) { held.delete(key); heldBytes -= b.length; } };
  const store = (async () => {
    try { return AT < Date.now() - 45 * 864e5 && window.caches ? await inTime(caches.open("helios-live-v1"), KEPT_BY) : null; } catch (e) { return null; }
  })();
  /** The bytes behind `key` (a request URL): this browser's copy when it has a fresh one, else make()'s — kept when
   *  keep(bytes) says they are an answer and not a server's apology. `again`: asked for whatever this browser has.
   *  onCopy(ms) hears when a copy that is used was fetched.
   *  `end`(bytes) → { u8, short }, for an answer in records (toEnd): the bytes with what was missing at their end, and `short` where some still is.
   *  A short answer is used and not kept. A copy without the x-whole mark is from before answers were looked at for their end, and may have broken
   *  off: it is looked at now, and thrown away if it cannot be made whole. */
  async function kept(key, make, keep = (b) => b.length > 0, again = false, onCopy = null, end = null) {
    const c = await store, LATE = {}, own = !again && !onCopy && held.get(key);   // (onCopy: a feed whose reader looks after its age)
    if (own) { hold(key, own); return own; }
    let b = null, at = 0;
    if (c && !again && !deaf) try {
      let hit = await inTime(c.match(key), KEPT_BY, LATE);
      if (hit === LATE) { deaf = true; hit = null; }
      const when = hit ? +hit.headers.get("x-kept") : 0;
      if (hit && Date.now() - when < KEEP_MS) {
        b = new Uint8Array(await hit.arrayBuffer());
        if (onCopy) onCopy(when);
        const whole = hit.headers.get("x-whole") || (!end && await keep(b));
        if (whole || end) { keptBytes += b.length; emit(); }
        if (whole) return b;
        if (end) at = when; else { b = null; c.delete(key).catch(() => {}); }
      }
    } catch (e) { b = null; at = 0; /* fetched instead */ }
    const copy = !!b;
    if (!copy) { b = await make(); at = Date.now(); }
    let short = false;
    if (end && b) { const r = await end(b); b = r.u8; short = !!r.short; }
    const whole = b && !short && (c || !onCopy) && await keep(b);
    if (c && !deaf && whole && b.length <= KEEP_ITEM) {
      if (!onCopy) hold(key, b);                             // (until it is written: a store can be full, or never say)
      c.put(key, new Response(b, { headers: { "x-kept": String(at), "x-len": String(b.length), "x-whole": "1" } })).then(() => { if (!onCopy) unhold(key, b); }, () => {});
    }
    else if (whole) hold(key, b); else if (c && copy) c.delete(key).catch(() => {});
    return b;
  }
  store.then((c) => {                                       // housekeeping, once the page is idle
    if (!c) return;
    (window.requestIdleCallback || setTimeout)(async () => {
      try {
        const rows = [];
        for (const req of await c.keys()) { const r = await c.match(req); if (r) rows.push([req, +r.headers.get("x-kept") || 0, +r.headers.get("x-len") || 0]); }
        rows.sort((p, q2) => q2[1] - p[1]);                    // newest first
        let total = 0;
        for (const [req, at, len] of rows) { total += len; if (Date.now() - at > KEEP_MS || total > KEEP_MAX) await c.delete(req); }
      } catch (e) { /* next visit */ }
    }, { timeout: 20000 });
  });
  const bodyOf = async (r) => new Uint8Array(await r.arrayBuffer());
  const textOf = (b) => new TextDecoder().decode(b);
  /** A gzip stream inflated, refused past `cap` bytes (a decompression bomb from a server must not take the tab). */
  async function gunzip(buf, cap = 600e6) {
    const rd = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip")).getReader(), parts = [];
    let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > cap) { rd.cancel(); throw new Error("inflates past the limit"); } parts.push(value); }
    const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  // ───────────────────────── an answer that broke off ─────────────────────────
  // CDAWeb can end an answer early and still send it as a whole one: status 200, no error, and in its CSV and binary answers neither a length nor a
  // mark at the end that would tell. (Seen in December 2026 for 2024-05-11 14:41: 2,032 kB in place of 2,501 kB. MMS1 had 1,005 of its 1,290
  // positions, the formation stopped halfway, and nothing said so. The next load was whole.) So the end of each is looked at as it comes:
  //   - It stops inside a record. Every CSV row ends with a line end, and a binary record has one length: this answer broke off.
  //   - Its last record is as near the end asked for as the records are to each other: it is whole.
  //   - It stops at a record's end, before that. A gap in the data looks the same, so what follows the last record is asked for, and only that.
  //     Nothing there: the data end there. Something there: it is joined on, and its end is looked at in turn.
  // On 22 windows from 2004 to 2026 (342 such requests, 2026-12-25) this asked 3 times more. An answer still short after MORE_ASKS further requests is
  // drawn as far as it goes. It is not kept, and the window, the view and a saved file say what is missing (shortNote).
  const MORE_ASKS = 4, NEAR_ROWS = 60, STEPS_LEFT = 1.1;
  const cuts = new Map();                                   // request → { id, from, to (ms), a, b (ms), sure, lost, view, host, win (a window's own) } or { say, view }
  const voids = new Map();                                  // data set and parameters → [[from, to, how long ago `from` was]] (ms): asked for on this visit, and empty
  // request → { u8, sure, last }: what came of it, to its last record (ms). Asked again, it goes on from there, so that a refusal takes nothing away. At the
  // present also { u8, last, whole }: the answer of last time, which is asked for in full again as the data grow
  const parts = new Map();
  const NOTHING = /1201|1405|no data/i;                     // HAPI's "no data in the interval", and its "time outside the data set": nothing is there either
  /** Whether bytes that are no records are whole: a status that reads, or a blank (true); one cut inside, or no byte at all (false). null: records. */
  function statusEnds(u8) {
    if (!u8.length) return false;
    const s = textOf(u8.subarray(0, 600)).trimStart();
    if (!s || s[0] === ",") return true;
    if (s[0] !== "{") return null;
    try { JSON.parse(textOf(u8)); return true; } catch (e) { return false; }
  }
  /** Where the records of a CSV answer end: { end: past the last whole row, t: the times (ms) of its last rows, the last first, at: their places }.
   *  seek(u8, ms): the place of the first row at ms or later, or −1. */
  const CSV = {
    ends(u8) {
      const end = u8.lastIndexOf(10) + 1, t = [], at = [];
      for (let e = end; e > 0 && t.length <= NEAR_ROWS;) {
        const s = e > 1 ? u8.lastIndexOf(10, e - 2) + 1 : 0, ms = CSV.time(u8, s, e);
        if (isFinite(ms)) { t.push(ms); at.push(s); }
        e = s;
      }
      return { end, t, at };
    },
    time: (u8, s, e) => hapiTime(textOf(u8.subarray(s, Math.min(e, s + 40))).split(",")[0]),
    seek(u8, ms) {
      for (let s = 0; s < u8.length;) { const n = u8.indexOf(10, s); if (n < 0) return -1; if (CSV.time(u8, s, n) >= ms) return s; s = n + 1; }
      return -1;
    },
  };
  /** The same for HAPI's binary answers, whose records are a time (through its "Z") and `size` bytes. */
  const binary = (size) => ({
    ends(u8) {
      const tl = u8.subarray(0, 40).indexOf(90) + 1, rec = tl + size, end = tl ? Math.floor(u8.length / rec) * rec : 0, t = [], at = [];
      for (let s = end - rec; s >= 0 && t.length <= NEAR_ROWS; s -= rec) {
        if (u8[s + tl - 1] !== 90) throw new Error(`the records are not the ${rec} bytes the layout gives`);
        t.push(binTime(u8, s, tl)); at.push(s);
      }
      return { end, t, at };
    },
    seek(u8, ms) {
      const tl = u8.subarray(0, 40).indexOf(90) + 1, rec = tl + size;
      for (let s = 0; tl && s + rec <= u8.length; s += rec) if (binTime(u8, s, tl) >= ms) return s;
      return -1;
    },
  });
  /** Whether the last record (t: the last ones' times, the last first) is as near `b` as the records are to each other. */
  function atEnd(t, b) {
    const d = [];
    for (let i = 1; i < t.length; i++) if (t[i - 1] > t[i]) d.push(t[i - 1] - t[i]);
    d.sort((p, q2) => p - q2);
    return t[0] >= b || b - t[0] <= STEPS_LEFT * d[d.length >> 1];
  }
  /** Sets down what did not come of a request (o, as toEnd's): all from `from` (ms) on. The time that is still to come is not missing. */
  function missing(o, from, sure, lost = false) {
    const [a, b] = [o.a, o.b].map(ms => Math.floor(ms / 1000) * 1000);
    const cut = { id: o.id.replace(/@\d+$/, ""), host: o.host, from, to: Math.min(b, Date.now()), a, b, sure, lost, view: !!(o.P && o.P.view) };
    cuts.set(o.url, cut); emit();
    if (o.P && o.P.cut) o.P.cut(cut);
    return cut;
  }
  /** An answer in records, to the end of what the archive has. o: { id, host, url, key (data set and parameters), a, b (ms, as asked), format (CSV or
   *  binary(n)), follow(ms) → the address of the same request from that time on, blank: the archive says "no data" without a byte, P }. Returns
   *  { u8, short }: null for a whole answer, else [its cut]. */
  async function toEnd(u8, o, broke = false) {
    const a = Math.floor(o.a / 1000) * 1000, b = Math.floor(o.b / 1000) * 1000, sig = o.P && o.P.signal;   // the address has whole seconds
    const whole = () => ({ u8, short: null }), ends = (x) => (o.blank && !x.length) || statusEnds(x);
    const view = (o.P && o.P.view) || false, [wait, tries] = o.wait > 60000 ? [20e3, 2] : [10e3, 1];   // (what there is waits for it: once, for 10 s. A distribution takes CDAWeb long to cut)
    for (let n = 0; ; n++) {                                // (broke: half a record was seen after the last one, so there is more)
      const st = ends(u8);
      if (st) return whole();
      const E = st === null ? o.format.ends(u8) : { end: 0, t: [], at: [] }, last = E.t[0];
      if (E.end < u8.length || st === false) { broke = true; u8 = u8.subarray(0, E.end); }   // half a record is no record: 12.34 can end as 12.3
      if (!broke) {
        // (one record from before is how CDAWeb answers an empty interval. LASP sends a heading and a blank line, whose time reads as long ago. A heading
        // alone may be a cut answer: it is asked for once more)
        if (E.t.length ? atEnd(E.t, b) || (E.t.length === 1 && last < a) : n) return whole();
        // (this visit has asked for what follows this moment, or an earlier one, and there was nothing. The present's data have grown since: there it
        // counts where they are no further behind the clock than they were)
        if ((voids.get(o.key) || []).some(([v0, v1, ago]) => v0 <= last && v1 >= b && (!NOW || last === v0 || Date.now() - last <= ago + 60e3))) return whole();
      }
      // (an answer without one record is an archive in trouble: the view leaves it for its next round, a minute on, and a window asks once more)
      const most = E.t.length ? MORE_ASKS : view ? 0 : 1;
      let more = null, said = false;
      if (n < MORE_ASKS && E.t.length && o.P && o.P.part) o.P.part(u8);   // the view draws what there is meanwhile
      if (n < most) try {
        more = await slot(async () => {
          const r = await get(E.t.length ? o.follow(last) : o.url, sig ? { signal: sig } : undefined, wait, o.P && o.P.add, tries), body = await bodyOf(r);
          if (!r.ok && !NOTHING.test(textOf(body.subarray(0, 600)))) throw new Error(`HTTP ${r.status}`);
          bytes += body.length; emit();
          return body;
        }, true, view, o.url);
        said = true;
      } catch (e) { if (sig && sig.aborted) throw e; console.warn(`${o.id}: what follows ${iso(last ?? a)} did not come`, e.message || e); }
      const end = said && ends(more), refused = end && !NOTHING.test(textOf(more.subarray(0, 600))) && textOf(more.subarray(0, 600)).trim();
      if (!said || refused) {
        return { u8, short: [missing(o, last ?? a, broke)] };
      }
      if (!E.t.length) { u8 = more; broke = false; continue; }   // not one whole record had come: the whole request again
      const M = end === null ? o.format.ends(more) : { end: 0, t: [] }, from = M.t.length ? o.format.seek(more, last) : -1;
      if (from >= 0 && M.t[0] > last) {                       // the records from the last one's time on, in place of those the head has there
        let k = 0; while (E.t[k + 1] === last) k++;
        const head = u8.subarray(0, E.at[k]), tail = more.subarray(from);
        u8 = new Uint8Array(head.length + tail.length); u8.set(head); u8.set(tail, head.length);
        broke = false;
      } else if (!broke && (end || (end === null && M.end === more.length))) {   // both end alike: the data end there
        if (!voids.has(o.key)) voids.set(o.key, []);
        voids.get(o.key).push([last, b, Date.now() - last]);
        return whole();
      } else if (M.t[0] === last && M.end < more.length) broke = true;
      // (otherwise this one broke off before it said anything new: asked for again)
    }
  }
  /** One request for records: this browser's copy or the archive's answer, to its end. o as toEnd's, and: wait (ms), first (to the front of the
   *  queue), keep, bad(response) → null, or it throws. Returns { u8 (null: the archive has nothing under this address), short }. */
  async function records(o) {
    let short = null, u8, came = false;                     // came: the archive answered, or this visit has some of it
    const part = parts.get(o.url), last = part && part.whole ? part : null, on = last ? null : part, view = (o.P && o.P.view) || false, off = () => o.P && o.P.signal && o.P.signal.aborted;
    try { u8 = await kept(o.url, on ? async () => on.u8 : () => slot(async () => {
      const r = await get(o.url, o.P && o.P.signal ? { signal: o.P.signal } : undefined, o.wait || 45000, o.P && o.P.add);   // P: progress, and a cancel
      if (!r.ok) {
        if (o.bad) return o.bad(r);
        const text = r.status === 400 ? await r.text().catch(() => "") : "";
        if (r.status === 404 || NOTHING.test(text)) return null;
        throw turnedDown(o.id, r.status, text);
      }
      const body = await bodyOf(r); bytes += body.length; emit();
      if (isError(body)) throw new Error(`${o.id}: an error in place of data: ${textOf(body.subarray(0, 200)).replace(/\s+/g, " ")}`);
      came = true;
      return body;
    }, o.first, view, o.url), o.keep || hapiKeep, false, null, async (b) => {
      const r = await toEnd(b, o, !!on && b === on.u8 && on.sure); short = r.short;
      if (short && last && last.last > short[0].from) { short[0].from = last.last; return { u8: last.u8, short }; }   // (it went further last time)
      const t = NOW && !short && !((o.blank && !r.u8.length) || statusEnds(r.u8)) ? o.format.ends(r.u8).t[0] : undefined;
      if (short && (r.u8.length || !(o.blank || view))) parts.set(o.url, { u8: r.u8, sure: short[0].sure, last: short[0].from });
      else if (t !== undefined) parts.set(o.url, { u8: r.u8, last: t, whole: true }); else parts.delete(o.url);
      return r;
    });
      if (!short && cuts.has(o.url)) { cuts.delete(o.url); emit(); }   // (it has come since)
    } catch (e) {
      if (came || on || off() || e instanceof MovedPart || e.told) throw e;
      if (!last) { if (!view) e.cuts = [missing(o, o.a, true, true)]; throw e; }   // (the view has words of its own for what it does without)
      console.warn(`${o.id}: as it came last time`, e.message || e);   // the present, refused: drawn as far as it went, which the window says
      u8 = last.u8; short = [missing(o, last.last, true, true)];
    }
    return { u8, short };
  }
  /** An archive that turns a request down says why, in HAPI's words: a time outside the data set, a name it has not. That is an answer (`told`), and
   *  nothing is missing. */
  const turnedDown = (id, status, text) => Object.assign(new Error(`${id}: HTTP ${status}`), { told: status === 404 || /\b14\d\d\b/.test(text) });
  /** A web page, or a HAPI status that is neither "no data" nor such a word, in place of the records. */
  const isError = (u8) => { const head = textOf(u8.subarray(0, 600)); return u8[0] === 60 || (u8[0] === 123 && statusEnds(u8) === true && !NOTHING.test(head) && !/"code":\s*14\d\d/.test(head)); };
  /** For a reader that goes on without a set that was refused: `none` in its place, with what is missing (`short`). */
  const orNone = (none) => (e) => (e && e.cuts ? withShort(Array.isArray(none) ? [] : { ...none }, e.cuts) : none);
  /** Where another data set is drawn in place of one that did not come, the note says so after it. */
  const inPlace = (r, said) => { if (r && r.short) for (const c of r.short) c.instead = said; };
  const stood = new Map();                                  // the stand-ins drawn on this visit: id → their last record (s after T0)
  /** What is drawn of a data set: `own`, read from its answer r, or another()'s where that has nothing (said: the note's words for it). An answer that
   *  broke off is drawn as far as it goes. It does not take the place of a stand-in that went further when the window was asked for before. */
  async function orElse(r, own, said, another, id = said) {
    const end = (x) => { const t = x && (x.t || x); return t && t.length ? [].concat(t[t.length - 1])[0] : -Infinity; }, was = stood.get(id) ?? -Infinity;
    if (end(own) > -Infinity && !(r.short && end(own) < was)) { if (!r.short) stood.delete(id); return own; }
    const other = await another();
    if (!(end(other) > end(own))) return own;
    stood.set(id, end(other)); inPlace(r, said);
    return other;
  }
  /** make()'s bytes, for an answer that says itself whether it is whole (JSON, gzip, a CDF): asked for once more where whole(bytes) says no, and an
   *  error where it says no again. null passes. */
  class BrokenOff extends Error {}
  async function wholeOf(what, make, whole) {
    for (let k = 0; ; k++) {
      const b = await make();
      if (!b || await whole(b)) return b;
      if (k) throw new BrokenOff(`${what}: the answer broke off`);
    }
  }
  const read_ = new WeakMap();                              // (what an answer reads as: asked for by its check, its keeper and its reader)
  const jsonOf = (b) => { if (!read_.has(b)) read_.set(b, JSON.parse(textOf(b))); return read_.get(b); };
  const reads = (b) => { try { jsonOf(b); return true; } catch (e) { return false; } };
  /** Nothing is drawn from this short answer: what it lacks is not missing anywhere. */
  const HRO_INSTEAD = "OMNI_HRO_1MIN is drawn in place of OMNI_HRO2_1MIN.";   // said after what is missing (a cut's `instead`)
  function letGo(short) { for (const [k, c] of cuts) if (short.includes(c)) cuts.delete(k); emit(); }
  /** For a tool that needs all of what it asks for (LMN, the formation, a distribution): a short answer is an error to it. */
  const allOf = (p) => p.then((r) => {
    if (!r || !r.short) return r;
    letGo(r.short);
    throw Object.assign(new BrokenOff(`${r.short[0].host}'s answer for ${r.short[0].id} broke off`), { refused: r.short[0].lost });
  }, (e) => { if (e && e.cuts) letGo(e.cuts); throw e; });
  /** A part of a window whose request failed for good, for a reader that goes on without it: said with the short ones. */
  function lost(id, a, b, e, host = "CDAWeb") {
    console.warn(id, e.message || e);
    cuts.set(`${id}|${a}`, { id, host, from: a, to: Math.min(b, Date.now()), a, b, sure: true, lost: true, view: false }); emit();
    return null;
  }

  // ── what is said of them ──
  /** Which data sets a data window draws: its spacecraft's. (OMNI's window and the indices' read the same ones, over hours and over days.) */
  const L_OF = (k) => k.slice(-1).toUpperCase();
  const DRAWS = [[/^[1-4]$/, (k) => `MMS${k}_`], [/^th[a-e]$/, (k) => `TH${L_OF(k)}_`], [/^c[1-4]$/, (k) => `C${L_OF(k)}_`], [/^rbsp[ab]$/, (k) => `RBSP-?${L_OF(k)}_`],
    [/^ts[12]$/, (k) => `TS${L_OF(k)}_`], [/^g\d\d$/, (k) => `noaa_goes${k.slice(1)}_|${k === "g18" ? "goess" : "goesp"}_`], [/^(omni|idx)$/, () => "OMNI"], [/^ace$/, () => "AC_"], [/^wind$/, () => "WI_"],
    [/^dscovr$/, () => "DSCOVR_|[fm]1m_dscovr"], [/^solar1$/, () => ".*solar1"], [/^imap$/, () => "IMAP_"], [/^maven$/, () => "MVN_"], [/^sta$/, () => "STA_"], [/^arase$/, () => "ERG_"],
    [/^geotail$/, () => "GE_"], [/^psp$/, () => "PSP_"], [/^solo$/, () => "SOLO_|solo-"], [/^messenger$/, () => "mes"]];
  function cutsOf(key) {
    const all = [...cuts.entries()];
    if (key === undefined) return all;
    if (key === "view") return all.filter(([, c]) => c.view);
    const row = DRAWS.find(([re]) => re.test(String(key))), re = row && new RegExp(`^(${row[1](String(key))})`);
    return all.filter(([, c]) => !c.view && (c.win ? c.win === key : re && re.test(c.id)) && (key === "omni" ? c.b - c.a < 864e5 : key === "idx" ? c.b - c.a >= 864e5 : true));
  }
  /** What did not come of a window's data (key: its craft), of the view's ("view") or of all (no key), in one sentence for each way it can be; "" when
   *  nothing is missing. from, to (ms): of that span only. */
  function shortNote(key, from = -Infinity, to = Infinity) {
    const list = cutsOf(key).map(([, c]) => c).filter(c => c.say || (c.to > c.from && c.to > from && c.from < to)), out = [...new Set(list.map(c => c.say).filter(Boolean))];
    const day = iso(AT).slice(0, 10), hm = (ms, s) => { const x = iso(ms); return `${x.slice(0, 10) === day ? "" : `${x.slice(0, 10)} `}${x.slice(11, s ? 19 : 16)}`; };
    const span = (c) => { const s = c.to - c.from < 600e3; return `from ${hm(c.from, s)} to ${hm(c.to, s)}`; };
    const WAYS = [[(c) => c.lost, (h, id, sp) => `${id} data ${sp} UT did not load: ${h} did not deliver them.`, (h, all) => `Some data did not load because ${h} did not deliver them: ${all}.`],
                  [(c) => c.sure && !c.lost, (h, id, sp) => `${id} data ${sp} UT did not load: ${h}'s answer broke off.`, (h, all) => `Some data did not load because ${h}'s answers broke off: ${all}.`],
                  [(c) => !c.sure, (h, id, sp) => `${h} did not say whether ${id} has data ${sp} UT.`, (h, all) => `${h} did not say whether there are data for ${all}.`]];
    for (const host of new Set(list.filter(c => !c.say).map(c => c.host))) for (const [is, one, more] of WAYS) {
      const by = new Map();                                  // data set → its spans, in order (the pieces of one request can lack more than one)
      for (const c of list.filter(c => !c.say && c.host === host && is(c)).sort((p, q2) => p.from - q2.from)) {
        const spans = by.get(c.id) || [], z = spans[spans.length - 1];   // (two parts of one data set can lack the same hours: one span)
        if (z && c.from <= z.to) z.to = Math.max(z.to, c.to); else spans.push({ from: c.from, to: c.to });
        by.set(c.id, spans);
      }
      const each = [...by].map(([id, spans]) => [id, spans.map(span).join(" and ")]);
      if (each.length) out.push(each.length === 1 ? one(host, ...each[0]) : more(host, each.map(([id, sp]) => `${id} ${sp} UT`).join(", ")));
    }
    return [...out, ...new Set(list.map(c => c.instead).filter(Boolean))].join(" ");
  }

  // ───────────────────────── HAPI ─────────────────────────
  /** "2015-10-16T11:00:00.024201612Z" → ms; HAPI's times carry up to nine decimals, which Date.parse refuses. */
  function hapiTime(s) {
    const ms = Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13) || 0, +s.slice(14, 16) || 0);
    const r = s.length > 17 ? parseFloat(s.slice(17).replace("Z", "")) : 0;
    return ms + (isFinite(r) ? r * 1000 : 0);
  }
  /** One HAPI request as CSV: the rows inside [a, b] (CDAWeb answers an empty interval with the nearest record), their
   *  times in seconds after T0, and each column after Time; fill values (|x| ≥ 1e30) become NaN. */
  const hapiKeep = (u8) => u8.length > 0 && u8[0] !== 44 && (u8[0] !== 123 || NOTHING.test(textOf(u8.subarray(0, 600))));   // data, or "no data": not an error
  // CDAWeb renumbers a dataset's `@N` parts now and then: by 2026-12-08 IMAP_IALIRT_L1_REALTIME's field had gone from @1 to
  // @2 and SWAPI from @2 to @3, and the old ids were answered with HAPI 1407. As Helios's HAPIBatcher.subdataset: a request
  // turned down that way looks for the part holding every variable it asked for (info on @0…@9, one at a time), the part
  // found is used for the rest of the visit, and a search that finds none is not repeated for 10 minutes.
  const PART_SEARCH_AGAIN_MS = 600e3;
  const movedTo = new Map(), partSearches = new Map();
  const partKey = (id, params) => `${id.slice(0, id.lastIndexOf("@"))}|${[...params].sort().join(",")}`;
  class MovedPart extends Error {}
  function partHolding(id, params) {
    const key = partKey(id, params), stem = id.slice(0, id.lastIndexOf("@"));
    const old = partSearches.get(key);
    if (old && !(old.none && Date.now() - old.at > PART_SEARCH_AGAIN_MS)) return old.p;
    const rec = { at: Date.now(), none: false, p: null };
    rec.p = (async () => {
      for (let n = 0; n <= 9; n++) {
        const cand = `${stem}@${n}`;
        if (cand === id) continue;
        const r = await get(`${HAPI}/info?id=${encodeURIComponent(cand)}`, undefined, 20000).catch(() => null);
        if (!r || !r.ok) continue;
        const names = new Set(((await r.json().catch(() => ({}))).parameters || []).map(p => p.name));
        if (params.every(p => names.has(p))) return cand;
      }
      rec.none = true;
      return null;
    })();
    partSearches.set(key, rec);
    return rec.p;
  }
  // ── where a record's time tag sits in what it averages (Helios's TimeTags.swift) ──
  // Every figure takes a sample's time to be the middle of its measurement, and most archives stamp it there. These data sets stamp the start:
  // seconds from the tag to the middle. hapi() and ncei() move them as they are read, once, for every reader. (What each was held against, and the
  // sets that were measured and left as they are: Helios's docs/ANALYSIS-PLAN.md, "Time tags".)
  //   Measured: WI_H1_SWE (35 to 46 s), DSCOVR_H1_FC (21 to 31 s; f1m_dscovr is NOAA's copy, with the same tags), AC_K0_MFI and AC_K0_SWE (134 to
  //   138 s), GE_K0_MGF (22 to 23 s), m1m_dscovr (30 and 31 s, against the 1-s field on 2017-09-07 and 2023-04-23).
  //   From the archive's description alone: STA_L1_HET.
  // GE_H0_CPI's records have two lengths: geotailIons() moves each by half of its own. Its velocity follows the field best 26 to 40 s after the tag where the
  // records are 48 s apart (2004-03-11, 2005-02-08, 3-s field) and 39 to 63 s where they are 99 s (2007-03-05, 2008-02-14, 2018-05-06).
  // AC_H0_SWE stays at its tag. Its file says "Time, beginning of interval" of the 64-s records, but the tag is about their middle: five shocks (1998 to 2023)
  // allow a middle from 1 s before to 20 s after it, and at 69 turns of the field on four days the velocity changes 3 s before it (half of them 8 s before
  // to 2 s after). On 2017-03-02 alone it is 11 s before (15 turns).
  // NOAA's real-time feed says nothing and stays as it is, as in Helios.
  const TO_MIDDLE = { WI_H1_SWE: 46, DSCOVR_H1_FC: 30, f1m_dscovr: 30, m1m_dscovr: 30, STA_L1_HET: 30, AC_K0_MFI: 135, AC_K0_SWE: 135, GE_K0_MGF: 23 };
  /** read(from, to), asked for the span whose records have their middles in [a, b], and the records at their middles. `moved` ([id, seconds]) goes with
   *  them onto the record set that is drawn from them, for a saved file to say it. */
  async function atMiddle(id, a, b, read) {
    const s = TO_MIDDLE[id] || 0;
    if (!s) return read(a, b);
    const r = await read(a - s * 1000, b - s * 1000);
    return { ...r, t: r.t.map(t => t + s), moved: [id, s] };   // (and r.short, where some of it did not come)
  }
  /** P.there: this data set is known to be there, so a 404 without one of HAPI's own codes says that the server failed, and not that there are no data. */
  function hapi(id, params, a, b, first, openEnd, P = null) { return atMiddle(id, a, b, (from, to) => hapiAtTags(id, params, from, to, first, openEnd, P)); }
  async function hapiAtTags(id, params, a, b, first, openEnd, P = null) {
    await relay;
    if (id.includes("@")) id = movedTo.get(partKey(id, params)) || id;
    const from = (t) => `${HAPI}/data?id=${encodeURIComponent(id)}&parameters=${params.join(",")}&time.min=${t}&time.max=${iso(b)}`;
    let got;
    try {
      got = await records({ id, host: "CDAWeb", url: from(iso(a)), key: `${id}|${params}`, a, b, format: CSV, follow: (ms) => from(isoMs(ms)), first, P, async bad(r) {
        const text = r.status === 400 || r.status === 404 ? await r.text().catch(() => "") : "";
        if (id.includes("@") && /\b140[67]\b/.test(text)) throw new MovedPart(id);
        if (r.status === 404 && P && P.there && !/\b1[24]\d\d\b/.test(text)) throw new Error(`${id}: HTTP 404`);
        if (r.status === 404 || NOTHING.test(text)) return null;
        throw turnedDown(id, r.status, text);
      } });
    } catch (e) {
      if (!(e instanceof MovedPart)) throw e;
      const part = await partHolding(id, params);
      if (!part) throw new Error(`${id}: CDAWeb no longer has ${params.join(", ")} under this id`);
      movedTo.set(partKey(id, params), part);
      return hapiAtTags(part, params, a, b, first, openEnd, P);
    }
    return withShort(parseCSV(id, got.u8 ? textOf(got.u8) : null, a, openEnd ? b - 1e-3 : b), got.short);
  }
  /** What was read, with the list of what did not come of it (toEnd's), for whoever draws it. */
  const withShort = (r, short) => (short ? Object.assign(r, { short }) : r);
  function parseCSV(id, text, a, b) {
    if (text === null) return { t: new Float64Array(0), cols: [], n: 0 };
    if (/^\s*[{,]/.test(text)) {                             // a HAPI status in place of data
      const m = /"message":\s*"([^"]+)"/.exec(text);
      if (NOTHING.test(text.slice(0, 600))) return { t: new Float64Array(0), cols: [], n: 0 };
      throw new Error(`${id}: ${m ? m[1] : "HAPI error"}`);
    }
    const lines = text.split("\n"), t = [], rows = [];
    for (const ln of lines) {
      if (!ln || ln[0] === "#") continue;
      const f = ln.split(","), ms = hapiTime(f[0]);
      if (ms < a || ms > b) continue;
      t.push(sec(ms)); rows.push(f);
    }
    const nc = rows.length ? rows[0].length - 1 : 0, cols = [];
    for (let c = 0; c < nc; c++) {
      const v = new Float64Array(rows.length);
      for (let i = 0; i < rows.length; i++) { const x = num(rows[i][c + 1]); v[i] = Math.abs(x) >= 1e30 || !isFinite(x) ? NaN : x; }
      cols.push(v);
    }
    return { t: Float64Array.from(t), cols, n: rows.length };
  }
  /** One request to CDPP/AMDA's HAPI server (keyless; it answers a web page directly), as CSV through the queue and the
   *  cache: hapi()'s { t, cols, n }. Name one parameter, or none for every column: naming two puts a comma in AMDA's
   *  Content-Disposition file name, and Chromium then refuses the whole reply (js/jupiter.js). */
  const AMDA_HAPI = "https://amda.irap.omp.eu/service/hapi";
  async function amda(id, param, a, b) {
    const from = (t) => `${AMDA_HAPI}/data?id=${encodeURIComponent(id)}${param ? `&parameters=${param}` : ""}&time.min=${iso(t)}&time.max=${iso(b)}`;
    const { u8, short } = await records({ id, host: "CDPP/AMDA", url: from(a), key: `${id}|${param}`, a, b, format: CSV, follow: from, wait: 60000 });
    return withShort(parseCSV(id, u8 ? textOf(u8) : null, a, b), short);
  }
  /** A long request cut into pieces fetched side by side, joined in order. One that fails for good, with nothing said of what is missing, ends the others: without it they are of no use. */
  async function hapiChunked(id, params, a, b, k, first, P = null) {
    // whole-second edges, each piece ending where the next begins (HAPI's time.max is exclusive and to the second here)
    const edge = (i) => (i === 0 ? Math.floor(a / 1000) * 1000 : i === k ? Math.ceil(b / 1000) * 1000 : Math.round((a + i * (b - a) / k) / 1000) * 1000);
    const ac = new AbortController(), stop = () => ac.abort(), sig = P && P.signal, Q = { ...P, signal: ac.signal };
    if (sig) { if (sig.aborted) stop(); else sig.addEventListener("abort", stop); }
    let dead = null;                                         // the first piece that failed for good
    const parts = await Promise.all(Array.from({ length: k }, (_, i) => hapi(id, params, edge(i), edge(i + 1), first, i < k - 1, Q)
      .catch((e) => { if (!e.cuts && !dead) { dead = e; stop(); } return { t: [], cols: [], n: 0, short: e.cuts, e }; })));
    if (sig) sig.removeEventListener("abort", stop);
    const bad = parts.filter(p => p.e);                      // a piece that was refused is missing from the rest, as one that broke off
    if (dead || bad.length === k) throw Object.assign(dead || bad[0].e, { cuts: bad.flatMap(p => p.short || []) });
    const n = parts.reduce((s, p) => s + p.n, 0), nc = Math.max(0, ...parts.map(p => p.cols.length)), t = new Float64Array(n);
    const cols = Array.from({ length: nc }, () => new Float64Array(n).fill(NaN));   // (a piece without a column is missing there, not 0)
    let o = 0;
    for (const p of parts) { t.set(p.t, o); p.cols.forEach((c, j) => cols[j].set(c, o)); o += p.n; }
    const short = parts.flatMap(p => p.short || []);
    return withShort({ t, cols, n }, short.length ? short : null);
  }
  const describes = (b) => reads(b) && Array.isArray((jsonOf(b) || {}).parameters);   // (an archive's error can come with status 200)
  /** A dataset's HAPI info for the named parameters (comma-separated): their bins, and the dataset's start and stop. */
  async function hapiInfo(id, params, first) {
    await relay;
    const url = `${HAPI}/info?id=${encodeURIComponent(id)}&parameters=${params}`;
    const u8 = await kept(url, () => wholeOf(`${id}'s description`, () => slot(async () => { const r = await get(url); return r.ok ? bodyOf(r) : null; }, first, false, url), describes), describes)
      .catch((e) => { if (e instanceof BrokenOff) return null; throw e; });
    return u8 ? jsonOf(u8) : null;
  }
  /** One parameter's bins (HAPI info), for spectra the server labels itself. */
  async function hapiBins(id, param, first) {
    const j = await hapiInfo(id, param, first);
    const p = j && (j.parameters || []).find(x => x.name === param);
    return p && p.bins && p.bins[0].centers;
  }
  /** The last day a dataset covers, "YYYY-MM-DD" (HAPI info's stopDate), or null. */
  const stopDay = (j) => (j && typeof j.stopDate === "string" && /^\d{4}-\d\d-\d\d/.test(j.stopDate) ? j.stopDate.slice(0, 10) : null);
  /** "2015-10-16T11:00:00.024201612Z" at byte o → ms, as hapiTime reads it, without a string for each record. */
  function binTime(u8, o, len) {
    const n = (i, w) => { let x = 0; for (let k = 0; k < w; k++) x = x * 10 + u8[o + i + k] - 48; return x; };
    let ms = Date.UTC(n(0, 4), n(5, 2) - 1, n(8, 2), n(11, 2), n(14, 2), n(17, 2));
    if (len > 21 && u8[o + 19] === 46) for (let i = 20, s = 100; i < len - 1; i++, s /= 10) ms += (u8[o + i] - 48) * s;
    return ms;
  }
  /** One HAPI request in its binary format: each record the ISO time, then its values little-endian, 8-byte doubles and
   *  4-byte integers. `layout` names each parameter's type and size in the DATASET's order ([["d", 3], ["i", 1]]); a list
   *  out of that order comes back as a short body starting ",". CDAWeb's CSV prints every value through its variable's
   *  CDF FORMAT (EMFISIS and FIELDS to three digits, TRACERS's ion flux as the letter "f"), where the binary carries the
   *  value itself. Returns hapi()'s { t, cols, n }, fill (|x| ≥ 1e30) as NaN; or, with each(ms, dataView, offset), hands
   *  over every record in [a, b] as it is read (TRACERS's flux, a thousand values a record, reduced on the way). */
  async function hapiBin(id, params, layout, a, b, each = null) {
    await relay;
    const size = layout.reduce((n, [k, m]) => n + m * (k === "i" ? 4 : 8), 0), to = Math.ceil(b / 1000) * 1000 + 1000;
    const from = (t) => `${HAPI}/data?id=${encodeURIComponent(id)}&parameters=${params.join(",")}&time.min=${t}&time.max=${iso(to)}&format=binary`;
    const { u8, short } = await records({ id, host: "CDAWeb", url: from(iso(a)), key: `${id}|${params}`, a, b: to, format: binary(size), follow: (ms) => from(isoMs(ms)), wait: 90000, first: true });
    const none = withShort({ t: new Float64Array(0), cols: [], n: 0 }, short);
    if (!u8 || !u8.length) return none;
    if (u8[0] === 123 || u8[0] === 44) {                       // "{": a HAPI status; ",": the parameters out of order
      const m = /"message":\s*"([^"]+)"/.exec(textOf(u8.subarray(0, 2000)));
      if (u8[0] === 123 && NOTHING.test(textOf(u8.subarray(0, 600)))) return none;
      throw new Error(`${id}: ${m ? m[1] : "parameters out of the dataset's order (HAPI 1411)"}`);
    }
    let tl = 0; while (tl < 40 && u8[tl] !== 90) tl++; tl++;   // the time's width: through its "Z"
    const offs = [], ints = [];
    let rec = 0;
    for (const [k, size] of layout) for (let s = 0; s < size; s++) { offs.push(rec); ints.push(k === "i"); rec += k === "i" ? 4 : 8; }
    rec += tl;
    if (u8.length % rec) throw new Error(`${id}: the records are not the ${rec} bytes the layout gives`);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), T = [], O = [];
    for (let o = 0; o < u8.length; o += rec) { const ms = binTime(u8, o, tl); if (ms >= a && ms <= b) { T.push(ms); O.push(o + tl); } }
    if (each) { for (let k = 0; k < T.length; k++) each(T[k], dv, O[k]); return withShort({ t: new Float64Array(0), cols: [], n: T.length }, short); }
    const cols = offs.map(() => new Float64Array(T.length));
    for (let k = 0; k < T.length; k++) for (let c = 0; c < offs.length; c++) {
      const x = ints[c] ? dv.getInt32(O[k] + offs[c], true) : dv.getFloat64(O[k] + offs[c], true);
      cols[c][k] = !isFinite(x) || Math.abs(x) >= 1e30 ? NaN : x;
    }
    return withShort({ t: Float64Array.from(T, sec), cols, n: T.length }, short);
  }
  const stack = (cols, j, k) => {                          // columns j … j+k−1 as one row-major array; a column not served is missing, not 0
    const n = cols[j] ? cols[j].length : 0, out = new Float32Array(n * k).fill(NaN);
    for (let c = 0; c < k; c++) { const v = cols[j + c]; if (v) for (let i = 0; i < n; i++) out[i * k + c] = v[i]; }
    return out;
  };
  const f32 = (a) => Float32Array.from(a || []);
  const f64 = (a) => Float64Array.from(a || []);            // times: float32 holds 1 ms at 4 h, coarser than burst stamps, and moves a tag past the edge of a range

  /** 8-bit log10 flux, 0 = no data (prepare_hso_demo.spec8). */
  function spec8(flux, n, nc, sp, zerosBlank = false) {
    lastFlux = flux; lastStore = SPEC_RANGE[sp];
    const [lo, hi] = SPEC_RANGE[sp], out = new Uint8Array(n * nc);
    for (let i = 0; i < n * nc; i++) {
      const f = flux[i];
      if (!isFinite(f) || f < 0 || (zerosBlank && f <= 0)) continue;   // negative flux blank (Helios); CIS zeros blank too
      const l = Math.log10(Math.max(f, 10 ** lo));
      out[i] = Math.max(1, Math.min(255, Math.round((l - lo) / (hi - lo) * 254) + 1));
    }
    // the flux and the scale ride on the array until set() takes them. One shared "last flux" lost THEMIS's: its
    // moments' set() ran between the spectrum and the spectrum's own set(), so its export and color range came from
    // the 8-bit codes (0.037 dex a step, about 9 %).
    out.flux = flux; out.store = SPEC_RANGE[sp];
    return out;
  }
  /** A record set in the unpacked shape: arrays and their column counts. A spectrum also keeps its unrounded log10
   *  flux (specLog), so the color range is taken at full precision, as Helios takes it. A flux of 0 is a measurement:
   *  its log is −∞, which the color range passes over and the CSV writes as 0. NaN is missing (fill, or below 0). */
  function set(fields) {
    const out = { cols: {} };
    for (const [k, [a, c]] of Object.entries(fields)) { out[k] = a; out.cols[k] = c; }
    const own = out.spec && out.spec.flux, flux = own || lastFlux, store = (out.spec && out.spec.store) || lastStore;
    if (flux && out.spec && flux.length === out.spec.length) out.specLog = Float32Array.from(flux, f => (f >= 0 && isFinite(f) ? Math.log10(f) : NaN));
    if (out.spec && store) out.store = store;                    // the 8-bit scale, for the figure to read it back
    if (own) delete out.spec.flux;                               // (the log copy is kept; the flux itself is let go)
    lastFlux = null; lastStore = null;
    return out;
  }
  let lastFlux = null, lastStore = null;
  /** J = e nₑ (Vᵢ − Vₑ) on the electrons' times, µA/m², the ions interpolated to those times (prepare_hso_demo.current).
   *  No current across a hole in the ions: the two ion records around an electron record may lie 1.5 ion records apart
   *  and no more. An electron record centered on an ion record (to 1 µs) takes that record and needs no neighbor;
   *  nothing is extrapolated. `lenI` and `lenE`: the accumulation times, s (0.15 and 0.03 in burst, 4.5 in fast survey);
   *  without them, the lower median of each instrument's spacings. `lenI` can be one length per record (seamIons): the
   *  electrons are read on the stamps of the ion record nearest to them, and between a burst and a fast-survey record
   *  the longer of the two counts (Helios's IonRecords). */
  function current(ti, vi, te, ne, ve, lenI = 0, lenE = 0) {
    const n = te.length, m = ti.length, out = new Float32Array(n * 3).fill(NaN), HIT = 1.2e-6;   // 1 µs, and what adding the shift leaves over
    const med = (t) => { const d = []; for (let i = 1; i < t.length; i++) d.push(t[i] - t[i - 1]); d.sort((p, r) => p - r); return d.length ? d[(d.length - 1) >> 1] : 0; };
    const each = typeof lenI === "object" ? lenI : null, dI = each ? 0 : lenI || med(ti) || med(te), dE = lenE || med(te) || dI;
    const len = each ? (q) => each[q] : () => dI;
    let k = 0, near = 0;
    for (let i = 0; i < n && m; i++) {
      while (near < m - 1 && ti[near + 1] - te[i] <= te[i] - ti[near]) near++;
      const t = te[i] + dE / 2 - len(near) / 2;             // + 0.03/2 − 0.15/2 = −60 ms in burst, 0 in fast survey
      while (k > 0 && ti[k] > t + HIT) k--;                 // (t steps back where the ions' length changes)
      while (k < m - 1 && ti[k + 1] <= t + HIT) k++;        // the last ion record at or before t
      const off = t - ti[k], hit = Math.abs(off) <= HIT;
      if (!hit && (off < 0 || k === m - 1 || ti[k + 1] - ti[k] > 1.5 * Math.max(len(k), len(k + 1)) + HIT)) continue;
      const f = hit ? 0 : off / (ti[k + 1] - ti[k]);
      for (let c = 0; c < 3; c++) {
        const v0 = vi[k * 3 + c], v = hit ? v0 : v0 + (vi[(k + 1) * 3 + c] - v0) * f;
        out[i * 3 + c] = 1.602176634e-4 * ne[i] * (v - ve[i * 3 + c]);
      }
    }
    return out;
  }
  /** The ions a burst's electrons are read from: the burst records, and the fast-survey ones where no burst record is
   *  within 1.5 of its own lengths (Helios's stitch). The first and the last electron records of a burst lie outside its
   *  ions' stamps, and have a current from the survey record on that side. { t, v, len }, len each record's own, s. */
  function seamIons(burst, fast) {
    const B = burst.t, t = [], v = [], len = [], put = (S, i, d) => { t.push(S.t[i]); v.push(S.v[i * 3], S.v[i * 3 + 1], S.v[i * 3 + 2]); len.push(d); };
    let j = 0;
    for (let i = 0; i < fast.t.length; i++) {
      while (j < B.length && B[j] < fast.t[i]) put(burst, j++, 0.15);
      if (!(j > 0 && fast.t[i] - B[j - 1] <= 0.225) && !(j < B.length && B[j] - fast.t[i] <= 0.225)) put(fast, i, 4.5);
    }
    while (j < B.length) put(burst, j++, 0.15);
    return { t, v, len };
  }
  /** Box-car means over `avg` seconds (the demo's survey B is a 1-s average). */
  function boxcar(t, cols, avg) {
    const T = [], C = cols.map(() => []);
    let i = 0;
    while (i < t.length) {
      const k = Math.floor(t[i] / avg);
      let j = i;
      const s = cols.map(() => 0), m = cols.map(() => 0);
      while (j < t.length && Math.floor(t[j] / avg) === k) { cols.forEach((c, q) => { if (isFinite(c[j])) { s[q] += c[j]; m[q]++; } }); j++; }
      T.push((k + 0.5) * avg); cols.forEach((c, q) => C[q].push(m[q] ? s[q] / m[q] : NaN));
      i = j;
    }
    return { t: T, cols: C };
  }
  const window_ = [T0 - 60e3, T0 + SPAN * 1000 + 60e3];

  // ───────────────────────── FPI's energy tables, from the L2 files (Helios's FPIEnergyTables) ─────────────────────────
  // FPI flies several sweeps — P1 (2015-09 → 2016-03), then tail, dayside and solar-wind tables switched by orbit and
  // region — so a date cannot say which one a record used. As Helios does, each record's table is read from CDAWeb's
  // original L2 fast-survey file (byte ranges: the header, Epoch and the energy variable, a few hundred KB per 2-hour
  // file); HAPI does not serve the variable.
  const CDA = "https://cdaweb.gsfc.nasa.gov/pub/data/mms";
  /** A CDF read by byte range: zVariables by name, their records as numbers (TT2000 Epoch as UTC ms). */
  function cdfFile(url, whole = false, P = null, preset = null) {
    const CH = 65536, chunks = new Map();
    let all = preset ? Promise.resolve(preset) : null;
    const chunk = (k) => {
      if (whole) {
        all = all || slot(async () => {
          const r = await get(url, undefined, 120000, P && P.add);
          if (!r.ok) throw new Error(`CDF ${r.status}`);
          const b = new Uint8Array(await r.arrayBuffer()); bytes += b.length; emit();
          return b;
        }, true, false, url);
        return all.then(b => b.subarray(k * CH, (k + 1) * CH));
      }
      if (!chunks.has(k)) chunks.set(k, slot(async () => {
        const r = await get(url, { headers: { Range: `bytes=${k * CH}-${(k + 1) * CH - 1}` } }, 30000);
        if (!(r.status === 206 || r.status === 200)) throw new Error(`CDF ${r.status}`);
        const b = new Uint8Array(await r.arrayBuffer()); bytes += b.length; emit();
        return r.status === 200 ? b.subarray(k * CH, (k + 1) * CH) : b;
      }, true, false, url));
      return chunks.get(k);
    };
    const read = async (off, len) => {                     // len bytes at off, across chunks
      const out = new Uint8Array(len);
      for (let k = Math.floor(off / CH); k * CH < off + len; k++) {
        const c = await chunk(k), s0 = Math.max(off, k * CH), s1 = Math.min(off + len, k * CH + c.length);
        if (s1 > s0) out.set(c.subarray(s0 - k * CH, s1 - k * CH), s0 - off);
      }
      return new DataView(out.buffer);
    };
    const u64 = (dv, o) => Number(dv.getBigUint64(o));
    let headP = null;
    const head = () => (headP = headP || (async () => {
      const m = await read(0, 8);
      if (m.getUint32(0) !== 0xCDF30001 || m.getUint32(4) !== 0x0000FFFF) throw new Error("not an uncompressed CDF 3");
      const cdr = await read(8, 40), gdr = u64(cdr, 12), enc = cdr.getInt32(28), rowMajor = !!(cdr.getInt32(32) & 1);
      const little = [3, 4, 6, 13, 14, 15, 16, 17].includes(enc);
      const g = await read(gdr, 64), vars = {};
      for (let off = u64(g, 20); off;) {                     // the zVDR chain
        const v = await read(off, 360), name = new TextDecoder().decode(new Uint8Array(v.buffer, 84, 256)).replace(/\0[\s\S]*$/, "");
        const nd = v.getInt32(340), dims = []; for (let i = 0; i < nd; i++) dims.push((await read(off + 344 + 4 * i, 4)).getInt32(0));
        vars[name] = { type: v.getInt32(20), maxRec: v.getInt32(24), vxr: u64(v, 28), flags: v.getInt32(44), elems: dims.reduce((p, q) => p * q, 1) };
        off = u64(v, 12);
      }
      return { little, vars, rowMajor };
    })());
    /** Every record of a variable: a flat Float64Array (elems per record). */
    async function variable(name) {
      const { little, vars } = await head(), V = vars[name];
      if (!V) throw new Error(`no ${name}`);
      const size = { 1: 1, 2: 2, 4: 4, 8: 8, 11: 1, 12: 2, 14: 4, 21: 4, 22: 8, 31: 8, 33: 8, 41: 1, 44: 4, 45: 8 }[V.type];
      const n = V.maxRec + 1, recBytes = size * V.elems, out = new Float64Array(n * V.elems).fill(NaN);
      // A block's records are contiguous here and in `out`: its value k goes to out[first × elems + k]. The reader is
      // picked once per variable, not once per value; floats in this machine's byte order are copied through a typed
      // array (the numbers getFloat32/getFloat64 give), and TT2000 is split without a BigInt (tt2000Parts, the same ms).
      const isFloat = V.type === 21 || V.type === 44 || V.type === 22 || V.type === 45 || V.type === 31;
      const one = V.type === 33 ? (dv, o) => tt2000Parts(dv.getInt32(o + (little ? 4 : 0), little), dv.getUint32(o + (little ? 0 : 4), little))
        : size === 8 ? (V.type === 8 ? (dv, o) => Number(dv.getBigInt64(o, little)) : (dv, o) => dv.getFloat64(o, little))
        : V.type === 21 || V.type === 44 ? (dv, o) => dv.getFloat32(o, little) : size === 4 ? (dv, o) => dv.getInt32(o, little)
        : size === 2 ? (dv, o) => dv.getInt16(o, little) : (dv, o) => dv.getInt8(o);
      const put = (dv, at, first, count) => {
        const m = count * V.elems, base = first * V.elems, off = dv.byteOffset + at;
        if (isFloat && little === LITTLE_ENDIAN && off % size === 0) {
          out.set(size === 4 ? new Float32Array(dv.buffer, off, m) : new Float64Array(dv.buffer, off, m), base);
          return;
        }
        for (let k = 0; k < m; k++) out[base + k] = one(dv, at + k * size);
      };
      const walk = async (vxr) => {
        for (let off = vxr; off;) {
          const h = await read(off, 28), N = h.getInt32(20), used = h.getInt32(24), t = await read(off + 28, 16 * N);
          for (let k = 0; k < used; k++) {
            const first = t.getInt32(4 * k), last = t.getInt32(4 * N + 4 * k), at = u64(t, 8 * N + 8 * k), rh = await read(at, 24), rt = rh.getInt32(8);
            if (rt === 6) await walk(at);
            else if (rt === 7) put(await read(at + 12, (last - first + 1) * recBytes), 0, first, last - first + 1);
            else if (rt === 13) {                            // a gzip-compressed block
              const cs = u64(rh, 16), z = await read(at + 24, cs);
              const raw = await gunzip(z.buffer, (last - first + 1) * recBytes + 64);
              put(new DataView(raw.buffer), 0, first, last - first + 1);
            }
          }
          off = u64(h, 12);
        }
      };
      await walk(V.vxr);
      return { data: out, elems: V.elems, n };
    }
    return { variable, names: async () => Object.keys((await head()).vars), rowMajor: async () => (await head()).rowMajor,
             /** The TT2000 variable with as many records as `name` has: its DEPEND_0. */
             epochOf: async (name) => { const { vars } = await head(), V = vars[name]; return V && Object.keys(vars).find(k => vars[k].type === 33 && vars[k].maxRec === V.maxRec && vars[k].elems === 1); } };
  }
  /** TT2000 (ns from J2000 TT) → UTC ms: TT − 32.184 s − the leap seconds then in force. */
  function tt2000(ns) {
    return ttUTC(Number(ns / 1000000n) + Number(ns % 1000000n) / 1e6);   // the microseconds kept
  }
  const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
  const TT_LEAP = [[Date.UTC(2017, 0, 1), 37], [Date.UTC(2015, 6, 1), 36], [Date.UTC(2012, 6, 1), 35], [Date.UTC(2009, 0, 1), 34], [Date.UTC(2006, 0, 1), 33], [0, 32]];
  const TT_J2000 = Date.UTC(2000, 0, 1, 12);
  function ttUTC(ms) {
    const utcGuess = TT_J2000 + ms;
    let k = 0; while (!(utcGuess - 69e3 >= TT_LEAP[k][0])) k++;
    return utcGuess - 32184 - TT_LEAP[k][1] * 1000;
  }
  /** tt2000 of the int64 hi·2³² + lo (hi signed, lo unsigned), in doubles: 2³² = 4294·10⁶ + 967296, so ns = (4294·hi)·10⁶ + X
   *  with X = 967296·hi + lo below 2⁵³; the whole ms and the ns left over are the integers BigInt's / and % give, so the
   *  result is the same number to the last bit. Before J2000 (hi < 0, where BigInt division truncates toward zero) the
   *  BigInt way itself. */
  function tt2000Parts(hi, lo) {
    if (hi < 0) return tt2000((BigInt(hi) << 32n) + BigInt(lo));
    const X = 967296 * hi + lo;
    let q = Math.floor(X / 1e6), r = X - q * 1e6;
    if (r < 0) { q--; r += 1e6; } else if (r >= 1e6) { q++; r -= 1e6; }
    return ttUTC((4294 * hi + q) + r / 1e6);
  }
  const fpiTablesMemo = new Map();
  /** The tables flown over [a, b]: { t (s after T0), idx, tables[[32]] } from the fast L2 moments files. */
  function fpiTables(n, sp, a, b) {
    const key = `${n}|${sp}`;
    if (fpiTablesMemo.has(key)) return fpiTablesMemo.get(key);
    const p = (async () => {
      const days = new Set([a, b].map(ms => new Date(ms).toISOString().slice(0, 10)));
      const files = [];
      for (const day of days) {
        const [y, m, d] = day.split("-"), dir = `${CDA}/mms${n}/fpi/fast/l2/${sp}-moms/${y}/${m}/`;
        const page = await wholeOf(dir, () => slot(async () => { const r = await get(dir, undefined, 20000); if (!r.ok && r.status !== 404) throw new Error(`${dir}: HTTP ${r.status}`); return r.ok ? bodyOf(r) : null; }, true, false, dir), (u8) => /<\/html>\s*$/i.test(textOf(u8.subarray(-200))));
        if (!page) continue;
        const html = textOf(page), best = {};
        for (const f of html.match(new RegExp(`mms${n}_fpi_fast_l2_${sp}-moms_${y}${m}${d}\\d{6}_v[\\d.]+\\.cdf`, "g")) || []) {
          const start = f.match(/_(\d{14})_/)[1], v = f.match(/_v([\d.]+)\.cdf/)[1].split(".").map(Number);
          if (!best[start] || v.join(".").localeCompare(best[start].v.join("."), undefined, { numeric: true }) > 0) best[start] = { f, v };
        }
        for (const [start, { f }] of Object.entries(best)) {
          const t0 = Date.UTC(+start.slice(0, 4), +start.slice(4, 6) - 1, +start.slice(6, 8), +start.slice(8, 10), +start.slice(10, 12));
          if (t0 <= b && t0 + 2 * 3600e3 >= a) files.push(dir + f);
        }
      }
      const tables = [], keys = new Map(), T = [], idx = [];
      for (const url of files) {
        const cdf = cdfFile(url), [ep, en] = await Promise.all([cdf.variable("Epoch"), cdf.variable(`mms${n}_${sp}_energy_fast`)]);
        for (let r = 0; r < ep.n; r++) {
          const row = Array.from(en.data.subarray(r * 32, r * 32 + 32), x => +x.toFixed(2));
          if (!row.every(x => x > 0)) continue;
          const k = row.join(",");
          if (!keys.has(k)) { keys.set(k, tables.length); tables.push(row); }
          T.push(sec(ep.data[r])); idx.push(keys.get(k));
        }
      }
      if (cuts.delete(`tables ${key}`)) emit();
      return T.length ? { t: T, idx, tables } : null;
    })().catch((e) => {                                       // drawn at the date's energies, which the window says; the next ask tries again
      console.warn("FPI energy tables", e); fpiTablesMemo.delete(key);
      cuts.set(`tables ${key}`, { id: `MMS${n}_FPI`, from: a, to: b, a, b, view: false, say: `The energy table of MMS${n}'s FPI ${sp === "dis" ? "ions" : "electrons"} did not load. Their energies are those assumed for this date.` }); emit();
      return { short: true };
    });
    fpiTablesMemo.set(key, p);
    return p;
  }
  /** Relabel a record set with the tables flown: each record takes the nearest file record's table. */
  function applyTables(S, tb, burst = false) {
    if (!tb || !S.t.length) return false;
    const within = burst ? 10 : 2, nT = tb.tables.length, guess = fpiAssumed(S.sp || "dis", AT);
    S.etab = Float32Array.from(tb.tables.flat().concat(guess)); S.cols.etab = 32;
    let k = 0, assumed = 0;
    for (let i = 0; i < S.t.length; i++) {
      const t = S.t[i];
      while (k < tb.t.length - 1 && tb.t[k + 1] <= t) k++;
      const di = tb.t[k] <= t ? t - tb.t[k] : Infinity, j = tb.t[k] <= t ? k + 1 : k, dj = j < tb.t.length ? tb.t[j] - t : Infinity;
      const pick = di <= dj ? (di <= within ? k : -1) : (dj <= within ? j : -1);   // at-or-before wins a tie
      if (pick < 0) { S.eidx[i] = nT; assumed++; } else S.eidx[i] = tb.idx[pick];
    }
    if (assumed) console.warn(`FPI ${S.sp}: ${assumed} records without a table in their files take the ${new Date(AT).toISOString().slice(0, 10)} guess`);
    return true;
  }
  const P1_END = Date.UTC(2016, 2, 1);                       // after P1, a burst record's table is the fast table of its moment

  // ───────────────────────── MMS ─────────────────────────
  /** FPI's L2 files write exact zeros in the moments of a record they computed none for (Helios's FPIMoments): a density
   *  or a temperature of 0, a velocity of (0, 0, 0). Those are missing, each by its own values; a vector with one zero
   *  component is a moment. The record's spectrum is a measurement and stays. */
  const noMoment = (a, k = 1) => {
    for (let i = 0; i < a.length; i += k) { let z = true; for (let c = 0; c < k; c++) if (a[i + c] !== 0) { z = false; break; } if (z) a.fill(NaN, i, i + k); }
    return a;
  };
  /** n, V, (the spin tone,) T∥ and T⊥ from columns j …, the records without a moment missing in all of them; `none`
   *  marks those records, for the count the window gives. */
  function fpiMoments(r, j, withST) {
    const o = withST ? 3 : 0, N = f32(r.cols[j]), none = Uint8Array.from(N, x => (x === 0 ? 1 : 0));
    const v = noMoment(stack(r.cols, j + 1, 3), 3), vst = withST ? stack(r.cols, j + 4, 3).map((x, i) => (isNaN(v[i]) ? NaN : isFinite(x) ? x : 0)) : null;
    return { n: [noMoment(N), 1], v: [v, 3], tpar: [noMoment(f32(r.cols[j + 4 + o])), 1], tperp: [noMoment(f32(r.cols[j + 5 + o])), 1], none: [none, 1], ...(vst ? { vst: [vst, 3] } : {}) };
  }
  function fpiSet(r, sp, withST) {                         // columns: spectrum[32], n, V[3], (spin tone[3],) T∥, T⊥
    const n = r.n, nc = 32;
    const flux = stack(r.cols, 0, nc);
    return gapFilled(set({
      t: [f64(r.t), 1], ...fpiMoments(r, 32, withST),
      spec: [spec8(flux, n, nc, sp), nc], etab: [Float32Array.from(fpiAssumed(sp, AT)), nc], eidx: [new Uint8Array(n), 1],
    }), 4.5);
  }
  // fillGaps: an isolated empty cell of the spectrogram takes its neighbor. lift: a line stops at a missing record (hso.js stroke). lasts: how long one
  // of FPI's records is [s], so that one alone between two gaps is painted no further (hso.js cadence)
  const gapFilled = (S, lasts) => { S.fillGaps = S.lift = true; S.lasts = lasts; return S; };
  /** Burst moments: columns parity, spectrum[32], n, V[3], (spin tone[3],) T∥, T⊥, in HAPI's order. */
  function fpiBurstSet(r, sp, withST) {
    const n = r.n, eidx = new Uint8Array(n);
    for (let i = 0; i < n; i++) eidx[i] = r.cols[0][i] === 1 ? 1 : 0;
    return gapFilled(set({
      t: [f64(r.t), 1], ...fpiMoments(r, 33, withST),
      spec: [spec8(stack(r.cols, 1, 32), n, 32, sp), 32], etab: [Float32Array.from(AT < Date.UTC(2016, 8, 26) ? FPI_EB[sp].flat() : fpiAssumed(sp, AT).concat(fpiAssumed(sp, AT))), 32], eidx: [eidx, 1],
    }), sp === "des" ? 0.03 : 0.15);
  }
  /** Where a probe was in BURST and in FAST survey over the four hours, from the files CDAWeb holds (Helios's
   *  modeCoverage): FGM burst files are one per burst segment, FPI-DIS fast files carry the fast-survey stretches.
   *  { burst, fast }: [[a, b] s after T0], or null where the list could not be read (not "none"). */
  async function modeCoverage(n) {
    const [a, b] = window_;
    const runs = async (ds, join) => {
      const url = `${CDAS}/${ds}/orig_data/${cdasStamp(a)},${cdasStamp(b)}`;
      try {
        const u8 = await kept(url, () => wholeOf(`${ds} files`, () => slot(async () => {
          const r = await gated(() => get(url, { headers: { Accept: "application/json" } }, 30000));
          if (r.status === 404) return new TextEncoder().encode("{}");   // no files in the interval
          if (!r.ok) throw new Error(`${ds} files: HTTP ${r.status}`);
          return bodyOf(r);
        }, true, false, url), reads), (x) => x.length > 1 && x[0] === 123 && reads(x));
        const out = [];
        const files = (jsonOf(u8).FileDescription || []).map(f => [Date.parse(f.StartTime), Date.parse(f.EndTime)]).filter(f => isFinite(f[0]) && isFinite(f[1])).sort((p, q) => p[0] - q[0]);
        for (const [f0, f1] of files) {
          const s0 = Math.max(f0, a), s1 = Math.min(f1, b);
          if (!(s1 > s0)) continue;
          const last = out[out.length - 1];
          if (last && sec(s0) - last[1] <= join) last[1] = Math.max(last[1], sec(s1)); else out.push([sec(s0), sec(s1)]);
        }
        return out;
      } catch (e) { console.warn(e.message || e); return null; }
    };
    // burst files abut at segment boundaries; fast files leave ~4 s between the two-hour files
    const [burst, fast] = await Promise.all([runs(`MMS${n}_FGM_BRST_L2`, 2), runs(`MMS${n}_FPI_FAST_L2_DIS-MOMS`, 15)]);
    return { burst, fast };
  }
  /** FGM as Helios reads it (CDAWeb's "_clean" variables; the data guide §12): a row the instrument team flags
   *  (flag ≠ 0: saturation, the ±325 nT ringing at a range change near 400 nT, …) loses its vector. cols 0–3 are B and
   *  |B|, col 4 the flag. Until 2026-11-27 the unflagged variable was drawn as it came. */
  function fgmClean(r) {
    const f = r && r.cols && r.cols[4];
    if (f) for (let i = 0; i < r.n; i++) if (f[i] !== 0 && !Number.isNaN(f[i])) for (let c = 0; c < 4; c++) r.cols[c][i] = NaN;
    return r;
  }
  async function mms(n) {
    const sc = `mms${n}`, [a, b] = window_;
    const moms = (sp, st) => [`${sc}_${sp}_energyspectr_omni_fast`, `${sc}_${sp}_numberdensity_fast`, `${sc}_${sp}_bulkv_gse_fast`,
                              ...(st ? [`${sc}_${sp}_bulkv_spintone_gse_fast`] : []), `${sc}_${sp}_temppara_fast`, `${sc}_${sp}_tempperp_fast`];   // HAPI's order
    const ba = AT - BURST_HALF * 1000, bb = AT + BURST_HALF * 1000;
    const bmoms = (sp, st) => [`${sc}_${sp}_steptable_parity_brst`, `${sc}_${sp}_energyspectr_omni_brst`, `${sc}_${sp}_numberdensity_brst`, `${sc}_${sp}_bulkv_gse_brst`,
                               ...(st ? [`${sc}_${sp}_bulkv_spintone_gse_brst`] : []), `${sc}_${sp}_temppara_brst`, `${sc}_${sp}_tempperp_brst`];
    // a moment MEC has not reached (positions from SSCWeb): MMS's L2 files are very likely not out either, so HAPI is
    // asked directly — it says so at once, where the subset service takes seconds to
    // (MMS1's MEC alone settles it when it has a row for the moment. The view's MMS2–4 positions are not waited for. MEC refused says nothing of the
    // files, and those of a moment of three months ago are out)
    const m1 = mec() && mec1P ? await mec1P : null;
    const recent = (m1 && !m1.empty) || failed(MEC1) || Date.now() - AT > 90 * 864e5 ? false : !!(await mec().then(g => g[0].computed, () => false));
    // CDAWeb's CDF subsets (gzip inside, one request each, the energy table of every record in the same file): a
    // quarter of the bytes of HAPI's CSV and its full float32 digits. HAPI stays as the way back where a subset fails.
    // the survey products first in line: the window opens on them, and the subset service takes requests one by one
    // (a set that was refused is missing beside the others, and so are all of them: the window opens with its note and the note's button)
    const some = (ps) => { const errs = []; return Promise.all(ps.map(p => p.catch((e) => { errs.push(e); return orNone({ t: new Float64Array(0), cols: [], n: 0 })(e); }))).then((rs) => { if (errs.length === ps.length && !errs.some(e => e.cuts)) throw errs[0]; return rs; }); };
    const survey = some([
      track(`MMS${n} FGM`, viaCDF(`MMS${n}_FGM_SRVY_L2`, [`${sc}_fgm_b_gse_srvy_l2`, `${sc}_fgm_flag_srvy_l2`], a, b, (P) => hapiChunked(`MMS${n}_FGM_SRVY_L2@0`, [`${sc}_fgm_b_gse_srvy_l2`, `${sc}_fgm_flag_srvy_l2`], a, b, 8, true, P), [], recent).then(fgmClean)),
      track(`MMS${n} FPI ions`, viaCDF(`MMS${n}_FPI_FAST_L2_DIS-MOMS`, moms("dis", false), a, b, (P) => hapi(`MMS${n}_FPI_FAST_L2_DIS-MOMS`, moms("dis", false), a, b, true, false, P), [`${sc}_dis_energy_fast`], recent)),
      track(`MMS${n} FPI electrons`, viaCDF(`MMS${n}_FPI_FAST_L2_DES-MOMS`, moms("des", true), a, b, (P) => hapi(`MMS${n}_FPI_FAST_L2_DES-MOMS`, moms("des", true), a, b, true, false, P), [`${sc}_des_energy_fast`], recent)),
    ]);
    const burst = some([
      track(`MMS${n} burst FGM`, viaCDF(`MMS${n}_FGM_BRST_L2`, [`${sc}_fgm_b_gse_brst_l2`, `${sc}_fgm_flag_brst_l2`], ba, bb, (P) => hapiChunked(`MMS${n}_FGM_BRST_L2@0`, [`${sc}_fgm_b_gse_brst_l2`, `${sc}_fgm_flag_brst_l2`], ba, bb, 6, false, P), [], recent).then(fgmClean)),
      track(`MMS${n} burst FPI ions`, viaCDF(`MMS${n}_FPI_BRST_L2_DIS-MOMS`, bmoms("dis", false), ba, bb, (P) => hapi(`MMS${n}_FPI_BRST_L2_DIS-MOMS`, bmoms("dis", false), ba, bb, false, false, P), [`${sc}_dis_energy_brst`], recent)),
      track(`MMS${n} burst FPI electrons`, viaCDF(`MMS${n}_FPI_BRST_L2_DES-MOMS`, bmoms("des", true), ba, bb, (P) => hapiChunked(`MMS${n}_FPI_BRST_L2_DES-MOMS`, bmoms("des", true), ba, bb, 3, false, P), [`${sc}_des_energy_brst`], recent)),
    ]).catch((e) => { console.warn(e); return null; });
    const cover = modeCoverage(n);                          // two small lists, after the data in line
    const [fg, di, de] = await survey;
    // the survey field as served (8 or 16 S/s): the window's resolution tier averages it (hso.js tierView), as Helios
    const sv = {
      fgm: set({ t: [f64(fg.t), 1], b: [stack(fg.cols, 0, 4), 4] }),
      dis: fpiSet(di, "dis", false),
      des: fpiSet(de, "des", true),
    };
    // each record's energy table: from its own file's energy variable; the L2 files by byte range only on the HAPI path
    const inFile = (r, name) => {
      const E = r.extra && r.extra[name];
      if (!E || E.length !== r.n * 32) return null;
      const tables = [], keys = new Map(), T = [], idx = [];
      // a record whose 32 energies equal one of the last two records' (burst alternates two tables) takes its table
      // (or its rejection) without the rounding and the key: the same result, a string fewer a record
      const last = [[-1, -1], [-1, -1]];                    // [record, table index or −1] for the last two records read
      for (let i = 0; i < r.n; i++) {
        let hit = null;
        for (const L of last) {
          if (L[0] < 0) continue;
          let same = true;
          for (let c = 0; c < 32; c++) if (E[i * 32 + c] !== E[L[0] * 32 + c]) { same = false; break; }
          if (same) { hit = L; break; }
        }
        let ti = -1;
        if (hit) ti = hit[1];
        else {
          const row = Array.from(E.subarray(i * 32, i * 32 + 32), x => +x.toFixed(2));
          if (row.every(x => x > 0)) {
            const k = row.join(",");
            if (!keys.has(k)) { keys.set(k, tables.length); tables.push(row); }
            ti = keys.get(k);
          }
        }
        last[1] = last[0]; last[0] = [i, ti];
        if (ti >= 0) { T.push(r.t[i]); idx.push(ti); }
      }
      return T.length && tables.length < 250 ? { t: T, idx, tables } : null;
    };
    let tbI = inFile(di, `${sc}_dis_energy_fast`), tbE = inFile(de, `${sc}_des_energy_fast`);
    if ((!tbI && di.n) || (!tbE && de.n)) {                  // (nothing to label where there are no records)
      const [fi, fe] = await track(`MMS${n} FPI energy tables (L2 files)`, Promise.all([tbI || (di.n ? fpiTables(n, "dis", a, b) : null), tbE || (de.n ? fpiTables(n, "des", a, b) : null)]));
      tbI = fi && fi.idx ? fi : null; tbE = fe && fe.idx ? fe : null;
    }
    sv.dis.sp = "dis"; sv.des.sp = "des";
    applyTables(sv.dis, tbI); applyTables(sv.des, tbE);
    sv.des.j = current(sv.dis.t, sv.dis.v, sv.des.t, sv.des.n, sv.des.v, 4.5, 4.5); sv.des.cols.j = 3;
    const bu = burst.then((B3) => {                          // the burst data follow the survey, drawn when they arrive
      if (!B3 || !(B3[0].n || B3[1].n || B3[2].n)) return null;
      const out = { fgm: set({ t: [f64(B3[0].t), 1], b: [stack(B3[0].cols, 0, 4), 4] }), dis: fpiBurstSet(B3[1], "dis", false), des: fpiBurstSet(B3[2], "des", true) };
      out.dis.sp = "dis"; out.des.sp = "des";
      // a burst record's table: its own file's where the subset brought it; else P1's two parity tables, and from P2 on
      // the fast table of its moment
      const bI = inFile(B3[1], `${sc}_dis_energy_brst`), bE = inFile(B3[2], `${sc}_des_energy_brst`);
      if (bI) applyTables(out.dis, bI); else if (AT >= P1_END) applyTables(out.dis, tbI, true);
      if (bE) applyTables(out.des, bE); else if (AT >= P1_END) applyTables(out.des, tbE, true);
      const ions = seamIons(out.dis, sv.dis);
      out.des.j = current(ions.t, ions.v, out.des.t, out.des.n, out.des.v, ions.len, 0.03); out.des.cols.j = 3;
      return out;
    });
    const empty = !fg.n && !di.n && !de.n;                   // (where something did not come, the note says that instead)
    return { sv, bu: null, burst: bu, cover, kind: "mms", empty, banner: empty && ![fg, di, de].some(r => r.short) ? `No MMS${n} survey data for this window on CDAWeb (FGM and FPI).` : null };
  }

  // ───────────────────────── THEMIS ─────────────────────────
  const flagWas = new Map();                                // spacecraft → the flag of ESA's energy sweep, as it came last on this visit
  /** The energies of an ESA product's samples, as its L2 file gives them for every record (Helios's ThemisEnergyTables). ep: the records' times (ms); E: their
   *  `…_en_eflux_yaxis` (eV, m to a record in the order of the fluxes; NaN, 0 or -1e31 where a channel has none), or one row for them all. → a function of a
   *  sample's time (s after T0) that gives { e: the energies, ascending, c: the channel each belongs to }, the same object for the same energies; null where
   *  no record lies within half a second, where it has no energies, and where two records of that time have different ones. */
  function esaOwn(ep, E, m) {
    const tables = [], at = [], near = (x, y) => (x > 0 ? Math.abs(x - y) <= 1e-4 * x : !(y > 0));   // (equal to 1 part in 10,000, as in Helios)
    for (let i = 0; i < ep.length; i++) {
      const t = sec(ep[i]), o = E.length === m ? 0 : i * m, row = Array.from(E.subarray(o, o + m), x => (x > 0 && x < 1e29 ? x : 0));
      if (!(Math.abs(t) < 1e9)) continue;                    // (a time that is fill)
      let tab = tables.findLast(q => q.row.every((x, c) => near(x, row[c])));
      if (!tab) { const c = row.map((_, k) => k).filter(k => row[k]).sort((p, q) => row[p] - row[q]); tables.push(tab = { row, own: c.length > 1 ? { e: c.map(k => row[k]), c } : null }); }
      at.push([t, tab.own]);
    }
    at.sort((p, q) => p[0] - q[0]);
    return (t) => {
      let lo = 0, hi = at.length;
      while (lo < hi) { const k = (lo + hi) >> 1; if (at[k][0] < t) lo = k + 1; else hi = k; }
      const off = (k) => (at[k] ? Math.abs(at[k][0] - t) : Infinity), k = off(lo - 1) < off(lo) ? lo - 1 : lo;
      if (!(off(k) < 0.5)) return null;
      for (const d of [-1, 1]) for (let j = k + d; at[j] && Math.abs(at[j][0] - at[k][0]) < 1e-3; j += d) if (at[j][1] !== at[k][1]) return null;
      return at[k][1];
    };
  }
  // CDAWeb's HAPI does not send these energies, so one subset of the L2 file is asked for: the fluxes of the products drawn, which bring their energies with
  // them, as FPI's do. The window opens without it: the rule of the flags below is right for nearly every sample, and a subset can take many seconds.
  // It is drawn again when the energies come. OWN_WITHIN after the request has left they are given up, and the figure stays as it is. (The time in line
  // before that does not count: the subset service has four at once, and the fifth spacecraft would have what the others leave it.)
  const OWN_WITHIN = 60e3, ownWas = new Map();              // ownWas: probe and products → their energies, for all windows of this visit
  /** The own energies of ESA's products ("peir", "peer", "peif", "peef") over [a, b] (ms): { product: esaOwn's function }; empty where the archive has none. */
  function esaEnergies(L, products, a, b) {
    const key = `${L}|${products}`, had = ownWas.get(key);
    if (had) return had;
    const stop = new AbortController(); let timer = 0;
    const left = { start: () => { timer = timer || setTimeout(() => stop.abort(), OWN_WITHIN); }, answer() {} }, p = (async () => {
      const name = (q, what) => `th${L.toLowerCase()}_${q}_${what}`, out = {}, wrong = [];
      const cdf = await cdas(`TH${L}_L2_ESA`, products.map(q => name(q, "en_eflux")), a, b, null, stop.signal, left);
      if (cdf) for (const q of products) try {
        const E = await cdf.variable(name(q, "en_eflux_yaxis")), fits = (x) => !!x && x.n > 0 && (E.n === x.n || E.n === 1);
        // CDAWeb works the epoch out for a subset (ms from the year 0). In the team's own file it is empty, and the times are beside it (s from 1970)
        const [ep, own] = await Promise.all(["epoch", "time"].map(w => cdf.variable(name(q, w)).catch(() => null)));
        if (!fits(ep) && !fits(own)) throw new Error(`${name(q, "en_eflux_yaxis")}: no times`);
        out[q] = esaOwn(fits(ep) ? ep.data.map(x => x - 62167219200e3) : own.data.map(x => x * 1000), E.data, E.elems);
      } catch (e) { wrong.push(e); }
      if (wrong.length && !Object.keys(out).length) throw wrong[0];
      return Object.keys(out).length ? out : { empty: true };
    })().finally(() => clearTimeout(timer));
    ownWas.set(key, p);
    p.then(() => { if (NOW) ownWas.delete(key); }, () => ownWas.delete(key));   // (the present's files grow)
    return p;
  }
  async function themis(key) {
    const L = key.slice(2).toUpperCase(), l = L.toLowerCase(), [a, b] = window_, P = { B: "ARTEMIS-P1", C: "ARTEMIS-P2" }[L] || `THEMIS-${L}`;
    // As Helios's fetchThemis: moments from MOM (spin cadence; non-Q values), field-aligned temperatures from its t3_mag,
    // E from FIT@1 (bit-identical to EFI where both exist, better coverage), spectrograms from ESA reduced mode
    // MOM non-Q, its data_quality first (dataset order); screened by bit as Helios's ThemisMOMFlag: ions drop 8
    // (low-energy mode) and 64 (maneuver), electrons 1 (no potential), 4 and 64; 16 and 32 are kept and counted
    const mom = (s) => [`th${l}_pe${s}m_data_quality`, `th${l}_pe${s}m_density`, `th${l}_pe${s}m_velocity_gse`, `th${l}_pe${s}m_t3_mag`];
    const esa = (s) => [`th${l}_pe${s}_density`, `th${l}_pe${s}_avgtemp`, `th${l}_pe${s}_en_eflux`, `th${l}_pe${s}_magt3`, `th${l}_pe${s}_velocity_gse`];
    const none = { t: new Float64Array(0), cols: [], n: 0 };
    const lost = { ...none, lost: true, empty: true, note: "no answer" };   // which is not the archive's word that it has none
    let unheard = false, broken = false;                        // a request for plasma data had no answer, or one that broke off
    const away = (r) => r.lost || !!r.short;                    // (then what is not there is no word of the archive's)
    const gone = (e) => (e && e.cuts ? withShort({ ...lost }, e.cuts) : lost), missed = (e) => { unheard = true; return gone(e); }, seen = (r) => { broken = broken || !!r.short; return r; };
    const flagOf = (id) => allOf(hapi(`TH${L}_L2_${id}`, [`th${l}_eesa_solarwind_flag`], a, b, true)).catch((e) => (e instanceof BrokenOff && !e.refused ? { ...lost, broke: true, note: "broke off" } : lost));   // (half a flag is none: the copy may be whole)
    const had = flagWas.get(key);                              // (for a past moment it does not change, and is not asked for again)
    const tells = (r) => r.n > 0 && r.cols[0].some(x => x === 0 || x === 1), asked = had && !NOW ? Promise.resolve(had) : flagOf("ESA@6").then(async (r) => { if (tells(r)) return r;   // (nothing but fill is no flag)
      const copy = await flagOf("MOM@3"); return tells(copy) || !r.lost ? copy : r; });   // MOM's file has a copy
    asked.then((r) => { if (tells(r)) flagWas.set(key, r); });
    // what stands in for a data set that has nothing here is asked for later, and is on the list too while it is awaited
    for (const x of ["ion", "electron"]) for (const what of [`GMOM ${x} spectra`, `ESA full-mode ${x} spectra`, `ESA full-mode ${x} temperatures`]) tasks.delete(`${P} ${what}`);   // (asked again: they may not be needed now)
    tasks.delete(`${P} ESA energies (L2 file)`);
    const later = (label, p) => track(label, p.then(r => (r.n ? r : Object.assign(r === none ? { ...none } : r, { empty: true }))));
    // Helios's ionSpec / elecSpec: ESA reduced mode → GMOM cropped to its ESA range → ESA full mode. An answer counts only if
    // one of its samples lies in the window itself (themisSpectrogram): those from beyond its ends only complete the edges
    const inside = (r) => r.n > 0 && r.t.some(t => t >= 0 && t <= SPAN);
    /** The samples' own energies of the products in `of` ({ product: its answer }): .has, once they are here, and .is, "waits", "came", "none" (the archive
     *  has none) or "lost". Asked for only where the answers have a sample in the window, both species at once. */
    const energiesOf = (of, from, to) => {
      const E = { is: "waits", has: {} };
      E.done = Promise.all(Object.values(of)).then((rs) => { const q = Object.keys(of).filter((_, i) => inside(rs[i])); return q.length ? trackView(`${P} ESA energies (L2 file)`, esaEnergies(L, q, from, to)) : { empty: true }; })
        .then((x) => { E.is = x.empty ? "none" : "came"; E.has = x; }, () => { E.is = "lost"; });
      return E;
    };
    const asks = [
      later(`${P} FGM`, hapi(`TH${L}_L2_FGM@0`, [`th${l}_fgs_btotal`, `th${l}_fgs_gse`], a, b, true).catch(gone)),
      later(`${P} ESA ion spectra`, hapi(`TH${L}_L2_ESA@2`, esa("ir"), a, b, true).then(seen, missed)),
      later(`${P} ESA electron spectra`, hapi(`TH${L}_L2_ESA@3`, esa("er"), a, b, true).then(seen, missed)),
      later(`${P} ion moments (MOM)`, hapi(`TH${L}_L2_MOM@0`, mom("i"), a, b, true).then(seen, missed)),
      later(`${P} electron moments (MOM)`, hapi(`TH${L}_L2_MOM@1`, mom("e"), a, b, true).then(seen, missed)),
      hapi(`TH${L}_L2_FIT@1`, [`th${l}_efs_dot0_gse`], a, b, true).catch(() => null),
    ], others = Promise.all(asks), own = { red: energiesOf({ peir: asks[1], peer: asks[2] }, a, b), full: null };
    // the flag: asked first, and waited for no longer than SILENT once the others are in
    const flagged = track(`${P} ESA energy sweep`, Promise.race([asked, others.then(() => sleep(SILENT)).then(() => lost)]));
    const [fg, ir, er, mi, me, efi] = await others, came = await flagged, flag = came.lost && had ? { ...had, lost: true, broke: came.broke } : came;   // (the present's: as far as it went last)
    const sv = {}, notes = [];
    const bm = stack(fg.cols, 0, 4), b4 = new Float32Array(fg.n * 4);
    for (let i = 0; i < fg.n; i++) { b4[i * 4] = bm[i * 4 + 1]; b4[i * 4 + 1] = bm[i * 4 + 2]; b4[i * 4 + 2] = bm[i * 4 + 3]; b4[i * 4 + 3] = bm[i * 4]; }
    sv.fgm = set({ t: [f64(fg.t), 1], b: [b4, 4] });
    // the spectra: the sweep chosen per record by how many channels are live (Helios's spectrogram(sweeps:)); a record
    // whose count has no verified table is left blank. All of this is for a sample whose own energies the L2 file has not given (`own`). The tables are THEMIS-A's; each other probe's ESA energies are these times one factor per
    // species, in every mode and in GMOM's ESA part (Helios's themisESAScale, read from each probe's L2 files).
    const CAL = { ion: { B: 0.97531, C: 0.98700, D: 0.97531, E: 0.97271 }, elec: { B: 0.98247, C: 0.99381, D: 0.98247, E: 0.98350 } };
    // ESA measures with three energy sweeps, and the archive sends all of them in the same channels: the values do not show which one
    // it was. The L2 file flags the solar-wind sweep for every spin, and MOM's data quality marks the low-energy one: its bit 4 for the electrons, bit 8
    // for the ions. The flag changes with the file's own energies, to the sample (ARTEMIS-P2, 2009-10-16 18:40:02). So no sweep is taken from the date
    const nearest = (r, within) => (t) => {                     // the value of the record nearest t, none as far from it as `within`
      let lo = 0, hi = r.n;
      while (lo < hi) { const m = (lo + hi) >> 1; if (r.t[m] < t) lo = m + 1; else hi = m; }
      const i = lo > 0 && (lo >= r.n || t - r.t[lo - 1] < r.t[lo] - t) ? lo - 1 : lo;
      return i < r.n && Math.abs(r.t[i] - t) < within ? r.cols[0][i] : NaN;
    };
    // What the records r say of the samples at these times: 1, 0, or NaN for nothing. A sample has a record at its own time (within 0.75 spin, for the
    // tags of two files can stand half a spin apart). One without takes what the samples before and after it have, none from `far` s or more (5 minutes),
    // and nothing where those differ. A record that stands in a gap of the samples can be wrong and is not used (ARTEMIS-P1, 2008-08-15 12:23:58: not
    // the solar wind's sweep, by the flag; the samples on both sides of the gap were measured with it)
    const ofSamples = (r, times, say, far = 300) => {
      const own = times.map(nearest(r, 0.75 * spin)).map(say), n = own.length, before = [], after = [];
      const at = (k, i) => (k >= 0 && k < n && Math.abs(times[k] - times[i]) < far ? own[k] : NaN);
      for (let i = 0, k = -1; i < n; i++) { if (own[i] >= 0) k = i; before[i] = at(k, i); }
      for (let i = n - 1, k = n; i >= 0; i--) { if (own[i] >= 0) k = i; after[i] = at(k, i); }
      return before.map((x, i) => (x === after[i] || !(after[i] >= 0) ? x : x >= 0 ? NaN : after[i]));
    };
    // a flag that differs from both its neighbors for one spin is taken as theirs: at a change of sweep the spin that full mode sends can carry the
    // other sweep's flag (ARTEMIS-P2, 2009-10-16 18:36:36: its counts and temperature are those of the spins beside it).
    // Fill beside it is no flag, and one 5 minutes away or more does not stand beside it
    const f = flag.n ? flag.cols[0] : [], beside = (i, k) => (f[k] === 0 || f[k] === 1) && Math.abs(flag.t[k] - flag.t[i]) < 300;
    const flags = Float64Array.from(f, (x, i) => (i > 0 && i + 1 < f.length && f[i - 1] === f[i + 1] && beside(i, i - 1) && beside(i, i + 1) ? f[i - 1] : x));
    const inView = (t) => t >= 0 && t <= SPAN;
    const zero = () => ({ all: 0, blank: 0, noTable: 0, noQuality: 0 }), seenOf = { dis: zero(), des: zero() };   // of the ion and the electron samples in the window. blank: of an unknown sweep; noTable: with a number of channels that the page has no energies for
    const bareOf = { dis: null, des: null };                  // { t, why } of an answer of which no sample is drawn, for the files
    // o.full: full mode's electrons. Their 15 channels are the magnetosphere's sweep alone, whatever the flag and the quality say; of the 32, the highest is sent first and is
    // always empty, and a sample counts only with all of the others.
    // o.own: esaOwn's function. A sample that it knows stands at its own energies, every channel that has one, whatever the flags say.
    const spectra = (r, off, tables, sp, o = {}) => {
      const n = r.n, nc = (o.nc || 32), flux = new Float32Array(n * 32).fill(NaN), eidx = new Uint8Array(n), tabs = [], keys = [], top = [], sweeps = [], tabled = new Uint8Array(n), unsure = new Uint8Array(n), why = new Uint8Array(n), seen = zero();
      const ion = sp === "dis", cal = CAL[ion ? "ion" : "elec"][L] || 1;
      let used = 0;
      const lastOf = (i) => { for (let c = nc - 1; c >= 0; c--) if (r.cols[off + c] && isFinite(r.cols[off + c][i])) return c; return -1; };   // the sweep: its last live column (Helios)
      // What the archive says of each sample's sweep: solar, by the flag, and low, by MOM's quality of its species; 1, 0, or NaN for nothing. The ions'
      // solar-wind sweep has 16 channels and the others have 24 or 32: those need no flag. 16 do (the magnetosphere's sweep has a rare mode of 16 with
      // other energies; it is not drawn). One of 16 without a flag of its own takes what the others of 16 near it have, or else what all samples near it have
      const timesOf = (is) => Array.from(r.t, (t, i) => { const k = lastOf(i) + 1; return k && is(k) ? t + (o.shift || 0) : NaN; }), needsFlag = (k) => !tables.magnetosphere[k] || !!tables["solar-wind"][k];
      const flagOf = (is) => ofSamples({ n: flag.n, t: flag.t, cols: [flags] }, timesOf(is), x => (x === 0 || x === 1 ? x : NaN), o.far), all = o.sweeps && flagOf(() => true);
      const solar = o.sweeps && flagOf(needsFlag).map((x, i) => (isFinite(x) ? x : all[i]));
      const low = o.sweeps && ofSamples(ion ? mi : me, timesOf(() => true), q => (Number.isInteger(q) && q >= 0 && q < 128 ? +((q & (ion ? 8 : 4)) > 0) : NaN), o.far);   // (the team defines seven bits, 1 to 64: fill, a fraction or 128 and more is no word of the quality's)
      const sweepOf = (i, k) => (o.full && k === 15 ? "magnetosphere" : needsFlag(k) && solar[i] === 1 ? "solar-wind" : low[i] === 1 ? "low-energy" : solar[i] === 0 || !needsFlag(k) ? "magnetosphere" : null);   // null: the archive does not say
      for (let i = 0; i < n; i++) {
        const row = []; for (let c = 0; c < nc; c++) row.push(r.cols[off + c] ? r.cols[off + c][i] : NaN);
        const mine = o.own && o.own(r.t[i]);
        if (mine && mine.c.some(c => isFinite(row[c])) && (keys.includes(mine) || tabs.length < 200)) {   // (a table's number is a byte)
          let k = keys.indexOf(mine);
          if (k < 0) { keys.push(mine); tabs.push(mine.e); top.push(-1); sweeps.push("own"); k = tabs.length - 1; }
          eidx[i] = k; tabled[i] = 1; used++; if (inView(r.t[i])) seen.all++;
          mine.c.forEach((c, j) => { if (isFinite(row[c])) { flux[i * 32 + j] = row[c]; top[k] = Math.max(top[k], j); } });
          continue;
        }
        const last = lastOf(i), sweep = o.sweeps && last >= 0 ? sweepOf(i, last + 1) : "", of = sweep === "" ? tables : tables[sweep];
        unsure[i] = +(L === "A" && sweep === "magnetosphere" && !isFinite(low[i]) && !(o.full && last === 14));   // the low-energy sweep, for all that is known
        if (sweep !== "" && inView(r.t[i])) { seen.all++; if (!of) seen.blank++; else seen.noQuality += unsure[i]; }
        let tab = of && of[last + 1];
        if (sweep !== "" && of && !tab && inView(r.t[i])) seen.noTable++;
        if (sweep !== "" && last >= 0) why[i] = !of ? 1 : !tab ? 2 : 3;   // why it is not drawn, for the files: its sweep, its number of channels, a channel without a value
        if (!tab || (o.full && last === 31 && (isFinite(row[0]) || !row.slice(1).every(isFinite)))) continue;
        let vals = row.slice(0, last + 1);
        if (o.desc) { vals.reverse(); tab = tab.slice(-vals.length); }    // each value in its own channel, gaps kept (sent from the top channel down)
        if (!(tab[0] > 0)) { tab = tab.slice(1); vals = vals.slice(1); }  // (the low-energy sweep's lowest channel)
        if (o.below) { const k = tab.filter(e => e < o.below).length; tab = tab.slice(0, k); vals = vals.slice(0, k); }   // GMOM cropped to ESA
        const key = `${tab.length}:${tab[0]}`;
        let k = keys.indexOf(key);
        if (k < 0) { keys.push(key); tabs.push(tab); top.push(o.full && last === 31 ? tab.length - 2 : -1); sweeps.push(sweep); k = tabs.length - 1; }
        eidx[i] = k; tabled[i] = 1; why[i] = 0; used++;
        for (let c = 0; c < Math.min(tab.length, vals.length, 32); c++) { flux[i * 32 + c] = vals[c]; if (isFinite(vals[c])) top[k] = Math.max(top[k], c); }   // (a flux of 0 is a value)
      }
      if (used || !seenOf[sp].all) { Object.assign(seenOf[sp], seen); bareOf[sp] = used ? null : { t: r.t, why }; }
      if (!used) return null;
      // (past a short table's top full mode's 15 channels go on in their own steps: others reach higher, and the last must end at its own edge)
      const etab = new Float32Array(tabs.length * 32), pad = (tb, k) => (o.full || o.own ? (tb[tb.length - 1] / tb[tb.length - 2]) ** k : 1 + 1e-3 * k);
      tabs.forEach((tb, k) => { for (let c = 0; c < 32; c++) etab[k * 32 + c] = (c < tb.length ? tb[c] : tb[tb.length - 1] * pad(tb, c - tb.length + 1)) * (sweeps[k] === "own" ? 1 : cal); });
      // channels without a value at every record (the dead top one) stay off the axis, as Helios drops them
      return { spec: [spec8(flux, n, 32, sp), 32], etab: [etab, 32], eidx: [eidx, 1], etabN: top.map((t, k) => Math.max(2, t + 1)), t: r.t, tabled, unsure, why, sweeps: o.sweeps ? sweeps : null };
    };
    // the length of a spin: the step of FGM's fits, one a spin
    const step = (t) => { const d = t.slice(1).map((x, i) => x - t[i]).sort((p, q) => p - q); return d[d.length >> 1]; };
    const spin = [fg, ir, er, mi, me].map(r => step(r.t)).find(s => s > 2 && s < 6) || 3;
    /** ESA's spectra of a species in reduced and in full mode, as far as the samples' energies are known by now. */
    const reduced = (sp) => { const ion = sp === "dis", r = ion ? ir : er; return inside(r) ? spectra(r, 2, ion ? { magnetosphere: { 32: ION32, 31: ION32, 24: ION24, 23: ION24 }, "solar-wind": { 16: ION_SOLAR, 15: ION_SOLAR }, "low-energy": { 32: ION32_LOW, 31: ION32_LOW, 24: ION24_LOW, 23: ION24_LOW } }
        : { magnetosphere: { 32: ELEC32, 31: ELEC32 }, "solar-wind": { 32: ELEC_SOLAR, 31: ELEC_SOLAR }, "low-energy": { 32: ELEC_LOW, 31: ELEC_LOW.slice(1) } }, sp, { desc: true, sweeps: true, own: own.red.has[ion ? "peir" : "peer"] }) : null; };
    const FAR = 480e3, fulls = {}, whole = (sp) => { const ion = sp === "dis", fu = fulls[sp]; return fu ? spectra(fu, 0, ion ? { magnetosphere: { 32: ION32 }, "solar-wind": { 16: ION_SOLAR }, "low-energy": { 32: ION32_LOW } }
      : { magnetosphere: { 15: ESAF_E15, 32: ELEC32 }, "solar-wind": { 32: ELEC_SOLAR }, "low-energy": { 32: ELEC_LOW } }, sp, { nc: fu.cols.length, desc: true, sweeps: true, full: !ion, far: FAR / 1000, own: own.full && own.full.has[ion ? "peif" : "peef"] }) : null; };
    const fallbackSpec = async (sp) => {
      const ion = sp === "dis", red = reduced(sp);
      const as = (S, src) => S && { t: S.t, S, src, seen: { ...seenOf[sp] } };   // (seen: another set can be looked at, and not drawn)
      const noFlag = () => flag.lost && seenOf[sp].blank > 0;       // GMOM needs the flag too, and full mode in its place would pass the loss over
      const fromGMOM = async () => {
        if (noFlag()) return null;
        const gm = await later(`${P} GMOM ${ion ? "ion" : "electron"} spectra`, hapi(`TH${L}_L2_GMOM@${ion ? 2 : 3}`, [`th${l}_pt${ion ? "i" : "e"}rf_en_eflux`], a, b, true).then(seen, missed));
        const g = inside(gm) ? spectra(gm, 0, ion ? { magnetosphere: { 40: GMOM_I40, 48: GMOM_I48 }, "solar-wind": { 32: GMOM_I32_SOLAR }, "low-energy": { 40: GMOM_I40_LOW, 48: GMOM_I48_LOW } }
          : { magnetosphere: { 46: GMOM_E46 }, "solar-wind": { 46: GMOM_E46_SOLAR } }, sp, { nc: gm.cols.length, below: ion ? 24000 : 26900, sweeps: true, shift: spin / 2 }) : null;
        return orElse(gm, as(g, "GMOM (its ESA range)"), "", fromFull, `${key} ${sp} GMOM`);
      };
      const fromFull = async () => {
        if (noFlag()) return null;
        // full mode: a sample every 32nd or 128th spin (up to 430 s apart), each drawn until the next, so the next one after the window too
        const fu = await later(`${P} ESA full-mode ${ion ? "ion" : "electron"} spectra`, hapi(`TH${L}_L2_ESA@${ion ? 0 : 1}`, [`th${l}_pe${ion ? "i" : "e"}f_en_eflux`], a - FAR, b + FAR, true).then(seen, missed));
        if (inside(fu)) fulls[sp] = fu;
        return as(whole(sp), "ESA full mode");
      };
      const drawn = await orElse(ion ? ir : er, as(red, "ESA reduced mode"), "", fromGMOM, `${key} ${sp}`);
      if (!drawn) return [null, null];
      Object.assign(seenOf[sp], drawn.seen);
      return [drawn.S, drawn.src];
    };
    // the moments: MOM, screened; where CDAWeb's MOM is degenerate (< 5 % of a 3-s cadence — Helios then reads the
    // Berkeley archive, which a browser cannot), ESA reduced mode. T: MOM t3_mag → ESA full magt3 → ESA full t3 (scalar).
    const expected = (b - a) / 3000, degenerate = (k) => k < Math.max(3, 0.05 * expected);
    const moments = async (m, r, ion) => {
      const drop = ion ? 8 | 64 : 1 | 4 | 64, sp = ion ? "i" : "e", who = ion ? "ion" : "electron";
      const live = m && m.n ? Array.from({ length: m.n }, (_, i) => i).filter(i => isFinite(m.cols[1][i])) : [];
      const own = degenerate(live.length) ? null : { t: live.map(i => m.t[i]) };
      let out, onMOM = false;
      if (await orElse(m, own, `The ${who} moments are from ESA's reduced mode, in place of MOM's.`, async () => r, `${key} ${sp} moments`) === own && own) {
        const word = (i) => { const q = m.cols[0][i]; return q >= 0 && q < 128 ? Math.round(q) : 0; };   // (0: also where the quality says nothing)
        const keep = live.filter(i => (word(i) & drop) === 0);
        const flagged = live.length - keep.length, cold = live.filter(i => word(i) & 32).length, photo = live.filter(i => word(i) & 16).length;
        const pct = (k) => { const p = 100 * k / Math.max(1, live.length); return p < 1 ? "<1 %" : `${p.toFixed(0)} %`; };
        if (flagged) notes.push(`MOM quality flags: dropped ${who} moments ${ion ? "in ESA low-energy mode or a maneuver" : "with no spacecraft potential, in low-energy mode or a maneuver"} (${pct(flagged)} of ${who} records).`);
        if (ion && cold) notes.push(`Kept but flagged: Nᵢ > 2 Nₑ, possible cold ions (${pct(cold)}).`);
        if (!ion && photo) notes.push(`Kept but flagged: Nₑ > 2 Nᵢ, possible photoelectrons (${pct(photo)}).`);
        const pick = (j) => Float32Array.from(keep, i => m.cols[j][i]);
        const v = new Float32Array(keep.length * 3), t3 = [];
        keep.forEach((i, k) => { for (let c = 0; c < 3; c++) { v[k * 3 + c] = m.cols[2 + c][i]; } t3.push([m.cols[5][i], m.cols[6][i], m.cols[7][i]]); });
        out = { t: [Float32Array.from(keep, i => m.t[i]), 1], n: [pick(1), 1], v: [v, 3] };
        onMOM = t3.some(x => x.every(isFinite));
        if (onMOM) out.t3 = t3;
      } else {
        if (r.n) notes.push(away(m) ? `CDAWeb did not send MOM's ${who} moments; they are ESA reduced-mode moments here.` : `CDAWeb's MOM had no usable ${who} moments in this window; they are ESA reduced-mode moments here (Helios reads the THEMIS archive at UC Berkeley instead).`);
        out = { t: [f64(r.t), 1], n: [f32(r.cols[0]), 1], v: [stack(r.cols, 37, 3), 3] };
        const t3 = Array.from({ length: r.n }, (_, i) => [r.cols[34][i], r.cols[35][i], r.cols[36][i]]);
        if (t3.some(x => x.every(isFinite))) out.t3 = t3;
      }
      const S = set({ t: out.t, n: out.n, v: out.v });
      const fa = (T, tt) => { const k = T.length, tpar = new Float32Array(k), tperp = new Float32Array(k); T.forEach((x, i) => { tpar[i] = x[2]; tperp[i] = 0.5 * (x[0] + x[1]); }); return { tt: f64(tt), tpar, tperp }; };
      let tf = out.t3 ? fa(out.t3, out.t[0]) : null, scalar = null;
      if (!tf) {                                              // ESA full mode: magt3, then the diagonalized t3 as a scalar
        const e = await later(`${P} ESA full-mode ${ion ? "ion" : "electron"} temperatures`, hapi(`TH${L}_L2_ESA@${ion ? 0 : 1}`, [`th${l}_pe${sp}f_t3`, `th${l}_pe${sp}f_magt3`], a, b, true).then(seen, missed));
        const mg = [], eg = [];
        for (let i = 0; i < e.n; i++) { const M = [e.cols[3][i], e.cols[4][i], e.cols[5][i]], G = [e.cols[0][i], e.cols[1][i], e.cols[2][i]]; if (M.every(isFinite)) mg.push([e.t[i], M]); if (G.every(isFinite)) eg.push([e.t[i], G]); }
        if (mg.length) { tf = fa(mg.map(x => x[1]), mg.map(x => x[0])); notes.push(`T${ion ? "ᵢ" : "ₑ"}: ESA full-mode field-aligned temperatures (MOM ${away(m) ? "did not come" : "has none here"}).`); }
        else if (eg.length) { scalar = { t: f32(eg.map(x => x[0])), v: Float32Array.from(eg, x => (x[1][0] + x[1][1] + x[1][2]) / 3) }; notes.push(`T${ion ? "ᵢ" : "ₑ"}: ESA t3's eigenvalues as a scalar (trace/3), not ∥/⊥ — they are not field-aligned.`); }
      }
      // T on its own clock when it is not MOM's (the panels read tpar/tperp against S.t)
      if (tf && tf.tt.length === S.t.length && tf.tt.every((x, i) => x === S.t[i])) { S.tpar = tf.tpar; S.tperp = tf.tperp; S.cols.tpar = S.cols.tperp = 1; }
      else if (tf) sv[`t${sp}`] = set({ t: [tf.tt, 1], tpar: [tf.tpar, 1], tperp: [tf.tperp, 1] });
      if (scalar) sv[`t${sp}`] = set({ t: [scalar.t, 1], tsc: [scalar.v, 1] });
      return S;
    };
    // moments and spectra keep their own clocks: the moments as dis/des, the spectra as isp/esp
    const from = { dis: [null, null], des: [null, null] }, redWas = own.red.is;   // each species' spectra, and the product they are from; whether reduced mode's energies were here for them
    [from.dis, from.des] = await Promise.all([fallbackSpec("dis"), fallbackSpec("des")]);
    const FULL = "ESA full mode", used = Object.keys(fulls).filter(sp => !from[sp][1] || from[sp][1] === FULL);
    if (used.length) own.full = energiesOf(Object.fromEntries(used.map(sp => [sp === "dis" ? "peif" : "peef", fulls[sp]])), a - FAR, b + FAR);
    sv.dis = await moments(mi, ir, true); sv.des = await moments(me, er, false);
    // ESA's tag is the center of the sample, and a sample is one spin, also where full mode sends one of 32 or 128 (the L2
    // files, ions and electrons: "marks center time of data sample", *_delta_time 2.74 to 3.36 s). GMOM's file says the same,
    // but its tag is the start of the spin: it stands half a spin before ESA's for the same spin (THEMIS-D 2026-08-30, 1.681 of
    // 3.362 s; ARTEMIS-P1 2011-07-31, 1.840 of 3.680 s). CDAWeb does not serve the length, so `spin` is used. hso.js's
    // cadence() places each sample by it
    const withN = ({ etabN, t, tabled, unsure, why, sweeps, ...rest }, src) => Object.assign(set({ t: [f64(t), 1], ...rest }), { etabN, tabled, unsure, why, sweeps, fillGaps: true, mid: spin, slow: true, starts: /^GMOM/.test(src) });
    /** The sets of the species in `of`. ownIs: what became of the samples' own energies (not for GMOM, whose file is another one). */
    const setsOf = (of) => Object.fromEntries(of.filter(sp => from[sp][0]).map((sp) => { const [S, src] = from[sp]; return [sp === "dis" ? "isp" : "esp", Object.assign(withN(S, src), { ownIs: /^GMOM/.test(src) ? null : (src === FULL ? own.full : own.red).is })]; }));
    Object.assign(sv, setsOf(["dis", "des"]));
    const sourceNotes = () => [["dis", "Ion", ir], ["des", "Electron", er]].flatMap(([sp, Who, r]) => {
      const src = from[sp][1], other = src && src !== "ESA reduced mode";
      inPlace(r, other ? `The ${Who.toLowerCase()} spectrogram is from ${src}, in place of ESA's reduced mode.` : "");
      return other ? [`${Who} spectrogram from ${src}: ESA reduced mode ${away(r) ? "did not come" : "has none here"}.`] : [];
    });
    sv.des.j = current(sv.dis.t, sv.dis.v, sv.des.t, sv.des.n, sv.des.v); sv.des.cols.j = 3;
    if (efi && efi.n) sv.efi = set({ t: [f64(efi.t), 1], e: [stack(efi.cols, 0, 3), 3] });
    // temperatures on a clock of their own, or a scalar, read from their own sets
    const relabel = { ionSpec: { spec: "isp" }, elecSpec: { spec: "esp" } };
    const tKind = (sp, name, sub) => (sv[`t${sp}`] && sv[`t${sp}`].tsc
      ? { title: "T (ESA t3, scalar)", lines: [{ ds: `t${sp}`, name: "tsc", c: 0, color: "#000000", label: `T_{${sub}}` }] }
      : sv[`t${sp}`] ? { lines: [{ ds: `t${sp}`, name: "tperp", c: 0, color: "#d90d0d", label: `T_{${sub}⊥}` }, { ds: `t${sp}`, name: "tpar", c: 0, color: "#001af2", label: `T_{${sub}∥}` }] } : null);
    const ti = tKind("i", "ti", "i"), te = tKind("e", "te", "e");
    if (ti) relabel.ti = ti;
    if (te) relabel.te = te;
    const label = { B: "ARTEMIS-P1", C: "ARTEMIS-P2" }[L] || `THEMIS-${L}`;
    /** Whether the energies of one of a species' answers (reduced mode's, full mode's) are in the state `is`. */
    const fileOf = (sp, is) => (inside(sp === "dis" ? ir : er) && own.red.is === is) || !!(fulls[sp] && own.full && own.full.is === is);
    // What is said over the figure and in the notes, with `sv` drawn: said again when the samples' own energies have come, or have not
    const told = (sv) => {
      const both = [["ion", seenOf.dis, mi, sv.isp, "dis"], ["electron", seenOf.des, me, sv.esp, "des"]], lack = (s) => s.all > 0 && s.blank + s.noTable === s.all;   // (none of its samples has energies)
      const left = both.filter(([, s]) => s.blank || lack(s)), taken = both.filter(([, s, , drawn]) => drawn && s.noQuality && !lack(s));
      const noPlasma = !sv.isp && !sv.esp && !sv.dis.t.length && !sv.des.t.length && !left.length, wait = left.some(([, , , , k]) => fileOf(k, "waits")), noOwn = !wait && left.some(([, , , , k]) => fileOf(k, "lost"));
      const names = (q) => q.map(([w]) => w).join(" and "), out = left.filter(([, s]) => lack(s)), odd = out.filter(([, s]) => s.noTable), dark = left.filter(([, s]) => s.blank), asIf = taken.filter(([, , m]) => m.lost), cutOff = taken.filter(([, , m]) => !m.lost && m.short), untold = taken.filter(([, , m]) => !m.lost && !m.short);
      const some = (q, of = "noQuality") => q.map(([w, s]) => `${s[of] === s.all ? "the" : `${s[of]} of ${s.all}`} ${w}`).join(" and "), count = (q, f) => q.reduce((n, [, s]) => n + f(s), 0);
      const banner = noPlasma && (unheard || broken) ? `No ${label} plasma data came for this window.`   // (what did not come, and why: shortNote)
        : noPlasma ? `CDAWeb has no ${label} plasma data in this window (no MOM, ESA or GMOM records). Where CDAWeb's copy of a day is broken, Helios reads the THEMIS archive at UC Berkeley instead; that archive does not accept requests from a web page.`
        : [dark.length && (flag.broke ? "CDAWeb's answer with the flag of ESA's energy sweep broke off." : flag.lost && "CDAWeb did not answer the request for the flag of ESA's energy sweep."),
          noOwn && "CDAWeb did not send the energies of the L2 file.",
          out.length && `The ${names(out)} ${out.length > 1 ? "spectrograms are" : "spectrogram is"} ${wait ? "not drawn yet" : "left out"}.`,
          ...left.filter(q => !out.includes(q)).map(([w, s]) => `${s.blank} of ${s.all} ${w} samples ${s.blank > 1 ? "are" : "is"} not drawn${wait ? " yet" : ""}.`),
          (dark.length || wait) && `The energies of ${count(left, s => (lack(s) ? s.all : s.blank)) > 1 ? "these samples" : "this sample"} ${wait ? "are still loading" : "are not known"}.`,
          odd.length && !wait && `The page has no energies for the number of channels of ${some(odd, "noTable")} ${count(odd, s => s.all) > 1 ? "samples" : "sample"}.`,
          asIf.length && `CDAWeb did not answer the request for MOM's data quality. The quality marks ESA's low-energy sweep. The ${asIf.some(q => left.includes(q)) ? "other " : ""}${names(asIf)} samples are drawn as if that sweep was not used.`,
          cutOff.length && `MOM's data quality did not come for ${some(cutOff)} samples. The quality marks ESA's low-energy sweep. These samples are drawn as if that sweep was not used.`,
          untold.length && `The archive does not say whether ${some(untold)} samples were measured with ESA's low-energy sweep. They are drawn at the energies of the magnetosphere's sweep.`].filter(Boolean).join(" ") || null;
      const again = noPlasma ? unheard : !!(dark.length && flag.lost || noOwn || asIf.length);   // the banner's button asks again (hso.js)
      const more = [...notes, ...sourceNotes()];
      // the samples of a spectrogram that is left out, for the files and their button
      const bare = Object.fromEntries([["isp", "dis"], ["esp", "des"]].filter(([ds, sp]) => !sv[ds] && bareOf[sp]).map(([ds, sp]) => [ds, { ...bareOf[sp], waits: fileOf(sp, "waits") }]));
      return { banner, again, bare, notes: "THEMIS L2 (UC Berkeley) via CDAWeb HAPI, live, as Helios reads them: FGM; moments from MOM (spin cadence, non-Q, screened by its quality bits) with field-aligned temperatures; E from FIT; spectra from ESA reduced mode, then GMOM, then ESA full mode. ESA's energies are each sample's own, from the L2 file. Where that does not give them, and for GMOM, they are those of the sweep that ESA used: the magnetosphere's, the solar wind's or the low-energy one." + (more.length ? " " + more.join(" ") : "") };
    };
    // the samples' own energies, where the figure did not have them yet: its spectra once more. The flags' rule may have left all samples of reduced
    // mode out and sent the window to another product: they take their place again
    const redraw = async (E) => {
      await E.done;
      const of = ["dis", "des"].filter((sp) => {
        const r = sp === "dis" ? ir : er, src = from[sp][1], red = E === own.red, S0 = sv[sp === "dis" ? "isp" : "esp"], its = src === (red ? "ESA reduced mode" : FULL);
        if (its && S0) S0.ownIs = E.is;                        // (what a saved file says, where nothing else changes)
        // a product that stands in for one whose answer broke off stays (orElse)
        if (E.is !== "came" || !(its || !src || (red && !r.short))) return false;
        const S = red ? reduced(sp) : whole(sp); if (S) from[sp] = [S, red ? "ESA reduced mode" : FULL];
        return !!S;
      });
      const sets = setsOf(of);
      return { ...sets, says: told({ ...sv, ...sets }) };
    };
    // those that came while the window waited for something else (GMOM's spectra, a temperature) are drawn before it opens
    const steps = [];
    for (const [E, was] of [[own.red, redWas], [own.full, "waits"]]) if (E && E.is === "waits") steps.push(E); else if (E && E.is !== was) { const { says, ...sets } = await redraw(E); Object.assign(sv, sets); }
    const due = [["isp", "dis"], ["esp", "des"]].filter(([ds, sp]) => !sv[ds] && fileOf(sp, "waits")).map(([ds]) => ds), first = told(sv);
    const next = (k) => (k < steps.length ? redraw(steps[k]).then(x => (k + 1 < steps.length ? { ...x, later: next(k + 1) } : x)) : null);
    return { sv, bu: null, kind: "tha", label, relabel, ...first, due, later: next(0), empty: !fg.n && !ir.n && !sv.isp };
  }
  // ───────────────────────── Cluster ─────────────────────────
  // Helios's Cluster data-quality rules (ClusterCIS.swift)
  const CIS_FLUX_CEILING = 1e10, MAX_N = 1000, MAX_T_MK = 1160.45;
  const unfill = (x) => (isFinite(x) && Math.abs(x) < 1e30 ? x : NaN);
  /** A record outside physical bounds: N, V and T come from one distribution, so one absurd value drops the set. */
  const plausible = (n, v, ta, te, vmax) => !((isFinite(n) && !(n > 0 && n < MAX_N)) || (v && v.every(isFinite) && !(Math.hypot(...v) <= vmax)) ||
    [ta, te].some(t => isFinite(t) && !(t > 0 && t <= MAX_T_MK)));
  /** Isolated density dropouts: a record more than 20× below the median of the others within ±60 s (at least two). */
  function dropouts(t, n) {
    const out = new Set();
    for (let i = 0; i < t.length; i++) {
      if (!isFinite(n[i])) continue;
      const o = [];
      for (let k = i - 1; k >= 0 && t[i] - t[k] <= 60; k--) if (isFinite(n[k])) o.push(n[k]);
      for (let k = i + 1; k < t.length && t[k] - t[i] <= 60; k++) if (isFinite(n[k])) o.push(n[k]);
      if (o.length < 2) continue;
      o.sort((x, y) => x - y);
      const m = o.length % 2 ? o[o.length >> 1] : (o[o.length / 2 - 1] + o[o.length / 2]) / 2;
      if (n[i] * 20 < m) out.add(i);
    }
    return out;
  }
  /** One CIS 1-D spectrum, energies ascending: glitches above 10¹⁰ and the unswept half of a half-sweep record go to NaN;
   *  zeros stay zeros, drawn blank (clean1D, zerosBlank). */
  function cleanCIS(flux, n, nc) {
    for (let i = 0; i < n * nc; i++) if (isFinite(flux[i]) && flux[i] > CIS_FLUX_CEILING) flux[i] = NaN;
    const h = nc >> 1, low = [...Array(h).keys()], high = low.map(j => nc - h + j), orig = flux.slice();
    const at = (i, j) => orig[i * nc + j];
    const populated = (k, idx) => k >= 0 && k < n && idx.filter(j => at(k, j) > 0).length >= 3;
    for (let i = 0; i < n; i++)
      for (const [miss, other] of [[low, high], [high, low]])
        if (miss.every(j => at(i, j) === 0) && other.some(j => at(i, j) > 0) && (populated(i - 1, miss) || populated(i + 1, miss)))
          for (const j of miss) flux[i * nc + j] = NaN;
    return flux;
  }
  async function cluster(key) {
    const N = +key.slice(1), C = `C${N}`, [a, b] = window_, none = { t: [], cols: [], n: 0 };
    // the ion spectrogram: HIA on C1/C3, CODIF H⁺ on C4, none on C2 (clusterIonSpectrogram)
    const specId = N === 1 || N === 3 ? [`${C}_CP_CIS-HIA_HS_1D_PEF`, `flux__${C}_CP_CIS_HIA_HS_1D_PEF`] : N === 4 ? ["C4_CP_CIS-CODIF_H1_1D_PEF", "flux__C4_CP_CIS_CODIF_H1_1D_PEF"] : null;
    // ESA's own warnings for the PEACE data, as its archive sends them: the window shows them (hso.js Panel.warnings)
    const warnings = [], heard = (ws) => { for (const w of ws) if (!warnings.some(x => x.from === w.from && x.to === w.to && x.text === w.text && !!x.unread === !!w.unread && !!x.part === !!w.part)) warnings.push(w); };
    const peace = track(`Cluster-${N} PEACE spectrogram (ESA CSA)`, peaceSpectra(C, a, b, heard).then(S => S || { empty: true })).then(S => (S.empty ? null : S), () => null);
    const cisP = ["N_p", "N_O1", "N_He1", "N_He2", "N_HIA", "V_p_xyz_gse", "V_HIA_xyz_gse", "T_p_par", "T_p_perp", "T_HIA_par", "T_HIA_perp"].map(q => `${q}__${C}_PP_CIS`);
    const [fg, cis, pea, sp, bins] = await Promise.all([
      track(`Cluster-${N} FGM`, hapi(`${C}_CP_FGM_SPIN`, [`B_vec_xyz_gse__${C}_CP_FGM_SPIN`, `B_mag__${C}_CP_FGM_SPIN`], a, b, true)).catch(() => none),
      N === 2 ? none : track(`Cluster-${N} CIS`, hapi(`${C}_PP_CIS`, cisP, a, b, true)).catch(orNone(none)),
      track(`Cluster-${N} PEACE`, hapi(`${C}_PP_PEA`, [`N_e_den__${C}_PP_PEA`, `V_e_xyz_gse__${C}_PP_PEA`, `T_e_par__${C}_PP_PEA`, `T_e_perp__${C}_PP_PEA`], a, b, true)).catch(() => none),
      specId ? hapi(specId[0], [specId[1]], a, b, true).catch(() => none) : none,
      specId ? hapiBins(specId[0], specId[1], true).catch(() => null) : null,
    ]);
    const sv = { fgm: set({ t: [f64(fg.t), 1], b: [stack(fg.cols, 0, 4), 4] }) };
    const col = (r, k) => Float32Array.from(r.cols[k] || [], unfill);
    /** Moments from columns [n, v, T∥, T⊥] (T in MK), with the bounds and the dropout screen applied. */
    const moments = (r, [cn, cv, ca, ce], vmax) => {
      const n = col(r, cn), vx = col(r, cv), vy = col(r, cv + 1), vz = col(r, cv + 2), ta = col(r, ca), te = col(r, ce);
      const drop = dropouts(r.t, n), v = new Float32Array(r.n * 3);
      for (let i = 0; i < r.n; i++) {
        if (drop.has(i) || !plausible(n[i], [vx[i], vy[i], vz[i]], ta[i], te[i], vmax)) { n[i] = vx[i] = vy[i] = vz[i] = ta[i] = te[i] = NaN; }
        v[i * 3] = vx[i]; v[i * 3 + 1] = vy[i]; v[i * 3 + 2] = vz[i];
      }
      if (![n, vx, ta, te].some(c => c.some(isFinite))) return null;
      return set({ t: [f64(r.t), 1], n: [n, 1], v: [v, 3], tpar: [ta.map(x => x * MK_EV), 1], tperp: [te.map(x => x * MK_EV), 1] });
    };
    // the sensor is the spacecraft's (C1/C3 HIA, C4 CODIF), the other only when it alone has data
    let sensor = null;
    if (cis.n) {
      const any = (k) => col(cis, k).some(isFinite), hia = any(4), cod = any(0), prefersHIA = N === 1 || N === 3;
      sensor = prefersHIA ? (hia || !cod ? "HIA" : "CODIF") : (cod || !hia ? "CODIF" : "HIA");
      const m = moments(cis, sensor === "HIA" ? [4, 8, 13, 14] : [0, 5, 11, 12], 3000);
      if (m) sv.dis = m;
      // heavy-ion composition: O⁺, He⁺, He⁺⁺ densities, fill and ≤ 0 dropped rather than plotted; each species keeps only
      // the records it has, so its line joins them as Helios's composition chart does
      const ct = cis.t;
      [["cmpO", 1], ["cmpHe1", 2], ["cmpHe2", 3]].forEach(([k, c]) => {
        const v = col(cis, c), keep = [];
        for (let i = 0; i < cis.n; i++) if (v[i] > 0 && v[i] < MAX_N) keep.push(i);
        if (keep.length) sv[k] = set({ t: [Float64Array.from(keep, i => ct[i]), 1], v: [Float32Array.from(keep, i => v[i]), 1] });
      });
    }
    // PEACE moments: PP first, then CSA's ground-computed CP_PEA_MOMENTS for whatever lies past PP's last record (PP
    // ends 2023-12 on every spacecraft), screened together so a dropout is judged against its real neighbors
    let peaFromCSA = false, peaR = pea;
    if (b > PP_PEACE_END) {
      const csa = await track(`Cluster-${N} PEACE moments (ESA CSA)`, peaceMomentsCSA(C, a, b, heard).then(rs => Object.assign(rs, { empty: !rs.length }))).catch(() => []);
      let last = -Infinity;
      for (let i = 0; i < pea.n; i++) if (isFinite(unfill(pea.cols[0][i])) || isFinite(unfill(pea.cols[1][i]))) last = pea.t[i];
      const add = csa.filter(r => r[0] > last);
      if (add.length) {
        peaFromCSA = true;
        const t = [...Array.from(pea.t || []), ...add.map(r => r[0])], cols = [0, 1, 2, 3, 4, 5].map(k => Float64Array.from([...Array.from(pea.cols[k] || new Float64Array(pea.n).fill(NaN)), ...add.map(r => r[1 + k])]));
        peaR = { t: Float64Array.from(t), cols, n: t.length };
      }
    }
    if (peaR.n) { const m = moments(peaR, [0, 1, 4, 5], 10000); if (m) sv.des = m; }
    if (sp.n && !bins) lost(specId[0], a, b, new Error("its energies did not come"));
    if (sp.n && bins) {                                      // served high → low; ascending here
      const nc = bins.length, flux = new Float32Array(sp.n * nc);
      for (let i = 0; i < sp.n; i++) for (let c = 0; c < nc; c++) flux[i * nc + c] = sp.cols[nc - 1 - c] ? unfill(sp.cols[nc - 1 - c][i]) : NaN;
      cleanCIS(flux, sp.n, nc);
      if (flux.some(isFinite)) sv.isp = set({ t: [f64(sp.t), 1], spec: [spec8(flux, sp.n, nc, "dis", true), nc], etab: [Float32Array.from(bins.slice().reverse()), nc], eidx: [new Uint8Array(sp.n), 1] });
    }
    // PEACE's spectrogram comes from ESA's archive, which can take ten seconds and more: the window opens without it
    // and the row joins the figure when it lands (hso.js loadMission)
    const later = peace.then(esp => (esp ? { esp } : {}));
    if (sv.dis && sv.des) { sv.des.j = current(sv.dis.t, sv.dis.v, sv.des.t, sv.des.n, sv.des.v); sv.des.cols.j = 3; }
    const relabel = { ionSpec: { spec: "isp", label: N === 4 ? "CODIF H^{+}" : "HIA ions", title: N === 4 ? "CODIF H⁺ spectrogram" : "HIA ion spectrogram" } };
    const nothing = !Object.keys(sv).some(k => sv[k].t.length) && !shortNote(key);   // (PEACE's spectrogram, from ESA, can still come)
    return { sv, bu: null, kind: "c4", label: `Cluster-${N}`, relabel, later, due: ["esp"], empty: !fg.n, warnings,
             about: { esp: `ESA Cluster Science Archive product ${C}_CP_PEA_PITCH_SPIN_DEFlux. Each value is the mean over the pitch-angle bins that have data, weighted by their solid angle.` },
             banner: [nothing ? `No Cluster-${N} data for this window on CDAWeb.` : "",
               N === 2 ? "Cluster-2 carries no working CIS instrument: there are no ion density, velocity, temperature or ion-spectrogram panels for this spacecraft, at any epoch. The field and PEACE electron panels are unaffected." : ""].filter(Boolean).join(" ") || null,
             notes: `Cluster via CDAWeb HAPI, live, as Helios reads it: FGM spin; CIS prime-parameter moments ${sensor || !cis.short ? `from ${sensor || "no CIS sensor"}` : "(they did not come)"}` +
                    `${N === 2 ? " (Cluster-2 has no working CIS)" : ""} and CIS composition; PEACE prime-parameter moments; the ${N === 4 ? "CODIF H⁺" : "HIA"} ion spectrogram; ` +
                    "PEACE's pitch-angle DEFlux from ESA's Cluster Science Archive. Records outside physical bounds, isolated density dropouts and CIS glitch cells are dropped, as in Helios." +
                    (peaFromCSA ? " PEACE moments from CSA (CP_PEA_MOMENTS); CDAWeb's PP PEACE ends 2023-12." : "") };
  }

  // ───────────────────────── OMNI and the L1 monitors (Helios's HSODataClient choices) ─────────────────────────
  const KELVIN_EV = 8.617333e-5, thermalEV = (w) => 5.2197e-3 * w * w;    // K → eV; proton thermal speed (km/s) → eV
  const fillNaN = (col, fill) => (col ? Float32Array.from(col, x => (x >= fill * 0.999 || x <= -1e30 ? NaN : x)) : new Float32Array(0));
  /** One version of OMNI's 1-minute data over [a, b) in ms, read and checked by js/omni.js: { got, short }. A refused answer, or one that cannot be read, is a
   *  failure and rejects; "no data" is none, whichever status it comes with. One that broke off is there as far as it goes, and `short` says what is missing
   *  (shortNote). `P`: the view's, whose part(got) is told what there is while the rest is asked for. */
  async function omniOf({ id }, params, a, b, P = null) {
    await relay;
    const from = (t) => `${HAPI}/data?id=${id}&parameters=${params.join(",")}&time.min=${t}&time.max=${iso(b)}`, read = (u8) => (u8 ? Omni.read(textOf(u8), params, a, b) : Omni.empty());
    const o = { id, host: "CDAWeb", url: from(iso(a)), key: `${id}|${params}`, a, b, format: CSV, blank: !!P, first: !P, follow: (ms) => from(isoMs(ms)), P: P && { ...P, part: (u8) => P.part(read(u8)) },
      keep: (x) => hapiKeep(x) && read(x).state !== "failed",
      async bad(r) {
        const body = await bodyOf(r), said = Omni.status(textOf(body));
        if (said.state === "empty") return body;
        if (!P && r.status === 404 && said.code !== 1407) return null;   // (a window's readers: nothing under this address. 1407 is a name the archive has not)
        throw Object.assign(turnedDown(id, `${r.status}${/^HAPI/.test(said.why) ? ` (${said.why})` : ""}`, String(said.code)), { code: said.code });
      } };
    const { u8, short } = await records(o), got = read(u8);
    if (got.state === "failed" && !short) throw Object.assign(new Error(`${id}: ${got.why}`), P ? {} : { cuts: [missing(o, a, true, true)] });
    return { got, short };
  }
  /** A version of it over the span of OMNI's window, which the view asks for too: HRO without its PC index where the archive has not that name (1407). */
  const omniVersion = (V, P = null) => {
    const ask = (params) => omniOf(V, params, window_[0] - 3600e3, window_[1] + 3600e3, P);
    return ask(V.params).catch((e) => { if (e.code === 1407 && V.bare) return ask(V.bare); throw e; });
  };
  const omniAsked = [null, null], SHARED = 5000;            // the view's requests, HRO2's and HRO's: the window takes their answers, and asks by itself only past SHARED ms
  /** OMNI's 1-minute data at the bow shock's nose, as Helios's OMNI window rows (OmniPanel.rows): HRO2, and HRO where that has no value (Omni.join). */
  async function omniWindow() {
    let no = null;                                          // a version was refused
    const version = async (V) => {
      const asked = omniAsked[V === Omni.HRO2 ? 0 : 1];
      if (asked) await inTime(asked.catch(() => {}), SHARED);   // (what came is held: hold())
      try { const { got, short } = await omniVersion(V); return short ? withShort(Omni.cutShort(got, "the answer was cut short"), short) : got; } catch (e) {
        if (e.told) return Omni.empty(e.message);
        no = e; return withShort(Omni.failed(e.message || String(e)), e.cuts);
      }
    };
    let both;
    const [two, one] = await track("OMNI window", Promise.all([version(Omni.HRO2), version(Omni.HRO)]).then((r) => {
      both = Object.assign(r, { empty: r.every(x => x.state === "empty") });
      if (no && !r.some(x => x.rows.length)) throw no;
      return both;
    })).catch(() => both);                                  // (neither: failed in the list, and an empty window with a note)
    if (!WAITS.wind && both.some((x, k) => x.state === "usable" && Omni.lacks(windGot[k]) && !Omni.lacks(x))) askWind(true);   // (the view lacked it: it takes the answer held)
    if (one.state === "usable") inPlace(two, HRO_INSTEAD);
    const j = Omni.join(two, one), v = Omni.verdict(two, one), keys = [...Omni.FIELD, ...Omni.PLASMA, "ae", "symh", "pcn", "r0"];
    const S = set(Object.assign({ t: [Float64Array.from(j.ms, ms => sec(ms) + 30), 1] }, Object.fromEntries(keys.map(k => [k, [f32(j[k]), 1]]))));   // each record at the middle of its minute
    S.moved = ["OMNI's 1-minute records", 30];             // (a saved file says it)
    S.from = (key, i) => Omni.NAME[Omni.versionOf(j, key, i)];   // whose a value is, and which versions a range of the figure's rows holds
    S.drawn = (cols, from, to) => Omni.drawn(j, cols, T0 + from * 1000, T0 + to * 1000);
    const banner = v.status === "error" ? "No OMNI data came for this window." : null;
    return { sv: { omni: S }, bu: null, kind: "omni", label: "OMNI", empty: !j.n, ended: v.status === "none" ? v.say : null, banner,
             plain: true, note: (d) => banner || (d ? Omni.note(d, v) : ""),   // the figure's note, for the versions it shows
             notes: "OMNI 1-minute (NASA SPDF, via CDAWeb HAPI): IMF and plasma from the L1 monitors, time-shifted to the bow shock's nose. HRO2, the later processing, and HRO where HRO2 has no field, or no plasma within 2 minutes; a minute's plasma is always one version's. A step in a line where the version changes can be the change itself: nothing is smoothed. The PC index is HRO's. R₀ from Shue et al. (1998)." };
  }
  /** The Earth click's "Geomagnetic indices" window (Helios's GeoIndicesPanelView over fetchOmniIndices): ±3 days of
   *  OMNI's 1-min AE, AL, AU and SYM-H and its Mach pair, from the first of HRO2 and HRO with rows in the span, and the
   *  OMNI2 hourly Kp (one value per UTC 3-h block, stamped at the block's start) and Dst. The window opens at ±2 days. */
  const IDX_HALF = 3 * 86400, OMNI_SC = { 51: "Wind", 52: "Wind", 71: "ACE", 60: "Geotail", 50: "IMP 8" };
  async function indicesWindow() {
    const a = AT - IDX_HALF * 1000, b = AT + IDX_HALF * 1000, nil = { t: new Float64Array(0), cols: [], n: 0 };
    const omni = async (P) => {                              // HRO2, then HRO where HRO2 has nothing in the span, or ends in it
      const r2 = await hapi("OMNI_HRO2_1MIN", P, a, b, true).catch(orNone(nil)); let r1 = null;
      let r = await orElse(r2, r2, HRO_INSTEAD, async () => (r1 = await hapi("OMNI_HRO_1MIN", P, a, b, true).catch(orNone(nil))), `indices ${P}`);
      if (r === r2 && !r2.short && r2.n && r2.t[r2.n - 1] < sec(b) - 180) {
        r1 = await hapi("OMNI_HRO_1MIN", P, r2.t[r2.n - 1] * 1000 + T0 + 60e3, b, true).catch(orNone(nil));
        if (r1.n) r = { t: Float64Array.from([...r2.t, ...r1.t]), cols: P.map((_, k) => Float64Array.from([...r2.cols[k], ...r1.cols[k]])), n: r2.n + r1.n };
      }
      const short = [...(r2.short || []), ...((r1 && r1.short) || [])];
      return short.length ? withShort({ ...r }, short) : r;
    };
    const [ix, mach, k2] = await track("Geomagnetic indices (OMNI)", Promise.all([
      omni(["AE_INDEX", "AL_INDEX", "AU_INDEX", "SYM_H"]), omni(["IMF", "PLS", "Mach_num", "Mgs_mach_num"]),
      hapi("OMNI2_H0_MRG1HR", ["KP1800", "DST1800"], a, b, true).catch(orNone(nil))]));
    const keep = (r, j, ok) => { const t = [], v = []; for (let i = 0; i < r.n; i++) { const x = r.cols[j][i]; if (ok(x)) { t.push(r.t[i]); v.push(x); } } return set({ t: [f64(t), 1], v: [f32(v), 1] }); };
    const nT = (x) => isFinite(x) && Math.abs(x) < 30000, sv = {};
    if (ix.n) { sv.giAe = keep(ix, 0, nT); sv.giAl = keep(ix, 1, nT); sv.giAu = keep(ix, 2, nT); sv.giSymh = keep(ix, 3, nT); }
    if (mach.n) { sv.giMa = keep(mach, 2, x => x > 0 && x < 900); sv.giMms = keep(mach, 3, x => x > 0 && x < 99); }
    if (k2.n) {
      sv.giDst = keep(k2, 1, x => isFinite(x) && Math.abs(x) < 9999);
      const seen = new Set(), t = [], v = [];
      for (let i = 0; i < k2.n; i++) {                       // Kp × 10 in thirds; fill 99; the block's value twice → a staircase
        const c = k2.cols[0][i];
        if (!(c >= 0 && c < 99)) continue;
        const blk = Math.floor((T0 / 1000 + k2.t[i]) / 10800);
        if (seen.has(blk)) continue;
        seen.add(blk);
        const s0 = blk * 10800 - T0 / 1000, kp = Math.floor(Math.round(c) / 10) + Math.floor((Math.round(c) % 10) / 3) / 3;
        t.push(s0, s0 + 10799); v.push(kp, kp);
      }
      const o = t.map((_, i) => i).sort((p, q) => t[p] - t[q]);
      sv.giKp = set({ t: [Float32Array.from(o, i => t[i]), 1], v: [Float32Array.from(o, i => v[i]), 1] });
    }
    // who measured the wind behind M_A (OmniSourceSpan.summary): the distinct IMF and plasma monitors, in order
    const names = (j) => { const out = []; for (let i = 0; i < mach.n; i++) { const c = Math.round(mach.cols[j][i]), nm = c >= 1 && c !== 99 ? OMNI_SC[c] || `OMNI #${c}` : null; if (nm && !out.includes(nm)) out.push(nm); } return out.join(" → "); };
    const im = mach.n ? names(0) : "", pl = mach.n ? names(1) : "";
    const who = im && pl ? (im === pl ? `${im} (IMF & plasma)` : `${im} (IMF) · ${pl} (plasma)`) : im ? `${im} (IMF)` : pl ? `${pl} (plasma)` : "source not reported";
    // the rows for which OMNI has nothing are left out of the figure: they are named (what did not come has its own note)
    const none = [["AE", "giAe", ix], ["AL", "giAl", ix], ["AU", "giAu", ix], ["SYM-H", "giSymh", ix], ["Mach numbers", "giMa", mach], ["Dst", "giDst", k2], ["Kp", "giKp", k2]].filter(([, k, r]) => !r.short && !(sv[k] && sv[k].t.length)).map(x => x[0]);
    const lacks = none.length ? `OMNI has no ${none.length > 1 ? `${none.slice(0, -1).join(", ")} or ${none[none.length - 1]}` : none[0]} here.` : "";
    return { sv, bu: null, kind: "idx", label: "Geomagnetic indices", empty: !Object.keys(sv).length,
             span: [HALF - IDX_HALF, HALF + IDX_HALF], wm: 2880,
             banner: [mach.n ? `M_A from OMNI · ${who} · shifted to the bow-shock nose${lacks ? "." : ""}` : "", lacks].filter(Boolean).join(" ") || null,
             notes: "Geomagnetic indices, as Helios's Earth window: OMNI 1-minute AE, AL, AU and SYM-H and the Alfvén and magnetosonic Mach numbers (HRO2, and HRO where that has nothing or has ended), and OMNI2's hourly Kp (one value per 3-hour block) and Dst, via CDAWeb HAPI. OMNI's indices lag real time by weeks to months." };
  }
  const NCEI = "https://www.ncei.noaa.gov/cloud-access/space-weather-portal/api/v1/hapi/data";
  /** NCEI's HAPI (Helios's "spot:" route), parsed as CDAWeb's. */
  function ncei(id, params, a, b) { return atMiddle(id, a, b, (from, to) => nceiAtTags(id, params, from, to)); }
  function nceiAtTags(id, params, a, b) {
    const from = (t) => `${NCEI}?id=${id}&parameters=${params.join(",")}&time.min=${iso(t)}&time.max=${iso(b)}`;
    // (blank: where it has nothing, it answers with status 200 and no byte. It gives each answer's length, so a browser notices one that broke off there)
    return records({ id, host: "NOAA/NCEI", url: from(a), key: `${id}|${params}`, a, b, format: CSV, blank: true, follow: from, first: true, async bad(r) { throw turnedDown(`NCEI ${id}`, r.status, r.status === 400 ? await r.text().catch(() => "") : ""); } })
      .then(({ u8, short }) => withShort(parseCSV(id, textOf(u8), a, b), short));   // (NCEI answers like CDAWeb's HAPI)
  }
  /** One L1 monitor, as Helios's fetchAce / fetchWind / fetchDscovr: science products first, browse products where
   *  they stop. Rows: B (GSE), Nₚ, V (GSE), |V|, Tₚ. */
  async function l1Window(key) {
    const [a, b] = window_, name = { ace: "ACE", wind: "Wind", dscovr: "DSCOVR" }[key];
    let no = null; const or_ = (nil) => (e) => { if (!e.told) no = e; return orNone(nil)(e); };   // no: a set was refused
    let B = null, rows = [], spot = false;                  // rows: [t, n, vx, vy, vz, speed, T eV]; their .moved: atMiddle's
    const rowsOf = (r, f) => Object.assign(Array.from({ length: r.n }, (_, i) => f(i)).filter(Boolean), { moved: r.moved });
    const vec = (r, j = 0) => r.n ? { t: r.t, x: fillNaN(r.cols[j], 1e30), y: fillNaN(r.cols[j + 1], 1e30), z: fillNaN(r.cols[j + 2], 1e30), moved: r.moved } : null;
    if (key === "ace") {
      const nil = { t: [], cols: [], n: 0 }, [m, sw] = await Promise.all([hapi("AC_H0_MFI", ["BGSEc"], a, b, true).catch(or_(nil)), hapi("AC_H0_SWE", ["Np", "Vp", "Tpr", "V_GSE"], a, b, true).catch(or_(nil))]);
      B = await orElse(m, vec(m), "AC_K0_MFI is drawn in place of AC_H0_MFI.", async () => vec(await hapi("AC_K0_MFI", ["BGSEc"], a, b, true).catch(or_(nil))));
      rows = await orElse(sw, rowsOf(sw, i => [sw.t[i], sw.cols[0][i], sw.cols[3][i], sw.cols[4][i], sw.cols[5][i], sw.cols[1][i], sw.cols[2][i] * KELVIN_EV]), "AC_K0_SWE is drawn in place of AC_H0_SWE.", async () => {
        const k = await hapi("AC_K0_SWE", ["Np", "Vp", "Tpr"], a, b, true).catch(or_(nil)), ok = (x) => (x > 0 ? x : NaN);   // its fill is -999.9 and -1000: only what is above 0 counts, as in Helios
        return rowsOf(k, i => [k.t[i], ok(k.cols[0][i]), NaN, NaN, NaN, ok(k.cols[1][i]), ok(k.cols[2][i]) * KELVIN_EV]);
      });
    } else if (key === "wind") {
      const nil = { t: [], cols: [], n: 0 }, [m, sw] = await Promise.all([hapi("WI_H0_MFI@0", ["BGSE"], a, b, true).catch(or_(nil)),
        hapi("WI_H1_SWE", ["fit_flag", "Proton_V_nonlin", "Proton_VX_nonlin", "Proton_VY_nonlin", "Proton_VZ_nonlin", "Proton_W_nonlin", "Proton_Np_nonlin"], a, b, true).catch(or_(nil))]);
      B = await orElse(m, vec(m), "WI_K0_MFI is drawn in place of WI_H0_MFI.", async () => vec(await hapi("WI_K0_MFI", ["BGSEc"], a, b, true).catch(or_(nil))));
      const ok = (x) => (x < 99990 ? x : NaN);
      rows = await orElse(sw, rowsOf(sw, i => sw.cols[0][i] >= 1 && [sw.t[i], ok(sw.cols[6][i]), ok(sw.cols[2][i]), ok(sw.cols[3][i]), ok(sw.cols[4][i]), ok(sw.cols[1][i]), thermalEV(ok(sw.cols[5][i]))]), "WI_K0_SWE is drawn in place of WI_H1_SWE.", async () => {
        const k = await hapi("WI_K0_SWE", ["V_GSE", "THERMAL_SPD", "Np"], a, b, true).catch(or_(nil));
        return rowsOf(k, i => [k.t[i], k.cols[4][i], k.cols[0][i], k.cols[1][i], k.cols[2][i], Math.hypot(k.cols[0][i], k.cols[1][i], k.cols[2][i]), thermalEV(k.cols[3][i])]);
      });
    } else {
      const nil = { t: [], cols: [], n: 0 }, [m, fc] = await Promise.all([hapi("DSCOVR_H0_MAG", ["B1GSE"], a, b, true).catch(or_(nil)), hapi("DSCOVR_H1_FC", ["V_GSE", "THERMAL_SPD", "Np", "THERMAL_TEMP"], a, b, true).catch(or_(nil))]);
      const B0 = vec(m), P0 = rowsOf(fc, (i) => {
        const tK = fc.cols[5][i];
        return [fc.t[i], fc.cols[4][i], fc.cols[0][i], fc.cols[1][i], fc.cols[2][i], Math.hypot(fc.cols[0][i], fc.cols[1][i], fc.cols[2][i]), tK > 0 ? tK * KELVIN_EV : thermalEV(fc.cols[3][i])];
      });
      // NCEI's Space Weather Portal (Helios's spot: m1m / f1m_dscovr) where CDAWeb has none: its Faraday cup runs past 2019-06
      // (read 2026-12-20: NCEI's 1-min products end 2026-06-29, CDAWeb's MAG 2026-10-23); columns in the dataset's order; quality 2 (error) dropped
      const ok = (x) => isFinite(x) && Math.abs(x) < 1e20;
      B = await orElse(m, B0, "m1m_dscovr is drawn in place of DSCOVR_H0_MAG.", async () => {
        const r = await ncei("m1m_dscovr", ["bx_gse", "by_gse", "bz_gse", "overall_quality"], a, b).catch(or_(nil)), keep = [];
        for (let i = 0; i < r.n; i++) if (r.cols[3][i] < 2 && [0, 1, 2].every(c => ok(r.cols[c][i]))) keep.push(i);
        return { t: Float64Array.from(keep, i => r.t[i]), x: f32(keep.map(i => r.cols[0][i])), y: f32(keep.map(i => r.cols[1][i])), z: f32(keep.map(i => r.cols[2][i])), moved: r.moved };
      });
      rows = await orElse(fc, P0, "f1m_dscovr is drawn in place of DSCOVR_H1_FC.", async () => {
        const r = await ncei("f1m_dscovr", ["overall_quality", "proton_density", "proton_speed", "proton_temperature", "proton_vx_gse", "proton_vy_gse", "proton_vz_gse"], a, b).catch(or_(nil));
        return rowsOf(r, (i) => {
          if (!(r.cols[0][i] < 2)) return null;
          const n = r.cols[1][i], v = r.cols[2][i], tK = r.cols[3][i], vv = [4, 5, 6].map(c => r.cols[c][i]);
          return [r.t[i], ok(n) && n > 0 ? n : NaN, ...(vv.every(ok) ? vv : [NaN, NaN, NaN]), ok(v) && v > 0 ? v : NaN, ok(tK) && tK > 0 ? tK * KELVIN_EV : NaN];
        });
      });
      spot = B !== B0 || rows !== P0;
    }
    const sv = {};
    if (B) {
      const n = B.t.length, b4 = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { b4[i * 4] = B.x[i]; b4[i * 4 + 1] = B.y[i]; b4[i * 4 + 2] = B.z[i]; b4[i * 4 + 3] = Math.hypot(B.x[i], B.y[i], B.z[i]); }
      sv.fgm = set({ t: [f64(B.t), 1], b: [b4, 4] }); sv.fgm.moved = B.moved;
    }
    if (rows.length) {
      const n = rows.length, col = (k) => Float32Array.from(rows, r => (isFinite(r[k]) && Math.abs(r[k]) < 1e30 && r[k] > -1e30 ? r[k] : NaN)), v = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const x = rows[i][2 + c]; v[i * 3 + c] = isFinite(x) && Math.abs(x) < 1e30 ? x : NaN; }
      sv.dis = set({ t: [col(0), 1], n: [col(1), 1], v: [v, 3], speed: [col(5), 1], tp: [col(6), 1] }); sv.dis.moved = rows.moved;
    }
    const empty = !sv.fgm && !sv.dis;
    if (no && empty) track(`${name} (L1)`, Promise.reject(no)).catch(() => {});   // (failed in the list, and an empty window with a note)
    else track(`${name} (L1)`, Promise.resolve({ empty, short: !!shortNote(key) }));
    return { sv, bu: null, kind: "l1", label: name, empty, banner: !empty ? null : no ? `No ${name} data came for this window.` : `No ${name} data for this window on CDAWeb${key === "dscovr" ? " or at NOAA/NCEI" : ""}.`,
             notes: `${name} at L1 via CDAWeb HAPI, live, at the spacecraft's own time (not shifted to Earth). ${key === "dscovr" ? (spot ? `Partly from NOAA/NCEI's Space Weather Portal (1-min MAG and Faraday cup)${shortNote(key) ? "" : ", where CDAWeb has none"}. CDAWeb's Faraday-cup plasma stops 2019-06-27. Quality-flagged samples are dropped.` : "CDAWeb's 1-s MAG and, for 2016-06 to 2019-06, its Faraday-cup plasma; NCEI's 1-min products where those stop.") : key === "ace" ? "SWE H0 plasma ends 2024-07-09; the K0 browse products cover 2017-07 onward." : "SWE H1 non-linear proton fits, K0 where they stop."}` };
  }

  // ───────────────────────── SOLAR-1 and IMAP, the newest L1 monitors ─────────────────────────
  const SOLAR1_SINCE = Date.UTC(2026, 0, 8), IMAP_SINCE = Date.UTC(2025, 8, 26);   // SSCWeb's first positions for each
  const SWPC_J = "https://services.swpc.noaa.gov";
  /** One of NOAA SWPC's JSON files for the window `win`, read by read(list) → its rows, the time (s after T0) first or as `t`. Nothing is kept across
   *  visits: the file moves by the minute. Where SWPC refuses it, it is read as it last came on this one, and the window says what is missing since then. */
  const swpcLast = new Map();
  async function swpcFile(path, id, win, a, b, read) {
    let failed = null;
    try {
      swpcLast.set(path, await slot(async () => {
        const r = await get(`${SWPC_J}/${path}`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const body = await bodyOf(r); bytes += body.length; emit();
        const j = JSON.parse(textOf(body));
        return Array.isArray(j) ? j : [];
      }));
    } catch (e) { failed = e; }
    const rows = read(swpcLast.get(path) || []);
    if (!failed) { cuts.delete(`${win}|${path}`); return rows; }
    const last = rows.reduce((t, r) => Math.max(t, r.t ?? r[0]), -Infinity), from = rows.length ? T0 + last * 1000 : a;
    const cut = { id, host: "NOAA SWPC", win, from, to: Math.min(b, Date.now()), a, b, sure: true, lost: true, view: false };
    cuts.set(`${win}|${path}`, cut); emit();
    if (!rows.length) throw Object.assign(failed, { cuts: [cut] });
    return withShort(rows, [cut]);
  }
  /** NOAA's real-time 1-minute L1 feed (json/rtsw, the last ~24 h, each row tagged with its monitor — SOLAR1, IMAP or
   *  ACE): one monitor's field and plasma in GSE over [a, b] ms, rows SWPC flags and −9999 fills left out.
   *  Returns { B: [[t, bx, by, bz]], P: [[t, n, vx, vy, vz, |V|, T eV]] }, and `short` where one of the two did not come. */
  async function rtswFor(source, a, b) {
    const at = (o) => (o && o.source === source && (o.overall_quality ?? 0) === 0 && typeof o.time_tag === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(o.time_tag) ? Date.parse(o.time_tag + "Z") : NaN);
    const v = (x, lo, hi) => (typeof x === "number" && isFinite(x) && x > -9990 && x >= lo && x <= hi ? x : NaN);
    const read = (row) => (list) => { const out = []; for (const o of list) { const t = at(o), r = t >= a && t <= b && row(o); if (r) out.push([sec(t), ...r]); } return out.sort((p, q) => p[0] - q[0]); };
    const field = (o) => { const xyz = [v(o.bx_gse, -500, 500), v(o.by_gse, -500, 500), v(o.bz_gse, -500, 500)]; return xyz.every(isFinite) && xyz; };
    const plasma = (o) => { const tK = v(o.proton_temperature, 1, 1e8); return [v(o.proton_density, 0, 500), v(o.proton_vx_gse, -3000, 3000), v(o.proton_vy_gse, -3000, 3000), v(o.proton_vz_gse, -3000, 3000), v(o.proton_speed, 50, 3000), isFinite(tK) ? tK * KELVIN_EV : NaN]; };
    const [B, P] = await Promise.all([["mag", field], ["wind", plasma]].map(([k, row]) => swpcFile(`json/rtsw/rtsw_${k}_1m.json`, `rtsw_${k}_1m`, source.toLowerCase(), a, b, read(row)).catch((e) => Object.assign([], { short: true, e }))));
    if (B.e && P.e) throw B.e;
    return { B, P, short: B.short || P.short };
  }
  /** An L1 window from field rows [t, bx, by, bz] and plasma rows [t, n, v1, v2, v3, |V|, T eV], as l1Window builds one. */
  function l1Sets(Bv, P) {
    const sv = {};
    if (Bv.length) {
      const n = Bv.length, b4 = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { const r = Bv[i]; b4[i * 4] = r[1]; b4[i * 4 + 1] = r[2]; b4[i * 4 + 2] = r[3]; b4[i * 4 + 3] = Math.hypot(r[1], r[2], r[3]); }
      sv.fgm = set({ t: [Float64Array.from(Bv, r => r[0]), 1], b: [b4, 4] });
    }
    if (P.length) {
      const n = P.length, col = (k) => Float32Array.from(P, r => (isFinite(r[k]) ? r[k] : NaN)), vv = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) vv[i * 3 + c] = isFinite(P[i][2 + c]) ? P[i][2 + c] : NaN;
      sv.dis = set({ t: [col(0), 1], n: [col(1), 1], v: [vv, 3], speed: [col(5), 1], tp: [col(6), 1] });
    }
    return sv;
  }
  const vRows = (frame, names) => ({ title: `Proton velocity  V (${frame})`, lines: names.map((nm, c) => ({ ds: "dis", name: "v", c, color: ["#001af2", "#008000", "#d90d0d"][c], label: nm, vec: true })) });
  /** SOLAR-1 (SWFO-L1), as Helios's fetchSolar1: NOAA's real-time feed for the last day (its own rows, GSE); else the
   *  MAG L3 1-minute field from NOAA/NCEI's Space Weather Portal (science product from 2026-01-16 with gaps, operational from 2026-04-01, read 2026-12-20; SWiPS plasma is not archived yet);
   *  else, within a week, SWPC's propagated product (L1 times, GSM, from SWPC's active monitor). */
  async function solar1Window() {
    const [a, b] = window_, nil = { t: [], cols: [], n: 0 }, relabel = {};
    let Bv = [], P = [], note = "";
    if (b > Date.now() - 26 * 3600e3) {
      ({ B: Bv, P } = await track("SOLAR-1, NOAA's real-time feed", rtswFor("SOLAR1", a, b)).catch(() => ({ B: [], P: [] })));
      if (Bv.length || P.length) note = "NOAA SWPC's real-time 1-minute feed (the last day), SOLAR-1's own rows: field and velocity in GSE.";
    }
    if (!Bv.length) {
      const mag = async (id) => {
        const r = await track("SOLAR-1 MAG (NOAA/NCEI)", ncei(id, ["b_gse_min_x", "b_gse_min_y", "b_gse_min_z"], a, b)).catch(orNone(nil)), out = [];
        for (let i = 0; i < r.n; i++) { const xyz = [0, 1, 2].map(c => r.cols[c][i]); if (xyz.every(x => isFinite(x) && Math.abs(x) < 1e4)) out.push([r.t[i], ...xyz]); }
        return Object.assign(out, { short: r.short });
      };
      const sci = await mag("sci_mag-l3_solar1");              // science quality first, operational second
      Bv = await orElse(sci, sci, "mag-l3_solar1 is drawn in place of sci_mag-l3_solar1.", () => mag("mag-l3_solar1"));
      if (Bv.length) note = `MAG L3 1-minute field (GSE) from NOAA/NCEI's Space Weather Portal, the mission archive (from mid-January 2026, with gaps before April). SWiPS plasma is not archived yet${P.length ? "" : ", so density, velocity and temperature appear only for the last day, from NOAA's real-time feed"}.`;
    }
    if (!Bv.length && !P.length && b > Date.now() - 7 * 864e5) {
      // columns: time, speed, density, temperature, bx, by, bz, bt, vx, vy, vz (GSM), propagated time
      const v = (x, lo, hi) => { const y = num(x); return isFinite(y) && y > -9990 && y >= lo && y <= hi ? y : NaN; };
      const time = (r) => (Array.isArray(r) && typeof r[0] === "string" && /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/.test(r[0]) ? Date.parse(r[0].replace(" ", "T").replace(/(\.\d+)?Z?$/, "Z")) : NaN);
      const list = await track("SWPC's propagated solar wind", swpcFile("products/geospace/propagated-solar-wind.json", "propagated-solar-wind", "solar1", a, b, (l) => l.slice(1).map(r => [time(r), r]).filter(([t]) => t >= a && t <= b).map(([t, r]) => [sec(t), r]))).catch(() => []);
      for (const [t, r] of list) {
        const xyz = [v(r[4], -500, 500), v(r[5], -500, 500), v(r[6], -500, 500)], tK = v(r[3], 1, 1e8);
        if (xyz.every(isFinite)) Bv.push([t, ...xyz]);
        P.push([t, v(r[2], 0, 500), v(r[8], -3000, 3000), v(r[9], -3000, 3000), v(r[10], -3000, 3000), v(r[1], 50, 3000), isFinite(tK) ? tK * KELVIN_EV : NaN]);
      }
      if (Bv.length || P.length) {
        relabel.b = { title: "B — magnetic field (GSM)" }; relabel.vi = vRows("GSM", ["X", "Y", "Z"]);
        note = "SWPC's propagated product: L1 observation times, field and velocity in GSM, from whichever monitor SWPC had active (SOLAR-1 since its 2026 handover).";
      }
    }
    const sv = l1Sets(Bv, P);
    return { sv, bu: null, kind: "l1", label: "SOLAR-1", relabel, empty: !sv.fgm && !sv.dis,
             banner: !sv.fgm && !sv.dis ? "No SOLAR-1 data for this moment: NOAA/NCEI's archive starts 2026-01-16, with gaps before April, and NOAA's live feeds reach back a day (1-minute) and a week (propagated)."
               : !sv.dis ? "Field only: SOLAR-1's plasma (SWiPS) is not archived yet. NOAA's real-time feed carries it for the last day." : null,
             notes: `SOLAR-1 (formerly SWFO-L1, NOAA) at L1, at the spacecraft's own time (not shifted to Earth). ${note || (shortNote("solar1") ? "No SOLAR-1 data came for this interval." : "") || "No SOLAR-1 data for this interval: NOAA/NCEI's archive starts 2026-01-16, with gaps before April, NOAA's live feeds reach back a day (1-minute) and a week (propagated), and CDAWeb carries only its position."}` };
  }
  // The Sun's rotation pole (IAU: RA 286.13°, Dec 63.87°, J2000) and Earth's distance from the Sun, km (Astronomical
  // Almanac, low precision).
  const SUN_POLE_J2000 = [Math.cos(63.87 * DEG) * Math.cos(286.13 * DEG), Math.cos(63.87 * DEG) * Math.sin(286.13 * DEG), Math.sin(63.87 * DEG)];
  const sunDist_km = (ms) => { const g = (357.529 + 0.98560028 * (ms - Date.UTC(2000, 0, 1, 12)) / 864e5) * DEG; return (1.00014 - 0.01671 * Math.cos(g) - 0.00014 * Math.cos(2 * g)) * 149597870.7; };
  /** The RTN unit vectors at a spacecraft, in GSE (as Helios's IMAPData.rtnAxes): R from the Sun to the spacecraft, T
   *  along the Sun's rotation pole × R, N = R × T. `pos_km` is the spacecraft in GSE; without it R = −X (the Sun–Earth
   *  line: L1's halo orbit is within 0.35° of it seen from the Sun, 2–4 km/s of Vy at solar-wind speeds). The Sun's
   *  pole is 7.25° from the ecliptic's, so T and N are −Y and +Z turned about X by up to that (early June, December). */
  function rtnAxes(ms, pos_km) {
    const cross = (u, w) => [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const unit = (u) => { const n = Math.hypot(u[0], u[1], u[2]) || 1; return [u[0] / n, u[1] / n, u[2] / n]; };
    const p = pos_km || [0, 0, 0], R = unit([p[0] - sunDist_km(ms), p[1], p[2]]);
    const T = unit(cross(app(framesAt(ms).gse, SUN_POLE_J2000), R));
    return { R, T, N: cross(R, T) };
  }
  // swp_flags bits that leave a SWAPI fit usable (CDAWeb's notes): 4, a preliminary MAG field for the direction, and 15,
  // a predicted ephemeris. Bits 2 (bad fit) and 3 (fit failed), and any other, drop the row; 65535 is the flag's fill.
  const SWAPI_BENIGN = (1 << 4) | (1 << 15);
  /** IMAP at L1: CDAWeb's science data first — MAG L2 (GSE, 2 Hz, quality 0) and SWAPI L3a solar-wind proton fits
   *  (1 min) — then IMAP's I-ALiRT real-time stream as CDAWeb archives it (field in GSE; SWAPI's pseudo-moments, no
   *  velocity vector), then NOAA's real-time feed for the last day (IMAP's rows: field, speed and temperature).
   *
   *  Checked against the services on 2026-11-16:
   *  - SWAPI's velocity is RTN only, in a spacecraft frame and a Sun frame. The Sun-frame one is read and turned onto
   *    GSE axes: the other monitors' GSE velocities are aberration-corrected (Earth's ~30 km/s orbital motion removed).
   *    2026-07-15 10:30–14:30, mean V in km/s: Wind H1 (−484, +29, −15), IMAP Sun frame on GSE axes (−470, +33, −16),
   *    IMAP spacecraft frame (−470, +62, −16), which is what this window drew, as R/T/N, until then.
   *  - NOAA's json/rtsw IMAP rows have no velocity vector, are stamped at :01 s, and their proton_density is not usable:
   *    over the file's 24 h it was a median 9.2 × SOLAR-1's (10th–90th percentile 7.6–11.1; speed × 1.02, temperature
   *    × 0.77). CDAWeb's I-ALiRT density is sound (× 1.19 the science fits on 2026-07-15 12–13; T × 1.24, speed × 1.01). */
  async function imapWindow() {
    const [a, b] = window_, nil = { t: [], cols: [], n: 0 }, relabel = {}, used = [];
    let Bv = [], P = [], provisional = 0, gseV = false, ialirtPlasma = false, noaaPlasma = false;
    const [m, sw] = await Promise.all([
      track("IMAP MAG L2", hapi("IMAP_MAG_L2_NORM-GSE", ["b_gse", "quality_flags"], a, b, true)).catch(orNone(nil)),
      track("IMAP SWAPI L3a protons", hapi("IMAP_SWAPI_L3A_PROTON-SW", ["proton_sw_speed_sun", "proton_sw_temperature", "proton_sw_density", "proton_sw_velocity_rtn_sun", "swp_flags"], a, b, true)).catch(orNone(nil)),
    ]);
    const ok = (x, lo, hi) => (isFinite(x) && x >= lo && x <= hi ? x : NaN);
    for (let i = 0; i < m.n; i++) { if (m.cols[3][i] !== 0) continue; const xyz = [0, 1, 2].map(c => m.cols[c][i]); if (xyz.every(x => isFinite(x) && Math.abs(x) < 1e4)) Bv.push([m.t[i], ...xyz]); }
    // where IMAP was, for R (one small SSCWeb request; R = −X without it)
    const orbit = sw.n ? await track("IMAP position (SSCWeb)", ssc(["imap"], a - 600e3, b + 600e3)).then(o => (o.imap && o.imap.t.length ? o.imap : null)).catch(() => null) : null;
    for (let i = 0; i < sw.n; i++) {
      const f = sw.cols[6][i];
      if (!isFinite(f) || f < 0 || f >= 65535 || (f & ~SWAPI_BENIGN) !== 0) continue;
      if (f !== 0) provisional++;
      const tK = ok(sw.cols[1][i], 1, 1e8), rtn = [3, 4, 5].map(c => ok(sw.cols[c][i], -3000, 3000));
      let g = [NaN, NaN, NaN];
      if (rtn.every(isFinite)) {
        const p = orbit && posAt(orbit, sw.t[i]), ax = rtnAxes(T0 + sw.t[i] * 1000, p ? p.map(x => x * RE_KM) : null);
        g = [0, 1, 2].map(c => ax.R[c] * rtn[0] + ax.T[c] * rtn[1] + ax.N[c] * rtn[2]);
        gseV = true;
      }
      P.push([sw.t[i], ok(sw.cols[2][i], 0, 500), g[0], g[1], g[2], ok(sw.cols[0][i], 50, 3000), isFinite(tK) ? tK * KELVIN_EV : NaN]);
    }
    // the parts as renumbered by 2026-12-08 (Helios's IMAPData.ialirtMag / ialirtSwapi); a later renumbering is found by hapi()
    const [B0, P0] = [Bv, P];
    [Bv, P] = await Promise.all([
      orElse(m, B0, "The I-ALiRT field is drawn in place of IMAP_MAG_L2_NORM-GSE.", async () => {
        const im = await track("IMAP I-ALiRT field", hapi("IMAP_IALIRT_L1_REALTIME@2", ["mag_B_GSE"], a, b, true)).catch(() => nil);
        return Array.from(im.t, (t, i) => [t, ...[0, 1, 2].map(c => im.cols[c][i])]).filter(r => r.every(x => isFinite(x)) && r.slice(1).every(x => Math.abs(x) < 1e4));
      }),
      orElse(sw, P0, "I-ALiRT's SWAPI values are drawn in place of IMAP_SWAPI_L3A_PROTON-SW.", async () => {
        const ip = await track("IMAP I-ALiRT SWAPI", hapi("IMAP_IALIRT_L1_REALTIME@3", ["swapi_pseudo_proton_density", "swapi_pseudo_proton_speed", "swapi_pseudo_proton_temperature"], a, b, true)).catch(() => nil);
        return Array.from(ip.t, (t, i) => { const tK = ok(ip.cols[2][i], 1, 1e8); return [t, ok(ip.cols[0][i], 0, 500), NaN, NaN, NaN, ok(ip.cols[1][i], 50, 3000), isFinite(tK) ? tK * KELVIN_EV : NaN]; });
      })]);
    if (Bv.length && Bv === B0) used.push("MAG L2 (GSE)");
    if (P.length && P === P0) used.push("SWAPI L3a proton fits (1 min)");
    if (Bv !== B0) used.push("I-ALiRT field (GSE)");
    if (P !== P0) { ialirtPlasma = true; gseV = false; provisional = 0; used.push("I-ALiRT SWAPI pseudo-moments (density, speed, temperature)"); }
    if ((!Bv.length || !P.length) && b > Date.now() - 26 * 3600e3) {
      const r = await track("IMAP, NOAA's real-time feed", rtswFor("IMAP", a, b)).catch(() => ({ B: [], P: [] }));
      if (!Bv.length && r.B.length) { Bv = r.B; used.push("NOAA's real-time field (GSE)"); }
      // speed and temperature only: the feed's IMAP rows have no velocity vector, and their density is ~9 × too high (above)
      if (!P.length && r.P.length) { P = r.P.map(p => [p[0], NaN, NaN, NaN, NaN, p[5], p[6]]); noaaPlasma = true; used.push("NOAA's real-time speed and temperature"); }
    }
    const sv = l1Sets(Bv, P);
    return { sv, bu: null, kind: "l1", label: "IMAP", relabel, empty: !sv.fgm && !sv.dis,
             banner: !sv.fgm && !sv.dis ? "No IMAP data for this moment yet: CDAWeb's science files run to the end of July 2026 so far, its copy of IMAP's I-ALiRT real-time stream lags a few days, and NOAA's live feed reaches back a day."
               : noaaPlasma ? "No density: NOAA's real-time density for IMAP reads about nine times SOLAR-1's, so it is not drawn." : null,
             notes: `IMAP (NASA) at L1, at the spacecraft's own time (not shifted to Earth). ${used.length ? `From ${used.join("; ")}, via ${used.some(u => /NOAA/.test(u)) ? "CDAWeb HAPI and NOAA SWPC" : "CDAWeb HAPI"}.` : shortNote("imap") ? "No IMAP data came for this interval." : "No IMAP data for this interval: CDAWeb's science files run to the end of July 2026 so far, its copy of the I-ALiRT real-time stream lags a few days, and NOAA's live feed reaches back a day."}${gseV ? ` SWAPI publishes its velocity in RTN. It is drawn here on GSE axes (R from the Sun to IMAP${orbit ? ", from SSCWeb's position" : ", taken along the Sun–Earth line"}; T along the Sun's rotation pole × R; N = R × T), and in the Sun's frame, like the other monitors' velocities: Earth's 30 km/s orbital motion is removed, which the spacecraft-frame values would carry as about +30 km/s in Y. The speed is the Sun-frame one too.` : ""}${provisional ? ` ${provisional} of the fits used a preliminary field or a predicted ephemeris.` : ""}${sw.n ? " Fits flagged bad or failed are left out." : ""}${ialirtPlasma ? " The real-time plasma values are SWAPI's pseudo-moments from IMAP's I-ALiRT stream, not the calibrated science fits (against those, on 2026-07-15, density and temperature read about 20% high and the speed within 1%); the stream has no velocity vector." : ""}${noaaPlasma ? " NOAA's rows for IMAP carry no velocity vector, and their density is not drawn: over 24 hours on 2026-11-16 it read about nine times SOLAR-1's in the same feed, while its speed read × 1.02 and its temperature × 0.77." : ""}` };
  }

  // ───────────────────────── MAVEN at Mars, and STEREO-A ahead of Earth (Helios's fetchMAVEN and fetchStereo) ─────────────────────────
  // MAVEN: Mars orbit insertion 2014-09-22 02:24 UTC. Loss of signal 2025-12-06, when it came out from behind Mars spinning
  // too fast to keep its batteries charged; NASA declared the mission over in 2026. CDAWeb's archive ends that day
  // (checked 2026-11-17: MVN_MAG_L2-SUNSTATE-1SEC to 2025-12-06T00:00, the SWIA, SWEA and KP files to 2025-12-05 23:59).
  const MAVEN_END = Date.UTC(2025, 11, 6), MAVEN_DRAWN_UNTIL = Date.UTC(2025, 11, 7);   // Helios's HelioFleetClient `until`
  const MAVEN_ENDED = "MAVEN's archive ends on 2025-12-06. That day the spacecraft came out from behind Mars spinning too fast to keep its batteries charged, and it was not heard from again. NASA declared the mission over in 2026. Pick a moment between 2014-09-22 (Mars orbit insertion) and 2025-12-06 for its data.";
  // Helios's MAVENScreening, each rule the instrument team's own (Helios docs/MARS.md, "MAVEN data check", 2026-10-29)
  const SWIA_QLEVEL = 0.5, SWIA_HALF_S = 2, LPW_VALID = Date.UTC(2014, 9, 11), MARS_R_KM = 3389.5, K_PER_EV = 11604.518;
  // SWEA's survey energies as Helios lists them (descending as served, eV), where HAPI's info does not answer
  const SWEA_E = [4628, 4119, 3666, 3262, 2903, 2584, 2300, 2047, 1822, 1621, 1443, 1284, 1143, 1017, 905.4, 805.8, 717.2, 638.3, 568.1,
    505.6, 450, 400.5, 356.4, 317.2, 282.3, 251.3, 223.7, 199.1, 177.2, 157.7, 140.3, 124.9, 111.2, 98.93, 88.05, 78.36, 69.74, 62.07, 55.24,
    49.17, 43.76, 38.95, 34.66, 30.85, 27.46, 24.44, 21.75, 19.36, 17.23, 15.33, 13.65, 12.15, 10.81, 9.62, 8.562, 7.62, 6.782, 6.036, 5.372,
    4.781, 4.255, 3.787, 3.371, 3];
  // the in-situ key parameters read, in the DATASET's order (HAPI refuses a list out of it): LPW nₑ [cm⁻³], Tₑ [K], potential
  // [V]; SWEA nₑ [cm⁻³], Tₑ [eV]; SWIA dynamic pressure [nPa]; STATIC H⁺ O⁺ O₂⁺ densities [cm⁻³] and temperatures [eV]; SEP
  // ion (30 keV–1 MeV) and electron (30–300 keV) fluxes, fields of view 1F and 2F; NGIMS He O CO N₂ NO Ar CO₂ [cm⁻³]; and
  // SPICE's altitude above the areoid [km]
  const MAVEN_KP = ["LPW_Electron_density", "LPW_Electron_temperature", "LPW_Spacecraft_potential", "SWEA_Electron_density", "SWEA_Electron_temperature",
    "SWIA_dynamic_pressure", "STATIC_Hplus_density", "STATIC_Oplus_density", "STATIC_O2plus_density", "STATIC_Hplus_temperature",
    "STATIC_Oplus_temperature", "STATIC_O2plus_temperature", "SEP_Ion_Energy_Flux_30_1000_FOV_1F", "SEP_Ion_Energy_Flux_30_1000_FOV_2F",
    "SEP_Electron_Energy_Flux_30_300_FOV_1F", "SEP_Electron_Energy_Flux_30_300_FOV_2F", "NGIMS_He_density", "NGIMS_O_density", "NGIMS_CO_density",
    "NGIMS_N2_density", "NGIMS_NO_density", "NGIMS_Ar_density", "NGIMS_CO2_density", "SPICE_spacecraft_altitude"];
  /** Columns of a HAPI answer as one set: each column screened by ok(x), NaN where it fails. */
  const cols32 = (r, idx, ok, scale = 1) => idx.map(k => Float32Array.from(r.cols[k] || new Float64Array(r.n).fill(NaN), x => (ok(x) ? x * scale : NaN)));
  const interleave = (cs) => { const n = cs[0].length, k = cs.length, out = new Float32Array(n * k); for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) out[i * k + c] = cs[c][i]; return out; };
  const pos = (x) => isFinite(x) && x > 0, fin = (x) => isFinite(x);
  /** A flux, or the density of one species: 0 is a measurement, nothing was counted. It has no place on a log axis; the CSV
   *  has it. (A plasma's density, temperature or speed of 0 is no moment: pos.) */
  const seen = (x) => isFinite(x) && x >= 0;
  /** A particle product's record set (`make`) goes to the figure's data, sv, where one of its values v is above 0. Where all of them are 0 the figure
   *  has no row for it, and it goes to the window's `zeros`, for the CSV alone: { the subplot's key: { sets, row: what the row takes from this window } }. */
  const orZeros = (sv, zeros, key, ds, v, make, row) => { if (v.some(pos)) sv[ds] = make(); else if (v.some(seen)) zeros[key] = { sets: { [ds]: make() }, row }; };
  /** MAVEN at Mars, as Helios's fetchMAVEN: MAG at 1 s in MSO, SWIA's onboard moments (screened by the team's quality and
   *  decommutation flags, re-stamped at the middle of their 4-s accumulation), SWEA's electron energy spectrum, LPW's
   *  electron density and SPICE's altitude above the areoid, and the rest of the in-situ key parameters (Helios's opt-in
   *  "maven.kp", here one request with the density and the altitude). Checked against CDAWeb's HAPI info on 2026-11-17:
   *  OB_B's description says J2000, but the "sunstate" product is MSO (Helios: r = 0.99994 against the KP file's MSO field). */
  async function mavenWindow() {
    const [a, b] = window_, nil = { t: new Float64Array(0), cols: [], n: 0 }, label = "MAVEN";
    if (a >= MAVEN_END) {
      track("MAVEN", Promise.resolve({ empty: true }));
      return { sv: {}, bu: null, kind: "maven", label, empty: true, ended: MAVEN_ENDED, banner: "MAVEN's archive ends on 2025-12-06.",
               notes: `${MAVEN_ENDED} Its data on CDAWeb: MAG (MSO), SWIA moments, the SWEA electron spectrum and the in-situ key parameters.` };
    }
    const [mag, swi, swe, kp, eBins] = await Promise.all([
      track("MAVEN MAG (MSO, 1 s)", hapi("MVN_MAG_L2-SUNSTATE-1SEC", ["OB_B", "POSN"], a, b, true)).catch(orNone(nil)),
      track("MAVEN SWIA moments", hapi("MVN_SWI_L2_ONBOARDSVYMOM", ["density", "velocity_mso", "temperature_mso", "quality_flag", "decom_flag"], a, b, true)).catch(() => nil),
      track("MAVEN SWEA spectra", hapi("MVN_SWE_L2_SVYSPEC", ["diff_en_fluxes"], a, b, true)).catch(() => nil),
      track("MAVEN key parameters (LPW, STATIC, NGIMS, SEP)", hapi("MVN_INSITU_KP-4SEC", MAVEN_KP, a, b, true)).catch(orNone(nil)),
      hapiBins("MVN_SWE_L2_SVYSPEC", "diff_en_fluxes", true).catch(() => null),
    ]);
    const sv = {};
    // the field, MSO, nT; |B| from the components (Helios)
    if (mag.n) {
      const [bx, by, bz] = cols32(mag, [0, 1, 2], fin), b4 = new Float32Array(mag.n * 4);
      for (let i = 0; i < mag.n; i++) { b4[i * 4] = bx[i]; b4[i * 4 + 1] = by[i]; b4[i * 4 + 2] = bz[i]; b4[i * 4 + 3] = Math.hypot(bx[i], by[i], bz[i]); }
      sv.fgm = set({ t: [f64(mag.t), 1], b: [b4, 4] });
    }
    // SWIA: kept where quality_flag and decom_flag are both ≥ 0.5 (SPEDAS mvn_swia_load_l2_data, qlevel 0.5), at start + 2 s
    const T = [], N = [], V = [], S = [], TP = [];
    for (let i = 0; i < swi.n; i++) {
      const c = (k) => swi.cols[k][i], q = c(7), dq = c(8);
      if (!(q >= SWIA_QLEVEL && dq >= SWIA_QLEVEL)) continue;
      const n = c(0), v = [c(1), c(2), c(3)], ts = [c(4), c(5), c(6)];
      const nOK = pos(n), vOK = v.every(fin), tOK = ts.every(pos);
      if (!nOK && !vOK && !tOK) continue;
      T.push(swi.t[i] + SWIA_HALF_S); N.push(nOK ? n : NaN); V.push(...(vOK ? v : [NaN, NaN, NaN]));
      S.push(vOK ? Math.hypot(...v) : NaN); TP.push(tOK ? (ts[0] + ts[1] + ts[2]) / 3 : NaN);
    }
    const swiDropped = swi.n - T.length;
    if (T.length) sv.dis = set({ t: [f64(T), 1], n: [f32(N), 1], v: [f32(V), 3], speed: [f32(S), 1], tp: [f32(TP), 1] });
    // the KP file: LPW's density (valid from 2014-10-11) and the altitude above the areoid, then the optional rows
    const kc = (k) => (kp.cols[k] || new Float64Array(kp.n).fill(NaN));
    if (kp.n) {
      const ne = [], tl = [];
      for (let i = 0; i < kp.n; i++) { const x = kc(0)[i]; if (pos(x) && T0 + kp.t[i] * 1000 >= LPW_VALID) { tl.push(kp.t[i]); ne.push(x); } }
      if (tl.length) sv.lpw = set({ t: [f64(tl), 1], n: [f32(ne), 1] });
    }
    // altitude: SPICE's above the areoid where the KP file has it, else |r| − 3389.5 km from MAG's MSO position (Helios)
    let areoid = false;
    {
      const own = Array.from(kp.t, (t, i) => [t, kc(23)[i]]).filter(r => fin(r[1]));
      const alt = await orElse(kp, own, "", async () => Array.from(mag.t, (t, i) => [t, i % 4 ? NaN : Math.hypot(...[3, 4, 5].map(k => mag.cols[k][i])) - MARS_R_KM]).filter(r => fin(r[1])), "MAVEN altitude");
      if (alt.length) { areoid = alt === own; sv.alt = set({ t: [f64(alt.map(r => r[0])), 1], km: [f32(alt.map(r => r[1])), 1] }); }
    }
    if (kp.n) {
      const any = (k) => kc(k).some(x => isFinite(x));
      if ([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22].some(any)) {
        const [lte, pot, swn, swt, pd, ...rest] = [cols32(kp, [1], pos, 1 / K_PER_EV)[0], cols32(kp, [2], fin)[0], ...cols32(kp, [3, 4, 5], pos),
                                                  ...cols32(kp, [6, 7, 8], seen), ...cols32(kp, [9, 10, 11], pos), ...cols32(kp, [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22], seen)];
        sv.kp = set({ t: [f64(kp.t), 1], te: [interleave([lte, swt]), 2], pot: [pot, 1], swn: [swn, 1], pdyn: [pd, 1],
                      stn: [interleave(rest.slice(0, 3)), 3], stt: [interleave(rest.slice(3, 6)), 3], sep: [interleave(rest.slice(6, 10)), 4],
                      ngims: [interleave(rest.slice(10, 17)), 7] });
      }
    }
    // SWEA: 64 channels served high → low; ascending here, as the energy axis reads them
    if (swe.n) {
      const served = Array.isArray(eBins) && eBins.length === 64 ? eBins : SWEA_E, nc = 64, flux = new Float32Array(swe.n * nc);
      for (let i = 0; i < swe.n; i++) for (let c = 0; c < nc; c++) { const v = swe.cols[nc - 1 - c] ? swe.cols[nc - 1 - c][i] : NaN; flux[i * nc + c] = isFinite(v) ? v : NaN; }
      sv.swea = set({ t: [f64(swe.t), 1], spec: [spec8(flux, swe.n, nc, "swea"), nc], etab: [Float32Array.from(served.slice().reverse()), nc], eidx: [new Uint8Array(swe.n), 1] });
      // the tag is the center of one 2-s sweep, also where the spectra come 4 s apart (SPEDAS mvn_swe_makecdf_spec: "Time,
      // center of sample"; the file of 2017-06-22: num_accum, "two-second accumulations per energy spectrum", 1 in every record)
      Object.assign(sv.swea, { mid: 2, slow: true });
    }
    const relabel = { mvAlt: { lines: [Sc_("alt", "km", 0, "#000000", areoid ? "areoid" : "|r| − R_{M}")] } };
    const empty = !Object.keys(sv).length;
    const notes = [`MAVEN at Mars, at the spacecraft's own time (not shifted to Earth), via CDAWeb HAPI.`,
      `Magnetic field in MSO coordinates, 1 s (MAG L2, MVN_MAG_L2-SUNSTATE-1SEC). MSO: +X toward the Sun, +Z north of Mars's orbital plane. The archive's variable description says J2000, but this product is in MSO.`,
      swi.n ? `Ion density, velocity (MSO) and temperature from SWIA's onboard moments, 4 s, which count every ion as a proton. They are kept where the team's quality and decommutation flags are at least 0.5${swiDropped ? `: ${swiDropped} of ${swi.n} were dropped in this window` : ""}. Each is drawn at the middle of its 4-s accumulation. They are not meaningful inside the pileup boundary, where planetary O⁺ and O₂⁺ dominate. The temperature runs high in the solar wind and the sheath, because alphas are counted as protons.` : "",
      sv.swea ? "Electron energy spectrum from SWEA, 2 s, in the spacecraft frame. Below the spacecraft potential (a few volts to +10 V in sunlight outside the ionosphere) the flux is the spacecraft's own photoelectrons." : "",
      sv.lpw ? "Electron density from LPW (in-situ key parameters, 4 s below 500 km and 8 s above), near periapsis only." : "",
      sv.alt ? (areoid ? "Altitude above the areoid, from SPICE (in-situ key parameters)." : `Altitude as |r| − 3389.5 km from MAG's MSO position: the key parameters ${kp.short ? "did not come" : "have no altitude in this window"}.`) : "",
      sv.kp ? "The Plot selection adds more in-situ key parameters: STATIC ion densities and temperatures, SWEA and LPW electron values, the SWIA dynamic pressure, SEP fluxes, NGIMS neutrals and the spacecraft potential." : "",
      !mag.n && !mag.short && !empty ? "No MAG data in this window (MVN_MAG_L2-SUNSTATE-1SEC has gaps, for example 2024-05-10 to 12)." : ""].filter(Boolean).join(" ");
    const banner = empty ? "No MAVEN data for this window on CDAWeb (MAG, SWIA, SWEA and the in-situ key parameters)."
      : swi.n && swiDropped > swi.n / 2 ? `SWIA moments are kept only where the team's quality flags pass: ${swiDropped} of ${swi.n} failed in this window.`
      : !mag.n && !mag.short ? "No MAG data in this window." : null;
    return { sv, bu: null, kind: "maven", label, relabel, empty, banner, notes };
  }
  const Sc_ = (ds, name, c, color, label) => ({ ds, name, c, color, label });

  /** STEREO-A, as Helios's fetchStereo: IMPACT's field merged with PLASTIC's protons at 1 minute (STA_L2_MAGPLASMA_1M: B in
   *  RTN, |B|, Nₚ, the proton speed and its RTN direction cosines, Tₚ in kelvin, β, the pressures, the distance from the
   *  Sun), the HET electron and proton fluxes, and the S/WAVES HFR and LFR radio spectra in sfu. Checked against CDAWeb's
   *  HAPI on 2026-11-17: fill −1e30 in the merged file (−1e31 elsewhere); the direction cosines are "NaN" from 2020 on, so
   *  only the speed is drawn after that (Helios draws no velocity then); total and magnetic pressure are in pPa, dynamic
   *  pressure in nPa. Coverage that day: merged file to 2026-04-30, HET to 2025-12-31, S/WAVES to 2026-10-17. */
  async function stereoWindow() {
    const [a, b] = window_, nil = { t: new Float64Array(0), cols: [], n: 0 }, label = "STEREO-A";
    // dataset order (HAPI error 1411 otherwise)
    const merged = ["BFIELDRTN", "BTOTAL", "R", "Np", "Vp", "Tp", "Vr_Over_V_RTN", "Vt_Over_V_RTN", "Vn_Over_V_RTN", "Beta", "Total_Pressure", "Magnetic_Pressure", "Dynamic_Pressure"];
    const radio = async (band) => {
      const id = `STA_L3_WAV_${band}`, info = await hapiInfo(id, "PSD_SFU", true).catch(() => null);
      const p = info && (info.parameters || []).find(x => x.name === "PSD_SFU"), hz = p && p.bins && p.bins[0].centers;
      if (!info) lost(id, a, b, new Error("its frequencies did not come"));
      if (!Array.isArray(hz) || !hz.length) return { info, set: null };
      const r = await track(`STEREO-A S/WAVES ${band}`, hapi(id, ["PSD_SFU"], a, b, true)).catch(() => nil), nc = hz.length;
      if (!r.n) return { info, set: null };
      const up = hz[0] <= hz[nc - 1], flux = new Float32Array(r.n * nc);
      for (let i = 0; i < r.n; i++) for (let c = 0; c < nc; c++) { const col = r.cols[up ? c : nc - 1 - c]; const v = col ? col[i] : NaN; flux[i * nc + c] = isFinite(v) ? v : NaN; }
      const kHz = (up ? hz.slice() : hz.slice().reverse()).map(f => f / 1000);
      return { info, set: set({ t: [f64(r.t), 1], spec: [spec8(flux, r.n, nc, "radio"), nc], etab: [Float32Array.from(kHz), nc], eidx: [new Uint8Array(r.n), 1] }) };
    };
    const [m, het, hetInfo, hfr, lfr] = await Promise.all([
      track("STEREO-A field and plasma (IMPACT, PLASTIC)", hapi("STA_L2_MAGPLASMA_1M", merged, a, b, true)).catch(orNone(nil)),
      track("STEREO-A HET", hapi("STA_L1_HET", ["Electron_Flux", "Proton_Flux"], a, b, true)).catch(() => nil),
      hapiInfo("STA_L1_HET", "Electron_Flux,Proton_Flux", true).catch(() => null),
      radio("HFR"), radio("LFR"),
    ]);
    const sv = {};
    let vecs = 0, speeds = 0;
    if (m.n) {
      const c = (k, i) => m.cols[k] ? m.cols[k][i] : NaN, n = m.n, b4 = new Float32Array(n * 4), ni = new Float32Array(n), v = new Float32Array(n * 3).fill(NaN);
      const sp = new Float32Array(n), tp = new Float32Array(n), beta = new Float32Array(n), r = new Float32Array(n), pr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const bv = [c(0, i), c(1, i), c(2, i)], bt = c(3, i);
        for (let k = 0; k < 3; k++) b4[i * 4 + k] = bv.every(fin) ? bv[k] : NaN;
        b4[i * 4 + 3] = fin(bt) ? bt : NaN;
        r[i] = pos(c(4, i)) ? c(4, i) : NaN;
        ni[i] = pos(c(5, i)) ? c(5, i) : NaN;
        const vp = c(6, i), dir = [c(8, i), c(9, i), c(10, i)];
        sp[i] = pos(vp) ? vp : NaN;
        if (pos(vp)) speeds++;
        if (pos(vp) && dir.every(fin)) { for (let k = 0; k < 3; k++) v[i * 3 + k] = vp * dir[k]; vecs++; }   // Vp is the speed; the cosines its RTN direction
        tp[i] = pos(c(7, i)) ? c(7, i) * KELVIN_EV : NaN;                           // kelvin in this file
        beta[i] = pos(c(11, i)) ? c(11, i) : NaN;
        pr[i * 3] = pos(c(12, i)) ? c(12, i) * 1e-3 : NaN;                          // total, pPa → nPa
        pr[i * 3 + 1] = pos(c(13, i)) ? c(13, i) * 1e-3 : NaN;                      // magnetic, pPa → nPa
        pr[i * 3 + 2] = pos(c(14, i)) ? c(14, i) : NaN;                             // dynamic, nPa
      }
      const t = f64(m.t);
      if (b4.some(isFinite)) sv.fgm = set({ t: [t, 1], b: [b4, 4] });
      if (ni.some(isFinite) || sp.some(isFinite) || tp.some(isFinite)) sv.dis = set({ t: [t, 1], n: [ni, 1], v: [v, 3], speed: [sp, 1], tp: [tp, 1] });
      if (beta.some(isFinite) || pr.some(isFinite) || r.some(isFinite)) sv.stx = set({ t: [t, 1], beta: [beta, 1], p: [pr, 3], r: [r, 1] });
    }
    // HET: 3 electron and 11 proton channels, labeled by the bins HAPI serves; fill is dropped, 0 is a measurement (seen)
    const binsOf = (name) => { const p = hetInfo && (hetInfo.parameters || []).find(x => x.name === name); return (p && p.bins && p.bins[0].centers) || []; };
    if (het.n && !hetInfo) lost("STA_L1_HET", a, b, new Error("its energies did not come"));
    const eE = binsOf("Electron_Flux"), pE = binsOf("Proton_Flux"), hetLines = [], zeros = {};
    if (het.n && eE.length + pE.length) {
      const k = eE.length + pE.length, f = new Float32Array(het.n * k);
      for (let i = 0; i < het.n; i++) for (let j = 0; j < k; j++) { const x = het.cols[j] ? het.cols[j][i] : NaN; f[i * k + j] = seen(x) ? x : NaN; }
      orZeros(sv, zeros, "stHet", "het", f, () => Object.assign(set({ t: [f64(het.t), 1], f: [f, k] }), { moved: het.moved }), { lines: hetLines });
      const PCOL = ["#001af2", "#d90d0d", "#008000", "#ff9900", "#7f33b3", "#008c8c"];             // Helios's fluxPalette, in order
      eE.forEach((e, j) => hetLines.push(Sc_("het", "f", j, PCOL[hetLines.length % 6], `e^{−} ${(+e).toFixed(1)} MeV`)));
      pE.forEach((e, j) => hetLines.push(Sc_("het", "f", eE.length + j, PCOL[hetLines.length % 6], `p^{+} ${(+e).toFixed(0)} MeV`)));
    }
    if (hfr.set) sv.hfr = hfr.set;
    if (lfr.set) sv.lfr = lfr.set;
    const relabel = sv.het ? { stHet: { lines: hetLines } } : {};
    // where CDAWeb's files stop: the merged file lags months behind the radio spectra
    const mergedStop = !sv.fgm && !sv.dis ? stopDay(await hapiInfo("STA_L2_MAGPLASMA_1M", "BTOTAL", true).catch(() => null)) : null;
    const hetStop = stopDay(hetInfo), hfrStop = stopDay(hfr.info);
    const empty = !Object.keys(sv).length && !Object.keys(zeros).length;
    const ago = (d) => d && Date.parse(d + "T23:59:59Z") < a;
    let banner = null;
    const stops = [mergedStop && `${mergedStop} (field and plasma)`, hfrStop && `${hfrStop} (S/WAVES radio)`, hetStop && `${hetStop} (HET particles)`].filter(Boolean).join(", ");
    if (empty) banner = stops ? `No STEREO-A data for this moment yet. CDAWeb's files run to ${stops} so far.` : "No STEREO-A data for this moment on CDAWeb.";
    else if (!sv.fgm && !sv.dis && !m.short) banner = ago(mergedStop) ? `No field or plasma for this moment yet: CDAWeb's merged IMPACT and PLASTIC file runs to ${mergedStop} so far.` : "No field or plasma in this window (CDAWeb STA_L2_MAGPLASMA_1M).";
    const notes = ["STEREO-A in its orbit about the Sun, near 1 AU (the Sun rung shows where), at the spacecraft's own time (not shifted to Earth), via CDAWeb HAPI.",
      sv.fgm ? "Magnetic field in RTN coordinates, 1 minute (IMPACT MAG, merged with PLASTIC in STA_L2_MAGPLASMA_1M). RTN: R from the Sun, T along the Sun's rotation, N completing the set." : "",
      sv.dis ? `Proton density, speed and temperature from PLASTIC, 1 minute. The temperature is converted from kelvin to eV.${vecs ? " The velocity is the speed along its RTN direction cosines." : speeds ? " The file carries no flow direction for this window (none from 2020 on), so only the speed is drawn." : ""}` : "",
      sv.stx ? "Plasma β, the pressures (total and magnetic converted from pPa to nPa) and the distance from the Sun from the same file." : "",
      sv.het ? "HET electron and proton fluxes, 1 minute, labeled by their channels' energies." : hetStop && ago(hetStop) ? `HET particles: CDAWeb's file runs to ${hetStop} so far.` : "",
      sv.hfr || sv.lfr ? "S/WAVES HFR and LFR radio spectra in solar flux units (after 1% background subtraction), drawn against frequency in kHz. Type II and III bursts appear here." : ""].filter(Boolean).join(" ");
    return { sv, zeros, bu: null, kind: "sta", label, relabel, empty, banner, notes };
  }

  // ───────────────────────── the Van Allen Probes (Helios's fetchRBSP) ─────────────────────────
  // Launched 2012-08-30. RBSP-B was switched off on 2019-07-19 and RBSP-A on 2019-10-18, the days SSCWeb's ephemerides
  // end; CDAWeb's EMFISIS field files end 2019-07-16 and 2019-10-14 (HAPI info, 2026-11-27).
  const RBSP_END = { A: Date.UTC(2019, 9, 18, 1), B: Date.UTC(2019, 6, 19, 1) };
  // EMFISIS fills with −1e5 (read back as −99999.9), not CDAWeb's −1e31: past 9e4 nT is fill (perigee is near 1000 nT)
  const EMFISIS_FILL = 9e4;
  /** One HOPE moment group as Helios's hopeMoments: T∥, T⊥ and N, then their flags ("0=OK"). A set flag drops its value
   *  (a T⊥ also where the Tperp-consistency flag is set); a flag that is fill (−128) says nothing. */
  function hopeSet(r) {
    const ok = (f) => !(isFinite(f) && f !== 0 && f !== -128), n = r.n, N = new Float32Array(n), TA = new Float32Array(n), TP = new Float32Array(n);
    let dropped = 0;
    for (let i = 0; i < n; i++) {
      const c = (k) => r.cols[k][i], ta = c(0), tp = c(1), d = c(2);
      N[i] = TA[i] = TP[i] = NaN;
      if (isFinite(ta)) { if (ok(c(3))) TA[i] = ta; else dropped++; }
      if (isFinite(tp)) { if (ok(c(3)) && ok(c(4))) TP[i] = tp; else dropped++; }
      if (isFinite(d)) { if (ok(c(5))) N[i] = d; else dropped++; }
    }
    const any = [N, TA, TP].some(x => x.some(isFinite));
    return { S: any ? set({ t: [f64(r.t), 1], n: [N, 1], tpar: [TA, 1], tperp: [TP, 1] }) : null, dropped };
  }
  /** A Van Allen Probe, as Helios's fetchRBSP: the EMFISIS field (GSE, 4 s), ECT/HOPE's ion and electron moments
   *  (partial, screened by their own flags) and EMFISIS's upper-hybrid electron density. Checked against CDAWeb's HAPI
   *  on 2026-11-27: three id spellings (RBSP-A_ for EMFISIS, RBSPA_ for ECT); HOPE ions in group @0 and electrons in @1;
   *  the field's CSV carries three digits, so it is read in HAPI's binary format. */
  async function rbspWindow(key) {
    const L = key.slice(-1).toUpperCase(), label = `RBSP-${L}`, [a, b] = window_, nil = { t: new Float64Array(0), cols: [], n: 0 };
    const endDay = iso(RBSP_END[L]).slice(0, 10);
    if (a >= RBSP_END[L]) {
      const ended = `Van Allen Probe ${L} flew from 2012-08-30 until it was switched off on ${endDay}. Pick a moment before then for its data.`;
      track(label, Promise.resolve({ empty: true }));
      return { sv: {}, bu: null, kind: "rbsp", label, empty: true, ended, banner: `${label}'s mission ended on ${endDay}.`, notes: ended };
    }
    const hope = `RBSP${L}_REL04_ECT-HOPE-MOM-L3`;
    const [m, ion, ele, uh] = await Promise.all([
      track(`${label} EMFISIS field (GSE, 4 s)`, hapiBin(`RBSP-${L}_MAGNETOMETER_4SEC-GSE_EMFISIS-L3`, ["Mag", "Magnitude", "magInvalid"], [["d", 3], ["d", 1], ["i", 1]], a, b)).catch(() => nil),
      // dataset order (HAPI error 1411 otherwise): @0 parameters 1, 4, 10, 17, 20, 23; @1 parameters 1, 2, 4, 5, 6, 7
      track(`${label} HOPE ion moments`, hapi(`${hope}@0`, ["Tpar_p_30", "Tperp_p_30", "Ion_density", "p_T_flag", "p_Tperp_flag", "p_Dens_flag"], a, b, true)).catch(orNone(nil)),
      track(`${label} HOPE electron moments`, hapi(`${hope}@1`, ["Tpar_e_200", "Tperp_e_200", "Dens_e_200", "e_T_flag", "e_Tperp_flag", "e_Dens_flag"], a, b, true)).catch(orNone(nil)),
      track(`${label} EMFISIS upper-hybrid density`, hapiBin(`RBSP-${L}_DENSITY_EMFISIS-L4`, ["density"], [["d", 1]], a, b)).catch(() => nil),
    ]);
    const sv = {};
    let invalid = 0;
    if (m.n) {                                                // the field, GSE, nT; the team's magInvalid flag and the fill dropped
      const b4 = new Float32Array(m.n * 4);
      for (let i = 0; i < m.n; i++) {
        const v = [m.cols[0][i], m.cols[1][i], m.cols[2][i]], bt = m.cols[3][i], f = m.cols[4][i], bad = isFinite(f) && f !== 0 && f !== -128;
        const ok = !bad && v.every(x => isFinite(x) && Math.abs(x) < EMFISIS_FILL);
        if (bad) invalid++;
        for (let c = 0; c < 3; c++) b4[i * 4 + c] = ok ? v[c] : NaN;
        b4[i * 4 + 3] = !bad && isFinite(bt) && Math.abs(bt) < EMFISIS_FILL ? bt : ok ? Math.hypot(...v) : NaN;
      }
      if (b4.some(isFinite)) sv.fgm = set({ t: [f64(m.t), 1], b: [b4, 4] });
    }
    const hi = hopeSet(ion), he = hopeSet(ele);
    if (hi.S) sv.dis = hi.S;
    if (he.S) sv.des = he.S;
    if (uh.n) {
      const t = [], v = [];
      for (let i = 0; i < uh.n; i++) { const x = uh.cols[0][i]; if (x > 0 && x < 1e6) { t.push(uh.t[i]); v.push(x); } }
      if (t.length) sv.uh = set({ t: [f64(t), 1], v: [f32(v), 1] });
    }
    const empty = !Object.keys(sv).length, dropped = hi.dropped + he.dropped;
    const banner = empty ? `No ${label} data for this window on CDAWeb (EMFISIS and HOPE).`
      : !sv.dis && !sv.des && !ion.short && !ele.short ? "No HOPE moments in this window. The L3 product leaves them out where the distribution is too poorly sampled to integrate, which is common near perigee. The field and the upper-hybrid density are unaffected." : null;
    const notes = [`${label} (Van Allen Probes) in the inner magnetosphere, via CDAWeb HAPI.`,
      sv.fgm ? `Magnetic field in GSE, 4 s (EMFISIS L3), read in HAPI's binary format. Samples the team flags invalid, and its −100000 nT fill, are left out${invalid ? ` (${invalid} in this window)` : ""}.` : "",
      sv.dis || sv.des ? "Densities and temperatures from ECT/HOPE (L3 moments). They are partial moments, above HOPE's published low-energy cutoffs." : "",
      sv.dis || sv.des ? "Nᵢ is H⁺ + He⁺ + O⁺ above 30 eV. Nₑ is the electrons above 200 eV. Neither is the plasma density, which the EMFISIS upper-hybrid line gives." : "",
      sv.dis || sv.des ? "The ion temperatures are the protons' above 30 eV. The electron temperatures are above 200 eV." : "",
      "HOPE publishes no bulk velocity, so there are no velocity panels.",
      dropped ? `${dropped} HOPE values are left out where the file's own quality flags (temperature, T⊥ consistency, density) are set.` : "",
      sv.uh ? "Nₑ (upper hybrid) is EMFISIS's L4 density from the upper-hybrid line." : "",
      `${label} flew 2012-08-30 to ${endDay}.`].filter(Boolean).join(" ");
    return { sv, bu: null, kind: "rbsp", label, empty, banner, notes };
  }

  // ───────────────────────── Arase / ERG (Helios's fetchArase) ─────────────────────────
  // MEP's tables (keV), as Helios transcribed them from the L2 files and HAPI's bins: served high → low with the top
  // channel twice, so column 0 is skipped; HEP-L is served ascending; LEP-i is served high → low with its top twice and
  // three unphysical slots at the bottom (0.004, −0.0025, −0.047 keV), so columns 1–28 are read (Helios's araseLEPi…)
  const ARASE_LAUNCH = Date.UTC(2016, 11, 20, 11);
  const ARASE_MEPE_KEV = [7.031, 8.405, 10.047, 11.999, 14.326, 17.116, 20.458, 24.466, 29.259, 35.025, 41.965, 50.335, 60.432, 72.649, 87.505];
  const ARASE_MEPI_KEV = [5, 6, 8, 10, 12, 15, 19, 23, 29, 36, 45, 56, 70, 88, 110];
  const ARASE_HEPL_KEV = [63.0, 95.0, 120.5, 145.8, 176.7, 214.0, 259.3, 313.6, 378.8, 457.9, 554.0, 669.1, 792.2, 921.8, 1181.4, 1590.8];
  const ARASE_LEPI_KEV = [0.010, 0.017, 0.023, 0.029, 0.036, 0.049, 0.065, 0.086, 0.114, 0.151, 0.201, 0.268, 0.356, 0.473,
    0.629, 0.836, 1.112, 1.478, 1.965, 2.613, 3.474, 4.618, 6.139, 8.162, 10.851, 14.425, 19.174, 25.474];
  /** A spectrogram set from served columns: energies ascending, colOf(j) the served column of channel j, scale(j) a
   *  factor per channel. Negative flux (background subtraction) is drawn blank; zeros at the bottom of the scale. */
  function columnSpec(r, energies, colOf, scale, sp) {
    const nc = energies.length, flux = new Float32Array(r.n * nc);
    for (let i = 0; i < r.n; i++) for (let j = 0; j < nc; j++) { const col = r.cols[colOf(j)], v = col ? col[i] : NaN; flux[i * nc + j] = isFinite(v) ? v * scale(j) : NaN; }
    if (!flux.some(isFinite)) return null;
    return set({ t: [f64(r.t), 1], spec: [spec8(flux, r.n, nc, sp), nc], etab: [Float32Array.from(energies), nc], eidx: [new Uint8Array(r.n), 1] });
  }
  /** Arase, as Helios's fetchArase: MGF's field (GSE, 8 s), the MEP-e and MEP-i spectra (number flux per keV, turned
   *  into energy flux per eV on an eV axis, as Helios's ARASE-1 fix: E[keV] · j), HEP-L's electrons (63 keV–1.6 MeV) and,
   *  under Plot selection, LEP-i's H⁺ and O⁺ (Helios's opt-in "arase.lep"). CDAWeb holds no Arase plasma moments. */
  async function araseWindow() {
    const [a, b] = window_, nil = { t: new Float64Array(0), cols: [], n: 0 }, label = "Arase";
    if (b < ARASE_LAUNCH) {
      const ended = "Arase launched on 2016-12-20. Pick a moment after then for its data.";
      track(label, Promise.resolve({ empty: true }));
      return { sv: {}, bu: null, kind: "arase", label, empty: true, ended, banner: "Arase launched on 2016-12-20.", notes: ended };
    }
    const [mg, me, mi, hep, lep] = await Promise.all([
      track("Arase MGF field (GSE, 8 s)", hapi("ERG_MGF_L2_8SEC", ["mag_8sec_gse", "magt_8sec"], a, b, true)).catch(() => nil),
      track("Arase MEP-e electrons", hapi("ERG_MEPE_L2_OMNIFLUX", ["FEDO"], a, b, true)).catch(() => nil),
      track("Arase MEP-i ions", hapi("ERG_MEPI_L2_OMNIFLUX", ["FPDO"], a, b, true)).catch(() => nil),
      track("Arase HEP-L electrons", hapi("ERG_HEP_L2_OMNIFLUX@1", ["FEDO_L"], a, b, true)).catch(() => nil),
      track("Arase LEP-i ions", hapi("ERG_LEPI_L2_OMNIFLUX", ["FPDO", "FODO"], a, b, true)).catch(() => nil),
    ]);
    const sv = {};
    if (mg.n) {
      const b4 = new Float32Array(mg.n * 4);
      for (let i = 0; i < mg.n; i++) {
        const v = [0, 1, 2].map(c => mg.cols[c][i]), bt = mg.cols[3][i], ok = v.every(isFinite);
        for (let c = 0; c < 3; c++) b4[i * 4 + c] = ok ? v[c] : NaN;
        b4[i * 4 + 3] = isFinite(bt) ? bt : ok ? Math.hypot(...v) : NaN;
      }
      if (b4.some(isFinite)) sv.fgm = set({ t: [f64(mg.t), 1], b: [b4, 4] });
    }
    const one = () => 1, perEV = (E) => (j) => E[j];          // E[keV] · j[1/(cm² s sr keV)] = eV/(cm² s sr eV)
    const eV = (E) => E.map(e => e * 1000);
    const mepe = me.n ? columnSpec(me, eV(ARASE_MEPE_KEV), (j) => 15 - j, perEV(ARASE_MEPE_KEV), "des") : null;
    const mepi = mi.n ? columnSpec(mi, eV(ARASE_MEPI_KEV), (j) => 15 - j, perEV(ARASE_MEPI_KEV), "dis") : null;
    const hepl = hep.n ? columnSpec(hep, ARASE_HEPL_KEV, (j) => j, one, "nflux") : null;
    const lepH = lep.n ? columnSpec(lep, ARASE_LEPI_KEV, (j) => 28 - j, one, "nflux") : null;
    const lepO = lep.n ? columnSpec(lep, ARASE_LEPI_KEV, (j) => 60 - j, one, "nflux") : null;
    if (mepe) sv.mepe = mepe;
    if (mepi) sv.mepi = mepi;
    if (hepl) sv.hepl = hepl;
    if (lepH) sv.lepH = lepH;
    if (lepO) sv.lepO = lepO;
    const empty = !Object.keys(sv).length;
    const mgfStop = empty ? stopDay(await hapiInfo("ERG_MGF_L2_8SEC", "magt_8sec", true).catch(() => null)) : null;
    const banner = empty ? `No Arase data for this window on CDAWeb${mgfStop && Date.parse(mgfStop + "T23:59:59Z") < a ? `: its L2 files run to ${mgfStop} so far` : ""}.` : null;
    const notes = ["Arase (ERG, JAXA) in the inner magnetosphere, via CDAWeb HAPI.",
      sv.fgm ? "Magnetic field in GSE, 8 s (MGF L2)." : "",
      sv.mepe || sv.mepi ? "Electron and ion spectra from MEP-e (7–87 keV) and MEP-i (5–110 keV/q). The files carry number flux per keV. It is drawn as energy flux per eV, E × j, on an axis in eV, as Helios draws it." : "",
      sv.hepl ? "HEP-L electrons (63 keV–1.6 MeV), number flux per keV. Negative values left by background subtraction are blank." : "",
      sv.lepH || sv.lepO ? "Plot selection adds LEP-i's H⁺ and O⁺ omni number flux (10 eV–25 keV/q)." : "",
      "CDAWeb holds no Arase plasma moments, so there are no density, velocity or temperature panels.",
      "LEP-e is not drawn: CDAWeb's HAPI serves none of it. PWE waves and the EFD electric field are in the Helios app."].filter(Boolean).join(" ");
    return { sv, bu: null, kind: "arase", label, empty, banner, notes };
  }

  // ───────────────────────── Geotail (Helios's fetchGeotail) ─────────────────────────
  // Geotail's last data recorder failed on 2022-06-28: every science product ends 2022-06-27, while the orbit files run on
  // to the end of the mission (2022-11-28). The key-parameter files are read, and CPI's definitive file (GE_H0_CPI), whose
  // last record is of 2020-08-29T23:57:13Z. CDAWeb also has a 3-s field and 12-s LEP moments for 2001 to 2006
  // (GE_EDB3SEC_MGF, GE_EDA12SEC_LEP). Helios reads them; this page does not yet.
  const GEOTAIL_SCIENCE_END = Date.UTC(2022, 5, 28), GE_DEFINITIVE_END = Date.UTC(2020, 7, 30);
  const GE_BESIDE = 900e3;                                  // CPI's records are read this far beyond both ends of a window (ms): what lies beside a record decides on it (geotailIons)
  const GE_I2 = -32768, GE_I4 = -2147483648;                // the fills HAPI declares for Geotail's integer variables
  const geOK = (v, fill) => isFinite(v) && v !== fill && Math.abs(v) < 1e20;
  const GE_EPIC_KEV = [67.32, 81.13, 99.20, 123.05, 154.22, 195.15, 248.86, 319.62, 413.61, 538.83, 749.96, 1111.27];   // Helios's nominal EPIC/ICS table. (The dataset has the energies of each record too, IDiffI_I_Energy, and more than one set of them: to be read when CDAWeb answers. The window says so)
  /** CPI's ion moments for one window, with one source a record. The rule is that of Helios's HSODataClient.geotailIons, where the checks against OMNI
   *  and LEP are written down: change both. CPI has a solar-wind analyzer, whose moments hold in the wind and the sheath, and a hot-plasma analyzer, for
   *  the tail. Its definitive file has the first one's moments, its key parameters (GE_K0_CPI) those of both.
   *   - Density and velocity are the definitive file's where it has a velocity. Where it has no record within three minutes they are the key parameters'
   *     solar-wind analyzer's: a record or two that it skips are no gap to fill (on 2017-09-11 the key parameters have false velocities in such places).
   *     Where neither has a velocity, the density is the hot-plasma analyzer's.
   *   - Temperature is the definitive file's in the wind and two thirds of the hot-plasma analyzer's mean energy elsewhere. The wind is a narrow beam. The
   *     solar-wind analyzer resolves it. The hot-plasma one looks all around in wide sectors and does not, and energetic particles raise its mean
   *     energy. The sheath's ions fill more than the solar-wind analyzer sees, and its temperature is then far too low (0.16 times LEP's on 1997-01-10).
   *     So the wind is told by the definitive file's own moments: the flow's energy is above 18 times its mean energy (3/2 of its temperature), an ion
   *     sonic Mach number of 5.7. The bow shock leaves the sheath below that, except far down its flanks. In the wind the median is 85.
   *     The solar-wind analyzer can also catch a thin slice of a slower and hotter plasma. The hot-plasma one then sees less than the whole flow. In the
   *     wind it does so only where a background of particles is in its moments, and a background that takes a share of the speed brings the same share of
   *     its own mean energy, at least 2.5 keV. So its share of the speed and its mean energy over 2.5 keV have a sum of about 1 in the wind, with a
   *     background or without. Below 0.85 it is no wind.
   *     Both are medians of eleven of the definitive file's records, 9 to 18 minutes, and a record without a velocity counts as no wind. So one source
   *     holds over a stretch. A drop-out in the wind stays empty. No record more than ten minutes away is among the eleven.
   *     Found on 74 windows of 4 hours, measured once on 107 others: over 10 times off OMNI's are 0.3 % of the records in ordinary wind and 1.1 % in
   *     proton events. The hot wind behind a shock is not told from the sheath (2001-09-26, 2003-10-29), nor is the thin wind of 1999-05-11.
   *  Two kinds of the solar-wind analyzer's records are left out, as if it had no velocity there:
   *   - A glitch: a key-parameter record with more than a hundred times the hot-plasma analyzer's density. Two are 430 and 393 cm⁻³ in a tail of 0.3 and 0.1
   *     (2011-08-05 18:58:40, 2012-08-20 07:56:05). Of 8,370 records from 1994 to 2022, three are above a hundred, and the next is at 32.
   *   - A flow that the hot-plasma analyzer denies. That one looks all around, so a flow is in its moments too. A record goes where every hot-plasma record
   *     within 96 s says both that the flow is slower than the hot ions' thermal speed (½·mₚ·V² below 2/3 of their mean energy) and that they carry less
   *     than half of it (their density times their speed along it is below half of n·V). Solar energetic particles fill all channels of both analyzers
   *     alike, and the solar-wind one then reads a steady 250 to 350 km/s from the Sun wherever Geotail is: on 2001-11-05 it was 9 R_E from the Earth on
   *     the night side, in a field of 87 nT, with the wind at 397 km/s.
   *     A record of the definitive file goes too where the hot-plasma records within 96 s all have less than half of its speed along it, and no
   *     key-parameter record there has a velocity of the solar-wind analyzer. The file has a velocity from 0.5 cm⁻³ on, and just above that it can be the
   *     background's: 274 km/s for three hours of 2006-04-03, inside the magnetopause, where LEP has 11 km/s.
   *  A record gives the same source, value and time in every window that holds it: what decides on it lies within 15 minutes, and that much more is read at
   *  both ends (GE_BESIDE). The exception is a density of the solar-wind analyzer without a velocity: it is drawn only where all the hours read have no
   *  velocity and no density of the hot-plasma analyzer.
   *  def: [t, Vx, Vy, Vz, T in K, n], stamped at the start; swN, hpN, hpE: [t, value] above 0; swV: [t, Vx, Vy, Vz]; hpV: [t, Vx, Vy]; t in s, ascending.
   *  → n, T: [t, value, source]; v: [t, Vx, Vy, Vz, source]; source: GE_DEF, GE_KEY or GE_HOT; covered: [t, what it was moved by], the definitive file's
   *    records; and as [t]: glitches, those left out; slow, the definitive records in slow magnetosheath, where the hot-plasma
   *    analyzer has above 5 times the density, below 700 eV and below 3/4 of the speed (0.85 to 1.03 of it in the wind); apart50, those
   *    outside the wind where the two analyzers' densities are more than 50 times apart; slowWind, those in wind below 325 km/s; heated, those outside
   *    the wind where the hot-plasma analyzer's mean energy is above 700 eV; denied: [t, whether the record would have been drawn] for every denied
   *    one of either file. */
  const GE_DEF = "CPI solar wind, GE_H0_CPI", GE_KEY = "CPI solar wind, GE_K0_CPI", GE_HOT = "CPI hot plasma, GE_K0_CPI";
  const GE_LEP = "LEP, GE_K0_LEP";
  function geotailIons(def, swN, swV, hpN, hpE, hpV) {
    // The records are 48 s apart to March 2006 and about 100 s later. Each goes to half of the way to the next one, at most 55 s, or to half of 48 or 99 s
    // where a gap follows: a step of more than one and a half records.
    const half = def.map(([tag], i) => {
      const usual = T0 + tag * 1000 > Date.UTC(2006, 2, 15) ? 99 : 48, step = i + 1 < def.length ? def[i + 1][0] - tag : 0;
      return (step > 0 && step <= 1.5 * usual ? Math.min(step, 110) : usual) / 2;
    });
    const swAt = new Map(swN), hotN = new Map(hpN), hotE = new Map(hpE), glitch = (t) => swAt.get(t) > 100 * hotN.get(t);
    const hot3 = hpV.filter(([t]) => hotN.has(t) && hotE.has(t)).map(([t, x, y]) => ({ t, n: hotN.get(t), E: hotE.get(t), x, y })), denied = [];
    /** False where the hot-plasma analyzer denies a flow of n cm⁻³ at (x, y, z) km/s. Its own velocity has no z: the two are compared in the X–Y plane. */
    const holds = (t, drawn, n, x, y, z) => {
      const near = hot3.filter(h => Math.abs(h.t - t) <= 96), u2 = x * x + y * y, along = (h) => h.x * x + h.y * y;
      const no = near.length > 0 && (near.every(h => 5.2198e-3 * (u2 + z * z) < h.E * 2 / 3 && h.n * along(h) < 0.5 * n * u2)
        || (near.every(h => along(h) < 0.5 * u2) && !swV.some(r => Math.abs(r[0] - t) <= 96)));
      if (no) denied.push([t, drawn]);
      return !no;
    };
    const real = (x) => Math.abs(x) < 1e20, covered = [], beam = [];
    for (const [i, [tag, vx, vy, vz, T, n]] of def.entries()) {
      const t = tag + half[i], hasN = real(n) && n > 0, hasV = [vx, vy, vz].every(real) && (vx !== 0 || vy !== 0 || vz !== 0);
      if (hasN || hasV) covered.push([t, half[i]]);
      if (hasN && hasV && holds(t, true, n, vx, vy, vz)) beam.push({ i, t, n, v: [t, vx, vy, vz, GE_DEF], T: real(T) && T > 0 ? T * KELVIN_EV : null });
    }
    /** The records with none of `times` within s seconds. */
    const apart = (p, times, s = 60) => { let k = 0; return p.filter(([t]) => { while (k < times.length && times[k] < t - s) k++; return k === times.length || times[k] > t + s; }); };
    /** For each beam record the hot-plasma analyzer's nearest value, at most 96 s away. */
    const beside = (p) => { let k = 0; return beam.map(({ t }) => { while (k + 1 < p.length && Math.abs(p[k + 1][0] - t) <= Math.abs(p[k][0] - t)) k++; return k < p.length && Math.abs(p[k][0] - t) <= 96 ? p[k][1] : null; }); };
    /** The median over the h records before and after each one too, of those that `among` lets in; null where they have no value. */
    const median = (r, h, among = () => true) => r.map((_, i) => { const w = r.filter((x, j) => Math.abs(j - i) <= h && x !== null && among(i, j)).sort((p, q) => p - q); return w.length ? w[w.length >> 1] : null; });
    const inOrder = (p) => p.sort((x, y) => x[0] - y[0]), beamAt = beam.map(r => r.t), rest = new Set(apart(swV, covered.map(r => r[0]), 180).map(r => r[0])), glitches = [...rest].filter(glitch);
    const restV = swV.filter(([t, ...v]) => !glitch(t) && holds(t, rest.has(t), swAt.get(t), ...v) && rest.has(t)).map(r => [...r, GE_KEY]), v = inOrder([...restV, ...beam.map(r => r.v)]);
    const sw = swN.map(r => [...r, GE_KEY]), hp = hpN.map(r => [...r, GE_HOT]);
    let n = hp.length ? hp : sw;                             // (without a velocity)
    if (v.length) {
      // a record with neither a beam nor hot ions, within ten minutes of a beam, is a drop-out of the solar-wind analyzer (it then reads 0.01 to 0.5
      // cm⁻³) and stays empty (196 drop-outs of 1997 to 2021 were at most six minutes from one); 150 eV, in the plasma's own frame
      const seen = new Set(restV.map(r => r[0])), away = new Set(apart(hpE, v.map(r => r[0]), 600));
      const cold = new Set(hpE.filter(r => r[1] < 150 && !away.has(r)).map(r => r[0]));
      n = inOrder([...apart(inOrder([...sw.filter(r => seen.has(r[0])), ...hp.filter(r => !seen.has(r[0]) && !cold.has(r[0]))]), beamAt), ...beam.map(r => [r.t, r.n, GE_DEF])]);
    }
    // ½·mₚ·V² in eV, with V in km/s: 5.22e-3 V²
    const ram = beam.map(({ v: [, x, y, z] }) => 5.2198e-3 * (x * x + y * y + z * z)), hots = beside(hot3.map(h => [h.t, h]));
    // the share of a record's velocity that the hot-plasma analyzer sees along it
    const share = beam.map(({ v: [, x, y] }, k) => (!hots[k] || (x === 0 && y === 0) ? null : (hots[k].x * x + hots[k].y * y) / (x * x + y * y)));
    const flow = median(beside(hpE).map((e, k) => (e === null ? null : ram[k] / e)), 2), over = median(beside(hpN).map((x, k) => (x === null ? null : x / beam[k].n)), 2);
    const energy = median(beside(hpE), 2), part = median(share, 2), wide = (k, x) => flow[k] !== null && flow[k] <= 8 && over[k] !== null && over[k] > x;
    // the wind, by most of eleven of the definitive file's records, none of them more than ten minutes away
    const own = def.map(() => 0), sees = def.map(() => null);
    beam.forEach((r, k) => { own[r.i] = r.T === null ? null : ram[k] / (1.5 * r.T); if (share[k] !== null) sees[r.i] = share[k] + hots[k].E / 2500; });
    const close = (i, j) => Math.abs(def[j][0] - def[i][0]) <= 600, mach = median(own, 5, close), seen = median(sees, 5, close), inWind = def.map((_, i) => mach[i] > 18 && (seen[i] === null || seen[i] > 0.85));
    const when = (f) => beam.filter((r, k) => f(k, inWind[r.i])).map(r => [r.t]), windAt = def.map((r, i) => r[0] + half[i]).filter((_, i) => inWind[i]);
    // the hot-plasma analyzer's average energy is 3/2 kT; the solar-wind one's is in the spacecraft frame, where the beam's ½mV² dominates it
    const hot = apart(hpE.map(([t, e]) => [t, e * 2 / 3, GE_HOT]), windAt, 96), wind = beam.filter(r => inWind[r.i] && r.T !== null).map(r => [r.t, r.T, GE_DEF]);
    return { n, v, T: inOrder([...hot, ...wind]), covered, glitches: glitches.map(t => [t]), denied,
      slow: when(k => wide(k, 5) && energy[k] < 700 && part[k] !== null && part[k] < 0.75), apart50: when(k => wide(k, 50)),
      slowWind: when((k, w) => w && ram[k] < 551), heated: when((k, w) => !w && energy[k] > 700) };   // (551 eV: 325 km/s)
  }
  /** Geotail, as Helios's fetchGeotail: MGF's key-parameter field (0.1-nT counts), CPI's plasma (geotailIons; zero is CPI's
   *  no-measurement marker), LEP's key-parameter density and flow speed (DQF-screened), and, under Plot selection, LEP's
   *  count spectra on each record's own energy table and EPIC's energetic ions (Helios's opt-in "geotail.lep" and "geotail.epi"). */
  async function geotailWindow() {
    const [a, b] = window_, nil = { t: new Float64Array(0), cols: [], n: 0 }, label = "Geotail";
    if (a >= GEOTAIL_SCIENCE_END) {
      const ended = "Geotail returned no science after 2022-06-27. Its last data recorder failed on 2022-06-28, and the mission ended on 2022-11-28. Only the orbit files cover this moment, which is why the spacecraft is still drawn.";
      track(label, Promise.resolve({ empty: true }));
      return { sv: {}, bu: null, kind: "geotail", label, empty: true, ended, banner: "Geotail's science ends on 2022-06-27.", notes: ended };
    }
    const early = a - GE_BESIDE, late = b + GE_BESIDE;          // CPI's two files are read this far, and cut to the window below
    let lostDef = false, lostKey = false; const own = [];    // own: what did not come of these two, which the banner says itself
    const [mg, cpi, lep, epi, h0] = await Promise.all([
      track("Geotail MGF field (key parameters)", hapi("GE_K0_MGF", ["IB_vector"], a, b, true)).catch(() => nil),
      // dataset order: SW_P_Den, SW_P_AVGE, SW_V[3], HP_P_Den, HP_P_AVGE, HP_V[2]
      track("Geotail CPI plasma", hapi("GE_K0_CPI", ["SW_P_Den", "SW_P_AVGE", "SW_V", "HP_P_Den", "HP_P_AVGE", "HP_V"], early, late, true)).catch((e) => { lostKey = true; own.push(...(e.cuts || [])); return nil; }),
      // N0, V0[3], EA_E[32×4], EA_I[32×4], DQF, energy_e[32], energy_p[32]: columns 0, 1–3, 4–131, 132–259, 260, 261–292, 293–324
      track("Geotail LEP", hapi("GE_K0_LEP", ["N0", "V0", "EA_E", "EA_I", "DQF", "energy_e", "energy_p"], a, b, true)).catch(() => nil),
      track("Geotail EPIC", hapi("GE_K0_EPI", ["IDiffI_I", "EIntI_I"], a, b, true)).catch(() => nil),
      // SW_Vc[3], SW_T, SW_P_Den
      early < GE_DEFINITIVE_END ? track("Geotail CPI plasma (definitive)", hapi("GE_H0_CPI", ["SW_Vc", "SW_T", "SW_P_Den"], early, late, true)).catch((e) => { lostDef = true; own.push(...(e.cuts || [])); return nil; }) : nil,
    ]);
    const sv = {}, zeros = {}, relabel = {}, pos = (x) => isFinite(x) && x > 0;
    if (mg.n) {                                               // 0.1-nT counts: the INT2 fill screened before the scaling
      const b4 = new Float32Array(mg.n * 4);
      for (let i = 0; i < mg.n; i++) {
        const v = [0, 1, 2].map(c => mg.cols[c][i]), ok = v.every(x => geOK(x, GE_I2));
        for (let c = 0; c < 3; c++) b4[i * 4 + c] = ok ? v[c] * 0.1 : NaN;
        b4[i * 4 + 3] = ok ? Math.hypot(...v) * 0.1 : NaN;
      }
      if (b4.some(isFinite)) { sv.fgm = set({ t: [f64(mg.t), 1], b: [b4, 4] }); sv.fgm.moved = mg.moved; }
    }
    // CPI: 0 where it did not measure, which is dropped
    const c = (k, i) => (cpi.cols[k] ? cpi.cols[k][i] : NaN), rows = (r, f) => { const out = []; for (let i = 0; i < r.n; i++) { const x = f(i); if (x) out.push([r.t[i], ...x]); } return out; };
    const above0 = (k) => rows(cpi, i => pos(c(k, i)) && [c(k, i)]), swN = above0(0), hpN = above0(5), hpE = above0(6);
    const swV = rows(cpi, i => { const v = [c(2, i), c(3, i), c(4, i)]; return v.every(isFinite) && v.some(x => x !== 0) && v; });
    const hpVs = rows(cpi, i => { const v = [c(7, i), c(8, i)]; return v.every(isFinite) && v.some(x => x !== 0) && v; });
    const ions = geotailIons(rows(h0, i => h0.cols.map(q => q[i])), swN, swV, hpN, hpE, hpVs), inView = (p) => p.filter(([t]) => t >= sec(a) && t <= sec(b));
    const N = inView(ions.n), V = inView(ions.v), T = inView(ions.T), hpV = inView(hpVs), hasHot = inView(hpN).length > 0, hasBeam = inView(swN).length > 0, at = (p) => [f64(p.map(r => r[0])), 1];
    // (with each record's source, for a saved file, and what the definitive ones were moved by: "48", or "48 to 49" where they differ)
    const by = [...new Set(inView(ions.covered).map(r => Math.round(r[1])))].sort((p, q) => p - q), movedBy = by.length > 1 ? `${by[0]} to ${by[by.length - 1]}` : by[0];
    const sourced = (p, s) => Object.assign(s, { source: p.map(r => r[r.length - 1]), ...(by.length ? { moved: ["GE_H0_CPI", movedBy] } : {}) }), low = "In the solar wind, the density and velocity of GE_K0_CPI's solar-wind analyzer can read low.";
    // What is said of the records left out, where there are any. In their place is the hot-plasma analyzer's density, which rises and falls with the
    // solar-wind one's on such days (from 10 to 37 cm⁻³ and from 3 to 13 on 2001-11-05).
    const tenth = (p) => p.length > N.length / 10, denied = inView(ions.denied), glitches = inView(ions.glitches).length, many = tenth(denied), denial = !many && !denied.some(r => r[1]) ? ""
      : "Records of CPI's solar-wind analyzer are left out where they show a flow that its hot-plasma analyzer does not. Background counts can cause such records, above all in solar proton events. The hot-plasma density can then be too high.";
    // …and of those that are drawn and doubtful, where they are more than a tenth. In slow wind the median of 61 hours, on eight days of 2003 to 2012, is
    // 0.6 times OMNI's density. In faster wind it is 1.3 times (87 hours). In slow magnetosheath LEP has five times the definitive density (above).
    // In the proton event of 2000-11-09 the two analyzers read 0.5 and 100 cm⁻³ in a wind of 10; elsewhere outside the wind they were at most 28 times apart.
    const lowSlow = !tenth(inView(ions.slowWind)) ? "" : "In solar wind below about 325 km/s, the density of CPI's definitive file often reads low.";
    const slow = !tenth(inView(ions.slow)) ? "" : "In slow magnetosheath, the density of CPI's definitive file can read several times too low and its speed too high.";
    const wild = !tenth(inView(ions.apart50)) ? "" : "CPI's two analyzers differ by more than 50 times in density here. Solar energetic particles can cause that. Neither may be right.";
    // (such a mean energy outside the magnetosphere was found in proton events only: in the hot wind behind a shock it is not told from the sheath)
    const heated = !tenth(inView(ions.heated)) ? "" : "The temperature from CPI's hot-plasma analyzer can read far too high here. Solar energetic particles can cause that.";
    const blind = !lostKey ? "" : `CDAWeb did not send CPI's key parameters (GE_K0_CPI).${V.length ? " Without them, false records of its definitive file cannot be left out." : ""}`;
    const says = (o) => Object.fromEntries(Object.entries(o).map(([k, p]) => [k, p.filter(Boolean).join(" ")]).filter(r => r[1])), doubts = [lowSlow, slow, wild, blind];
    // The key parameters' solar-wind analyzer read 0.29, 0.63 and 0.49 times OMNI's density on 2021-02-12, 03-05 and 03-10, and 0.83 to 0.92 times its
    // speed. The window says so where more than a tenth of its density is from there (a record or two at a seam say nothing). Without the definitive file
    // the temperature is the hot-plasma analyzer's in the wind too: 1.5 to 18 times OMNI's on six days of 2020 to 2022.
    const keyed = lostDef ? V.length > 0 : tenth(N.filter(r => r[2] === GE_KEY)), warm = keyed ? "In the solar wind, the temperature from CPI's hot-plasma analyzer can read far too high." : "";
    // What the rules of geotailIons cannot tell, in the note and in a saved file that has records of it (issues 24 and 25: the rules themselves are as they were)
    const nLimit = "A density of CPI's solar-wind analyzer without a velocity is drawn only where none of the loaded hours has a velocity of that analyzer or a density of the hot-plasma one. So the same low density can be drawn in one window and missing in another.";
    const tLimit = !h0.n ? "" : "The temperature is taken from the definitive file or from the hot-plasma analyzer by up to eleven of the definitive file's records, none more than ten minutes away. A record without a velocity or a density counts as no solar wind. The page does not know whether the plasma was too thin there or the measurement is missing. In the solar wind, where more than half of the records are like that, the temperature is the hot-plasma analyzer's, which can read far too high there. Where fewer are, there is no temperature at those records.";
    let hpVn = 0;
    if (N.length) sv.dis = Object.assign(sourced(N, set({ t: at(N), n: [f32(N.map(r => r[1])), 1] })), { says: says({ [GE_DEF]: doubts, [GE_KEY]: [low], [GE_HOT]: [denial, wild] }), limits: nLimit });
    if (V.length) sv.cpiV = Object.assign(sourced(V, set({ t: at(V), v: [f32(V.flatMap(r => r.slice(1, 4))), 3], speed: [f32(V.map(r => Math.hypot(r[1], r[2], r[3]))), 1] })), { says: says({ [GE_DEF]: doubts, [GE_KEY]: [low] }) });
    if (T.length) sv.cpiT = Object.assign(sourced(T, set({ t: at(T), v: [f32(T.map(r => r[1])), 1] })), { says: says({ [GE_HOT]: [heated, warm] }), limits: tLimit });
    // inside the magnetosphere the solar-wind analyzer has no velocity, or a few records of one: the hot-plasma one's two components (≈GSE X–Y), where the
    // first has one for no more than a tenth of the densities
    if (V.length <= N.length / 10) {
      if ((hpVn = hpV.length)) sv.hpv = set({ t: at(hpV), v: [f32(hpV.flatMap(r => r.slice(1))), 2] });
    }
    // LEP key parameters: the record's DQF ("0=Good, 5=Bad"; 1–4 occur and are not good; fill says nothing)
    const lc = (k, i) => (lep.cols[k] ? lep.cols[k][i] : NaN), dqfBad = (q) => isFinite(q) && q !== 0 && q !== GE_I4;
    let dqf = 0;
    if (lep.n) {
      const n = lep.n, N = new Float32Array(n).fill(NaN), S = new Float32Array(n).fill(NaN);
      for (let i = 0; i < n; i++) {
        if (dqfBad(lc(260, i))) { dqf++; continue; }
        const n0 = lc(0, i), v0 = [lc(1, i), lc(2, i), lc(3, i)];
        if (geOK(n0, GE_I2) && n0 > 0) N[i] = n0 * 0.01;            // 0.01 cm⁻³ counts
        if (v0.every(x => geOK(x, GE_I2)) && v0[0] > 0) S[i] = v0[0];   // V0 is a speed and two angles: the speed only
      }
      if (N.some(isFinite) || S.some(isFinite)) sv.lep = Object.assign(set({ t: [f64(lep.t), 1], n: [N, 1], speed: [S, 1] }), { source: GE_LEP });
      // the count spectra: summed over the four look directions, each record on its own 32-step table (the ion sweep
      // switches between 31 eV–39.5 keV and 5.1–43 keV); a record its DQF marks, or with no ascending table, is blank.
      // The tag is the middle of the 64 s that a record counts (the file: "Time, centered"). Measured: at 31 boundaries on six days of 1995 to 2005 the
      // counts follow LEP's 12-s moments best with means over 64 s about 0 s after the tag (ions −0.2 s, electrons 1.9 s; half of them within 5 s). Later
      // there is only a 64-s field to hold them against: −1 to 19 s on days of 2009, 2017 and 2018. But the tags lie at the middle of 64-s bins counted from
      // 00:00 UT in 1995 as in 2020 (32 files). hso.js's cadence() places each record by its length
      for (const [ds, c0, e0] of [["lepE", 4, 261], ["lepI", 132, 293]]) {
        const tables = [], keys = new Map(), eidx = new Uint8Array(n), flux = new Float32Array(n * 32).fill(NaN);
        let used = 0;
        for (let i = 0; i < n; i++) {
          if (dqfBad(lc(260, i))) continue;
          const tab = Array.from({ length: 32 }, (_, k) => lc(e0 + k, i));
          if (!tab.every((e, k) => isFinite(e) && e > 0 && e !== 65535 && (k === 0 || e > tab[k - 1]))) continue;
          const key = tab.join();
          if (!keys.has(key)) { if (tables.length >= 250) continue; keys.set(key, tables.length); tables.push(tab); }
          eidx[i] = keys.get(key);
          for (let e = 0; e < 32; e++) {
            let s = 0, any = false;
            for (let d = 0; d < 4; d++) { const x = lc(c0 + e * 4 + d, i); if (isFinite(x) && x >= 0 && x < 1e30) { s += x; any = true; } }
            if (any) { flux[i * 32 + e] = s; used++; }
          }
        }
        if (used) sv[ds] = Object.assign(set({ t: [f64(lep.t), 1], spec: [spec8(flux, n, 32, "counts"), 32], etab: [Float32Array.from(tables.flat()), 32], eidx: [eidx, 1] }), { mid: 64 });
      }
    }
    if (epi.n) {                                              // EPIC/ICS ions on Helios's nominal table; e⁻ > 38 keV
      const sp = columnSpec(epi, GE_EPIC_KEV, (j) => j, () => 1, "nflux");
      // the tag is the middle of the 96 s that a record counts (the file: "Time, centered"; "8 counts/96 seconds"). Measured on six days of 1996 to 2020:
      // its low channels follow LEP's counts and the 3-s field best with means about −8 to 8 s after the tag, and clearly worse at 48 s
      if (sp) sv.epi = Object.assign(sp, { mid: 96, energies: "The energies of EPIC's ion channels come from one table for all records. They are not checked for each record." });   // (energies: said under Plot selection and in a saved file)
      const t = [], v = [];
      for (let i = 0; i < epi.n; i++) { const x = epi.cols[12] ? epi.cols[12][i] : NaN; if (seen(x)) { t.push(epi.t[i]); v.push(x); } }
      orZeros(sv, zeros, "geEpiE", "epiE", v, () => set({ t: [f64(t), 1], v: [f32(v), 1] }));
    }
    // the rows' names under Plot selection say which of CPI's analyzers and files a curve is from (`own`: the name is this window's), the source of most
    // of its records first. A saved file says it for the records it holds.
    const from = (p) => { const k = {}; for (const r of p) k[r[r.length - 1]] = (k[r[r.length - 1]] || 0) + 1; return Object.keys(k).sort((x, y) => k[y] - k[x]); };
    const named = (what, names) => ({ title: `${what}${names.join("; ").replace(/; CPI /g, "; ")})`, own: true });
    const nFrom = from(N), vFrom = from(V), tFrom = from(T), speeds = [...vFrom, ...(sv.lep && sv.lep.speed.some(isFinite) ? [GE_LEP] : [])];
    if (sv.dis) relabel.n = named("Ion density  (", nFrom);
    if (sv.cpiV) relabel.vi = named("Ion velocity  V  (≈GSE, ", vFrom);
    if (sv.cpiT) relabel.geT = named("Tᵢ, scalar  (", tFrom);
    if (speeds.length) relabel.geSpeed = named("Flow speed  |V|  (", speeds);
    const empty = !Object.keys(sv).length && !Object.keys(zeros).length;
    const cpiDead = inView(rows(cpi, () => [0])).length && !cpi.short && !hasHot && !hasBeam && !V.length && !hpVn && !N.length;
    const some = nFrom.includes(GE_DEF) || vFrom.includes(GE_DEF);
    const none = inView(ions.covered).length ? "no velocity" : "nothing";
    const noDef = "CDAWeb did not send CPI's definitive file (GE_H0_CPI).", reads = !keyed ? null : [lostDef ? noDef : b > GE_DEFINITIVE_END ? "CPI's definitive file (GE_H0_CPI) ends on 2020-08-29."
      : !h0.short && `CPI's definitive file (GE_H0_CPI) has ${some ? "gaps" : none} in this window.`,   // (where it broke off, the note says that after this)
      `${!some ? "Density" : h0.short ? "Where CPI's definitive file (GE_H0_CPI) did not come, density" : "Where it has no record, density"} and velocity are from the key parameters. In the solar wind they can read low. The temperature can read far too high there.`].filter(Boolean).join(" ");
    if (!empty) letGo(own);
    const banner = empty ? (lostDef || lostKey ? ["No Geotail data came for this window.", lostDef && noDef, blind].filter(Boolean).join(" ") : "No Geotail data for this window on CDAWeb (MGF, CPI, LEP and EPIC).")
      : cpiDead ? `CPI was not operating in this window: every sample is 0, its no-measurement marker. That is a gap, not the end of CPI, which reports plasma through 2022-06-27.${sv.lepE || sv.lepI ? " LEP's count spectra cover this window: add them under Plot selection." : ""}`
      : !Object.keys(sv).length ? "Only EPIC's electron flux came for this window. It is 0 throughout and is not drawn. A saved file has it."
      : !sv.dis && !sv.lep && (sv.lepE || sv.lepI) ? [lostDef || lostKey || cpi.short ? "No plasma moments came for this window." : "No plasma moments in this window.", lostDef && noDef, blind, "LEP's count spectra cover it: add them under Plot selection."].filter(Boolean).join(" ")
      : [many && denial, slow, wild, heated, blind, reads].filter(Boolean).join(" ") || null;
    const notes = ["Geotail, via CDAWeb HAPI.",
      sv.fgm ? "Magnetic field in GSE, 64 s (MGF key parameters). The file holds 0.1-nT counts; they are scaled here, after its integer fill is dropped. The 3-s field ends in 2006." : "",
      // (Helios's words)
      !V.length ? (hasHot ? "Density is CPI's hot-plasma analyzer. The velocity panel is always the solar-wind analyzer, because the hot-plasma one publishes only two components." : hasBeam ? "Density is CPI's solar-wind analyzer." : "")
        : !some ? `Velocity is CPI's solar-wind analyzer. Density is the same analyzer's where it has a velocity, as in the solar wind and the magnetosheath, and the hot-plasma analyzer's elsewhere. In the solar wind the first catches part of the beam in some records, and its density and speed read low there. CPI's definitive file ${lostDef || h0.short ? "did not come" : b > GE_DEFINITIVE_END ? "ends on 2020-08-29" : `has ${none} in this window`}.`
        : nFrom.length + vFrom.length < 3 ? "Density and velocity are CPI's solar-wind analyzer, from its definitive file (GE_H0_CPI)."
        : "Density and velocity are CPI's solar-wind analyzer, from its definitive file (GE_H0_CPI), where that has a velocity. Elsewhere they are the key parameters', with the hot-plasma analyzer's density where there is no velocity.",
      N.length ? nLimit : "",
      lowSlow, denial, slow, wild, heated, warm, blind,
      glitches ? `${glitches} key-parameter record${glitches > 1 ? "s" : ""} of the solar-wind analyzer ${glitches > 1 ? "are" : "is"} left out: the density is more than 100 times the hot-plasma analyzer's.` : "",
      hpVn ? `Inside the magnetosphere, where the solar-wind analyzer has ${V.length ? "few velocities" : "no velocity"}, the hot-plasma analyzer's two components (≈GSE X–Y) have a row of their own.` : "",
      tFrom.length ? `Temperature is a scalar: ${tFrom.length > 1 ? "the definitive file's in the solar wind and 2/3 of the hot-plasma analyzer's average energy elsewhere" : tFrom[0] === GE_DEF ? "the definitive file's" : "2/3 of the hot-plasma analyzer's average energy"}. CPI publishes no T∥ or T⊥.` : "",
      T.length ? tLimit : "",
      sv.lep ? "LEP's key-parameter density (0.01 cm⁻³ counts, scaled here) and flow speed, in solar-wind mode only. Its velocity is a speed and two angles, so only the speed is drawn." : "",
      dqf ? `${dqf} LEP records are left out where the file's quality flag (DQF, 0 = good) is set.` : "",
      sv.lepE || sv.lepI ? "Plot selection adds LEP's electron and ion count spectra, summed over four look directions, each record on its own energy table." : "",
      sv.epi ? "Plot selection adds EPIC/ICS ions (67 keV–1.1 MeV) and the electrons above 38 keV." : "",
      "Geotail's science ends on 2022-06-27."].filter(Boolean).join(" ");
    return { sv, zeros, bu: null, kind: "geotail", label, relabel, empty, banner, again: lostDef || lostKey, notes };
  }

  // ───────────────────────── TRACERS (Helios's fetchTRACERS) ─────────────────────────
  // The cusp pair, ~590 km polar orbit, launched 2025-07-23. The electrons (ACE) are sampled 20 times a second inside a
  // region of interest (a "pass", minutes long, a few a day) and every 6.4 s outside one: four hours around a pass hold
  // ~18 000 records, ~1.8 KB each in CDAWeb's compressed CDF subsets (8 KB in HAPI's binary). A window takes every
  // back-orbit record and the passes nearest the moment, TS_BUDGET records in all (~19 MB: the back orbit and one whole
  // pass, which runs 7–10 minutes); the window names any pass left out.
  const TRACERS_SINCE = Date.UTC(2025, 6, 23), TS_BUDGET = 10500, TS_ION_FLOOR = 40;   // eV (Helios's tracersIonFloor_eV)
  // Energies (eV, ascending) where the archive does not say: HAPI's info for ACI answers 500 (2026-11-27), and the two
  // spacecraft's tables differ by ~2 % (Helios's tracersACEEnergies1/2 and tracersACIEnergies1/2)
  const TS_ACE_E = {
    1: [42.897, 46.797, 54.596, 62.396, 70.195, 77.995, 85.794, 97.494, 109.19, 120.89, 136.49, 152.09, 171.59, 194.99, 218.39, 241.78, 272.98,
        304.18, 343.18, 386.08, 432.87, 483.57, 542.07, 608.36, 686.36, 768.25, 861.84, 967.14, 1084.1, 1216.7, 1364.9, 1532.6, 1719.8, 1926.5,
        2160.5, 2425.6, 2722, 3053.5, 3424, 3845.2, 4313.1, 4835.7, 5428.4, 6087.5, 6832.4, 7663, 8598.9, 9648, 10822],
    2: [43.767, 47.745, 55.703, 63.661, 71.618, 79.576, 87.533, 99.47, 111.41, 123.34, 139.26, 155.17, 175.07, 198.94, 222.81, 246.68, 278.52,
        310.35, 350.13, 393.9, 441.65, 493.37, 553.05, 620.69, 700.27, 783.82, 879.31, 986.74, 1106.1, 1241.4, 1392.6, 1563.7, 1754.6, 1965.5,
        2204.2, 2474.8, 2777.2, 3115.4, 3493.4, 3923.1, 4400.5, 4933.7, 5538.5, 6210.9, 6970.8, 7818.3, 8773.2, 9843.5, 11041] };
  const TS_ACI_E = {
    1: [8.47, 11.66, 13.75, 16.225, 19.14, 23.1, 26.84, 31.405, 37.07, 43.725, 51.535, 60.83, 71.72, 84.645, 99.825, 117.755, 138.875, 163.845,
        193.27, 227.975, 268.895, 317.185, 374.165, 441.375, 517.0, 610.5, 724.405, 854.48, 1007.985, 1188.99, 1402.5, 1654.345, 1951.455,
        2301.915, 2715.295, 3202.87, 3778.06, 4456.54, 5256.9, 6200.92, 7314.505, 8628.07, 10175.0, 11990.0, 14190.0, 16665.0, 19690.0],
    2: [8.301, 11.427, 13.475, 15.9, 18.757, 22.638, 26.303, 30.777, 36.329, 42.85, 50.504, 59.613, 70.286, 82.952, 97.828, 115.4, 136.098,
        160.568, 189.405, 223.416, 263.517, 310.841, 366.682, 432.548, 506.66, 598.29, 709.917, 837.39, 987.825, 1165.21, 1374.45, 1621.258,
        1912.426, 2255.877, 2660.989, 3138.812, 3702.499, 4367.409, 5151.762, 6076.902, 7168.215, 8455.509, 9971.5, 11750.2, 13906.2, 16331.7, 19296.2] };
  let tsCovP = null;
  /** CDAWeb's TRACERS holdings, { id: [start, end] ms }, from its REST catalog (one small request a visit). */
  function tracersCoverage() {
    const url = `${CDAS}?observatoryGroup=TRACERS`;
    return (tsCovP = tsCovP || kept(url, () => wholeOf("TRACERS catalog", () => slot(async () => {
      const r = await get(url, { headers: { Accept: "application/json" } }, 30000);
      if (!r.ok) throw new Error(`TRACERS catalog: HTTP ${r.status}`);
      return bodyOf(r);
    }, true, false, url), reads), (x) => x.length > 20 && x[0] === 123 && reads(x)).then((u8) => {
      const out = {};
      for (const d of jsonOf(u8).DatasetDescription || []) {
        const ti = d.TimeInterval || {}, s = Date.parse(ti.Start), e = Date.parse(ti.End);
        if (typeof d.Id === "string" && isFinite(s) && isFinite(e)) out[d.Id] = [s, e];
      }
      return out;
    }).catch((e) => { tsCovP = null; console.warn(e.message || e); return {}; }));
  }
  /** The electron records to ask for, from their times (s after T0, ascending): all of them where they fit TS_BUDGET;
   *  else every back-orbit record and the 20 Hz passes nearest the moment, the last that fits in part (the part nearest
   *  the moment). { spans: [[ms, ms]], left: [[s, s, records]] } — the spans to fetch and the parts left out. */
  function tracersPlan(t, at) {
    const n = t.length;
    if (n <= TS_BUDGET) return { spans: n ? [[T0 + t[0] * 1000, T0 + t[n - 1] * 1000]] : [], left: [] };
    const fast = (i) => (i > 0 && t[i] - t[i - 1] < 1) || (i + 1 < n && t[i + 1] - t[i] < 1), runs = [];
    for (let i = 0, s = -1; i <= n; i++) {
      if (i < n && fast(i)) { if (s < 0) s = i; } else if (s >= 0) { runs.push([s, i - 1]); s = -1; }
    }
    const keep = new Uint8Array(n).fill(1);
    for (const [i0, i1] of runs) keep.fill(0, i0, i1 + 1);
    let room = TS_BUDGET - keep.reduce((p, q) => p + q, 0);   // the back orbit is always taken
    const dist = ([i0, i1]) => (at < t[i0] ? t[i0] - at : at > t[i1] ? at - t[i1] : 0), left = [];
    let c = 0; while (c < n - 1 && t[c] < at) c++;
    for (const [i0, i1] of runs.slice().sort((p, q) => dist(p) - dist(q))) {
      const len = i1 - i0 + 1;
      if (len <= room) { keep.fill(1, i0, i1 + 1); room -= len; continue; }
      if (room >= 600) {                                       // at least 30 s of it: the part nearest the moment
        const m = Math.max(i0, Math.min(i1, c));
        let k0 = Math.max(i0, m - (room >> 1)); const k1 = Math.min(i1, k0 + room - 1); k0 = Math.max(i0, k1 - room + 1);
        keep.fill(1, k0, k1 + 1); room = 0;
        if (k0 > i0) left.push([t[i0], t[k0 - 1], k0 - i0]);
        if (k1 < i1) left.push([t[k1 + 1], t[i1], i1 - k1]);
        continue;
      }
      left.push([t[i0], t[i1], len]);
    }
    const spans = [];
    for (let i = 0; i < n;) { if (!keep[i]) { i++; continue; } let j = i; while (j + 1 < n && keep[j + 1]) j++; spans.push([T0 + t[i] * 1000, T0 + t[j] * 1000]); i = j + 1; }
    return { spans, left: left.sort((p, q) => p[0] - q[0]) };
  }
  /** A TRACERS [energy × look] product over [a, b] ms, each record reduced by red(get) as it is read (get(e, k): energy
   *  e as served, look k): CDAWeb's CDF subset first (column-major, so the energy runs fastest there), HAPI's binary
   *  (energy-major) where the subset fails. Returns [[t (s after T0), row]]. */
  async function tsFlux(id, v, nE, nA, a, b, red) {
    const out = [];
    try {
      const cdf = await cdas(id, [v], a, b + 1000);
      if (!cdf) return out;
      const ep = await cdf.epochOf(v);
      if (!ep) throw new Error("no epoch");
      const [E, V, rm] = await Promise.all([cdf.variable(ep), cdf.variable(v), cdf.rowMajor()]);
      if (V.elems !== nE * nA || V.n !== E.n) throw new Error(`${V.elems} values a record, not ${nE} × ${nA}`);
      const d = V.data;
      for (let r = 0; r < E.n; r++) {
        const ms = E.data[r], o = r * V.elems;
        if (ms >= a && ms <= b) out.push([sec(ms), red(rm ? (e, k) => d[o + e * nA + k] : (e, k) => d[o + k * nE + e])]);
      }
      return out;
    } catch (e) { console.warn("CDAS", id, e.message || e); }
    const { short } = await hapiBin(id, [v], [["d", nE * nA]], a, b, (ms, dv, o) => out.push([sec(ms), red((e, k) => dv.getFloat64(o + 8 * (e * nA + k), true))]));
    return withShort(out, short);
  }
  /** j∥ (µA/m², upward positive) from TRACERS-2's FVC ΔB, as Helios's tracersFAC: the field-velocity frame has Z along
   *  IGRF's B and Y = Z × v, so a current sheet crossed along X gives μ₀ j∥ = (1/v) dΔB_Y/dt. ΔB_Y is smoothed over 1 s
   *  first; one value per 0.25 s. north(t): whether the craft is in the northern magnetic hemisphere (there "down" is
   *  along B, so the sign turns). */
  function tracersJpar(t, by, v_km_s, north) {
    const n = t.length, sm = new Float64Array(n).fill(NaN), T = [], J = [];
    let lo = 0, hi = 0, s = 0, k = 0;
    for (let i = 0; i < n; i++) {                             // ±0.5 s boxcar, two pointers
      while (hi < n && t[hi] - t[i] <= 0.5) { if (isFinite(by[hi])) { s += by[hi]; k++; } hi++; }
      while (t[i] - t[lo] > 0.5) { if (isFinite(by[lo])) { s -= by[lo]; k--; } lo++; }
      if (k >= 3) sm[i] = s / k;
    }
    const MU0 = 4e-7 * Math.PI;
    let last = -Infinity;
    for (let i = 1; i < n - 1; i++) {
      if (!isFinite(sm[i - 1]) || !isFinite(sm[i + 1]) || t[i] - last < 0.25) continue;
      const dt = t[i + 1] - t[i - 1], up = north(t[i]);
      if (!(dt > 0 && dt < 10) || up === null) continue;
      T.push(t[i]); J.push((up ? -1 : 1) * (sm[i + 1] - sm[i - 1]) / dt * 1e-9 / (MU0 * v_km_s * 1e3) * 1e6);
      last = t[i];
    }
    return { t: T, j: J };
  }
  /** A TRACERS spacecraft, as Helios's fetchTRACERS reads CDAWeb: the electrons (L3's pitch-angle product averaged over
   *  pitch angle where it exists, else L2 averaged over its anodes), the ions (ACI v1 averaged over its anodes, from 40
   *  eV up), and on TRACERS-2 the magnetometer's ΔB in field-aligned axes and j∥. Everything is read as CDF subsets or
   *  HAPI binary: HAPI's text output prints TRACERS's values through broken CDF formats (ACI's as the letter "f"). */
  async function tracersWindow(key) {
    const N = +key.slice(2), sat = `ts${N}`, SAT = `TS${N}`, label = `TRACERS-${N}`, [a, b] = window_;
    if (b < TRACERS_SINCE) {
      const ended = "TRACERS launched on 2025-07-23. Pick a moment after then for its data.";
      track(label, Promise.resolve({ empty: true }));
      return { sv: {}, bu: null, kind: "tracers", label, empty: true, ended, banner: "TRACERS launched on 2025-07-23.", notes: ended };
    }
    const cov = await track(`${label} coverage (CDAWeb catalog)`, tracersCoverage()).catch(() => ({}));
    const inCov = (id) => !cov[id] || (cov[id][0] <= b && cov[id][1] >= a);
    const l2 = `${SAT}_L2_ACE_DEF`, l3 = `${SAT}_L3_ACE_PITCH-ANGLE-DIST`, aci = `${SAT}_L2_ACI_IPD`, magID = "TS2_L2_MAG_BDC-16SPS";
    // the electrons: their times first (a Time-only list, ~30 bytes a record), so the flux asked for fits the budget
    let noTrack = false;                                    // SSCWeb did not answer with the position that the current needs
    let no3 = null;                                         // what did not come of L3: L2 is asked for where its list has nothing
    const nilR = { t: new Float64Array(0), cols: [], n: 0 };
    const product = async (id) => {
      const L3 = id === l3, v = L3 ? `${sat}_l3_ace_pitch_def` : `${sat}_l2_ace_def`;
      const list = await track(`${label} electron record times`, hapi(id, ["Time"], a, b, true).then(r => (no3 ? withShort({ ...r }, no3) : r))).catch(orNone(nilR)), plan = tracersPlan(list.t, sec(AT));
      const info = plan.spans.length ? await hapiInfo(id, v, true).catch(() => null) : null, ip = info && (info.parameters || []).find(p => p.name === v), bins = ip && ip.bins;
      const served = bins && bins[0] && Array.isArray(bins[0].centers) && bins[0].centers.length === 49 ? bins[0].centers : TS_ACE_E[N].slice().reverse();
      const nA = L3 ? 18 : 21, pa = L3 ? (bins && bins[1] && bins[1].centers && bins[1].centers.length === 18 ? bins[1].centers : Array.from({ length: 18 }, (_, k) => 5 + 10 * k)) : null;
      const w = pa ? pa.map(x => Math.sin(x * DEG)) : new Array(nA).fill(1);   // L3: the pitch-angle bins' solid angle
      const eRed = (get) => {                                  // the omni spectrum, ascending (the product is served high → low)
        const out = new Float32Array(49).fill(NaN);
        for (let e = 0; e < 49; e++) {
          let s = 0, ws = 0;
          for (let k = 0; k < nA; k++) { const x = get(e, k); if (x >= 0 && x < 1e20) { s += x * w[k]; ws += w[k]; } }
          if (ws > 0) out[48 - e] = s / ws;
        }
        return out;
      };
      const parts = !plan.spans.length ? [] : await track(`${label} ACE electrons${L3 ? " (L3)" : ""}`, Promise.all(plan.spans.map(([s0, s1]) => tsFlux(id, v, 49, nA, s0 - 1, s1 + 1, eRed).catch((e) => { if (e.cuts && plan.spans.length > 1) return orNone([])(e); throw e; })))).catch(orNone([]));
      const rows = [].concat(...parts), short = [list, parts, ...parts].flatMap(x => x.short || []);
      if (L3 && short.length) no3 = short;
      return { L3, listed: list.t.length, left: plan.left, served, rows, t: rows.map(r => r[0]), short: short.length ? short : null };
    };
    const electrons = async () => {
      const e3 = (cov[l3] ? inCov(l3) : !Object.keys(cov).length) ? await product(l3) : null, id = `${label} electrons`;
      return orElse(e3, e3, `${l2} is drawn in place of ${l3}.`, () => (inCov(l2) && !(e3 && e3.listed && !stood.has(id)) ? product(l2) : null), id);
    };
    const ionE = TS_ACI_E[N], ionKeep = ionE.map((e, j) => j).filter(j => ionE[j] >= TS_ION_FLOOR);
    const iRed = (get) => Float32Array.from(ionKeep, (e) => {   // ACI is served low → high, anode fastest
      let s = 0, m = 0;
      for (let k = 0; k < 16; k++) { const x = get(e, k); if (x >= 0 && x < 1e30) { s += x; m++; } }
      return m ? s / m : NaN;
    });
    const MAGv = ["ts2_l2_mag_16sps_fac_deltab", "ts2_l2_mag_16sps_fvc_deltab"];
    const [E, ions, mag, track_] = await Promise.all([
      electrons(),
      inCov(aci) ? track(`${label} ACI ions`, tsFlux(aci, `${sat}_l2_aci_tscs_def`, 47, 16, a, b, iRed)).catch(() => []) : [],
      N === 2 && inCov(magID) ? track("TRACERS-2 magnetometer (ΔB FAC, FVC)", (async () => {
        try { return await cdasRows(magID, MAGv, a, b); } catch (e) { console.warn("CDAS", magID, e.message || e); }
        return hapiBin(`${magID}@0`, MAGv, [["d", 3], ["d", 3]], a, b);
      })()).catch(() => nilR) : nilR,
      N === 2 ? ssc(["tracers2"], a - 120e3, b + 120e3).then(o => o.tracers2 || null).catch(() => { noTrack = true; return null; }) : null,
    ]);
    const sv = {}, spec = (rows, energies, sp) => {
      rows.sort((p, q) => p[0] - q[0]);
      const n = rows.length, nc = energies.length, flux = new Float32Array(n * nc);
      rows.forEach(([, r], i) => flux.set(r, i * nc));
      if (!flux.some(isFinite)) return null;
      return set({ t: [Float64Array.from(rows, r => r[0]), 1], spec: [spec8(flux, n, nc, sp), nc], etab: [Float32Array.from(energies), nc], eidx: [new Uint8Array(n), 1] });
    };
    if (E && E.rows.length) { const S = spec(E.rows, E.served.slice().reverse(), "des"); if (S) { Object.assign(S, { fillGaps: true, lasts: 0.05, slow: true }); sv.esp = S; } }   // (one sweep of ACE. In the back orbit it sends one every 6.4 s)
    if (ions.length) { const S = spec(ions, ionKeep.map(j => ionE[j]), "dis"); if (S) { Object.assign(S, { fillGaps: true, lasts: 0.3055, slow: true }); sv.isp = S; } }   // (one of ACI, its file's epoch_delta_plus. In the back orbit one every 39.9 s)
    let jNote = "";
    if (cuts.delete("TS2 track") || (mag.n && noTrack)) emit();
    if (mag.n && noTrack) cuts.set("TS2 track", { id: "TS2_TRACK", from: a, to: b, a, b, view: false, say: "SSCWeb did not send TRACERS-2's position. The current j∥ is not drawn without it." });
    if (mag.n) {
      sv.tsb = set({ t: [f64(mag.t), 1], fac: [stack(mag.cols, 0, 3), 3] });
      // the hemisphere: the sign of SSCWeb's position along the dipole axis (SM z); the speed: the median along the track
      if (track_ && track_.t.length > 1) {
        const tt = track_.t, zs = tt.map((ts, i) => { const F = framesAt(T0 + ts * 1000); return app(F.sm, app(T_(F.gse), track_.p[i]))[2]; });
        const sp = [];
        for (let i = 1; i < tt.length; i++) { const dt = tt[i] - tt[i - 1]; if (dt > 0) sp.push(Math.hypot(...[0, 1, 2].map(c => track_.p[i][c] - track_.p[i - 1][c])) * RE_KM / dt); }
        sp.sort((p, q) => p - q);
        const med = sp[sp.length >> 1], v = med > 5 && med < 9 ? med : 7.6;
        let at = 0;                                            // the nearest track sample, walking forward (j∥ asks in time order)
        const north = (ts) => {
          if (ts < tt[0] - 90 || ts > tt[tt.length - 1] + 90) return null;
          if (at > 0 && tt[at] > ts) at = 0;
          while (at < tt.length - 1 && Math.abs(tt[at + 1] - ts) <= Math.abs(tt[at] - ts)) at++;
          return zs[at] > 0;
        };
        const J = tracersJpar(mag.t, mag.cols[4], v, north);
        if (J.t.length) { sv.jpar = set({ t: [f64(J.t), 1], v: [f32(J.j), 1] }); jNote = `The speed is ${v.toFixed(2)} km/s, the median along SSCWeb's track.`; }
      }
    }
    const empty = !Object.keys(sv).length, fmt = (s) => iso(T0 + s * 1000).slice(11, 16);
    const range = (id) => (cov[id] ? `${iso(cov[id][0]).slice(0, 10)} to ${iso(cov[id][1]).slice(0, 10)}` : null);
    let banner = null;
    if (empty) {
      const archived = cov[l2] && cov[l2][0] <= b && cov[l2][1] >= a;
      const runs = [range(l2) && `its electrons run ${range(l2)}`, range(aci) && `its ions ${range(aci)}`, N === 2 && range(magID) && `its magnetometer ${range(magID)}`].filter(Boolean).join(", ");
      banner = archived ? `${label} recorded nothing in these four hours. Away from its regions of interest it often stops sampling.`
        : `No ${label} data for this moment on CDAWeb.${runs && ` ${runs[0].toUpperCase()}${runs.slice(1)}.`}`;
    } else if (E && E.left.length) {
      const passes = E.left.map(([s0, s1]) => (fmt(s0) === fmt(s1) ? fmt(s0) : `${fmt(s0)}–${fmt(s1)}`)).join(", ");
      banner = `Electrons: not loaded for ${passes} UT, to keep the download small. These are 20-per-second passes. To see one, open Helios Live at a time inside it.`;
    }
    const notes = [`${label} in its ~590 km polar orbit, via CDAWeb: CDF subsets, or HAPI's binary format where a subset fails. HAPI's text output prints TRACERS's values through broken CDF formats.`,
      sv.esp ? (E.L3 ? "Electrons (ACE): the L3 pitch-angle product, averaged over pitch angle with each bin's solid angle as weight." : `Electrons (ACE): L2, averaged over its 21 look directions. The L3 pitch-angle product ${no3 ? "did not come" : "does not cover this window"}.`) : "",
      sv.isp ? "Ions (ACI): CDAWeb's v1, averaged over its 16 look directions, from 40 eV up. The channels below carry a hot, spin-modulated floor." : "",
      `CDAWeb's ions end on ${(cov[aci] ? iso(cov[aci][1]) : N === 1 ? "2025-12-31" : "2026-02-27").slice(0, 10)}. Helios reads later ions, and the ions' pitch angles, from the University of Iowa's TRACERS portal. That portal does not accept requests from a web page.`,
      sv.tsb ? "ΔB FAC: TRACERS-2's UCLA fluxgate (preliminary), the IGRF field removed, in field-aligned axes, 16 samples a second." : "",
      sv.jpar ? `j∥ = (1/μ₀v) dΔB_Y/dt, from the fluxgate's field-velocity-frame ΔB (Z along B, Y = Z × v), upward positive. The hemisphere is from the dipole latitude at SSCWeb's position. ${jNote}` : "",
      N === 1 ? "CDAWeb publishes the fluxgate magnetometer (the DC field) for TRACERS-2 only." : "",
      "The pitch-angle panels, the precipitating energy flux and the EFI products are in the Helios app. TRACERS publishes no DC electric field and no plasma moments."].filter(Boolean).join(" ");
    return { sv, bu: null, kind: "tracers", label, empty, banner, notes };
  }

  // ───────────────────────── Parker Solar Probe (Helios's fetchPSP) ─────────────────────────
  const PSP_LAUNCH = Date.UTC(2018, 7, 12, 7, 31);
  const MMS_SINCE = Date.UTC(2015, 2, 13);                   // MMS launched 2015-03-13 02:44 UTC; before it the view opens without MMS
  /** Parker Solar Probe, as Helios's fetchPSP: FIELDS's 1-minute field in RTN (read in HAPI's binary format: its CSV
   *  carries three digits), SWEAP/SPAN-I's partial proton moments (density, the Sun-frame RTN velocity, the scalar
   *  temperature, the distance from the Sun) and the FIELDS quasi-thermal-noise electron density and core temperature.
   *  Coverage is read from HAPI's info, so the window states where each file ends. */
  async function pspWindow() {
    const [a, b] = window_, nil = { t: new Float64Array(0), cols: [], n: 0 }, label = "Parker Solar Probe";
    if (b < PSP_LAUNCH) {
      const ended = "Parker Solar Probe launched on 2018-08-12. Pick a moment after then for its data.";
      track(label, Promise.resolve({ empty: true }));
      return { sv: {}, bu: null, kind: "psp", label, empty: true, ended, banner: "Parker Solar Probe launched on 2018-08-12.", notes: ended };
    }
    const ids = { mag: "PSP_FLD_L2_MAG_RTN_1MIN", spi: "PSP_SWP_SPI_SF00_L3_MOM", qtn: "PSP_FLD_L3_SQTN_RFS_V1V2" };
    const [m, spi, qtn, ...infos] = await Promise.all([
      track("Parker Solar Probe FIELDS field (RTN, 1 min)", hapiBin(ids.mag, ["psp_fld_l2_mag_RTN_1min"], [["d", 3]], a, b)).catch(() => nil),
      // dataset order: DENS, VEL_RTN_SUN[3], TEMP, SUN_DIST
      track("Parker Solar Probe SPAN-I moments", hapi(ids.spi, ["DENS", "VEL_RTN_SUN", "TEMP", "SUN_DIST"], a, b, true)).catch(() => nil),
      track("Parker Solar Probe QTN electron density", hapi(ids.qtn, ["electron_density", "electron_core_temperature"], a, b, true)).catch(() => nil),
      hapiInfo(ids.mag, "psp_fld_l2_mag_RTN_1min", true).catch(() => null), hapiInfo(ids.spi, "DENS", true).catch(() => null), hapiInfo(ids.qtn, "electron_density", true).catch(() => null),
    ]);
    const [magStop, spiStop, qtnStop] = infos.map(stopDay), sv = {}, pos = (x) => isFinite(x) && x > 0;
    if (m.n) {
      const b4 = new Float32Array(m.n * 4);
      for (let i = 0; i < m.n; i++) { const v = [0, 1, 2].map(c => m.cols[c][i]), ok = v.every(isFinite); for (let c = 0; c < 3; c++) b4[i * 4 + c] = ok ? v[c] : NaN; b4[i * 4 + 3] = ok ? Math.hypot(...v) : NaN; }
      if (b4.some(isFinite)) sv.fgm = set({ t: [f64(m.t), 1], b: [b4, 4] });
    }
    if (spi.n) {
      const n = spi.n, c = (k, i) => spi.cols[k][i], N = new Float32Array(n), V = new Float32Array(n * 3), S = new Float32Array(n), T = new Float32Array(n), R = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const v = [c(1, i), c(2, i), c(3, i)], ok = v.every(isFinite);
        N[i] = pos(c(0, i)) ? c(0, i) : NaN;
        for (let k = 0; k < 3; k++) V[i * 3 + k] = ok ? v[k] : NaN;
        S[i] = ok ? Math.hypot(...v) : NaN;
        T[i] = pos(c(4, i)) ? c(4, i) : NaN;                                    // eV
        R[i] = pos(c(5, i)) ? c(5, i) / 695700 : NaN;                           // km → R☉ (IAU nominal 695 700 km)
      }
      if ([N, S, T, R].some(x => x.some(isFinite))) sv.dis = set({ t: [f64(spi.t), 1], n: [N, 1], v: [V, 3], speed: [S, 1], tp: [T, 1], r: [R, 1] });
    }
    if (qtn.n) {
      const n = qtn.n, N = new Float32Array(n), T = new Float32Array(n);
      for (let i = 0; i < n; i++) { N[i] = pos(qtn.cols[0][i]) ? qtn.cols[0][i] : NaN; T[i] = pos(qtn.cols[1][i]) ? qtn.cols[1][i] : NaN; }
      if (N.some(isFinite) || T.some(isFinite)) sv.qtn = set({ t: [f64(qtn.t), 1], n: [N, 1], te: [T, 1] });
    }
    const empty = !Object.keys(sv).length, ago = (d) => d && Date.parse(d + "T23:59:59Z") < a;
    const ends = [magStop && `${magStop} (FIELDS field)`, spiStop && `${spiStop} (SPAN-I moments)`, qtnStop && `${qtnStop} (QTN density)`].filter(Boolean).join(", ");
    const banner = empty ? `No Parker Solar Probe data for this moment${ends ? `. CDAWeb's files run to ${ends} so far` : " on CDAWeb"}.`
      : !sv.fgm && ago(magStop) ? `No field for this moment yet: CDAWeb's FIELDS file runs to ${magStop} so far.` : null;
    const notes = ["Parker Solar Probe in its orbit about the Sun (the Sun rung shows where), at the spacecraft's own time, via CDAWeb HAPI.",
      sv.fgm ? "Magnetic field in RTN coordinates, 1 minute (FIELDS MAG L2), read in HAPI's binary format. RTN: R from the Sun, T along the Sun's rotation, N completing the set." : "",
      sv.dis ? "Nᵢ, Vᵢ (RTN, in the Sun's frame) and the proton temperature are SPAN-I partial moments. The heat shield cuts SPAN-I's field of view, so Nᵢ can sit well below the QTN density." : "",
      sv.qtn ? "Nₑ and the electron core temperature come from the FIELDS quasi-thermal noise (SQTN, V1–V2)." : "",
      ends ? `CDAWeb's files run to ${ends}.` : "",
      "The SPAN-e electron spectra are in the Helios app."].filter(Boolean).join(" ");
    return { sv, bu: null, kind: "psp", label, empty, banner, notes };
  }

  // ───────────────────────── Solar Orbiter (not yet in Helios) ─────────────────────────
  // ESA/NASA, launched 2020-02-10 04:03 UTC. CDAWeb: MAG's 1-minute L2 field in RTN (B_RTN, as pyspedas's solo.mag reads
  // it), SWA-PAS's L2 ground moments (N, V_RTN, T) and COHOWeb's hourly position (HELIO1HR, as for STEREO-A and Parker
  // Solar Probe). CDPP/AMDA: RPW's electron density from the spacecraft potential (solo-rpw-density10s, 2020-06-15 to
  // 2025-04-24). AMDA's solo-mag-8s answered only fill values on every date tried (2023 to 2026, checked 2026-12-15), and
  // its solo-mag-hr is 0.1-s data in the spacecraft frame, so the field is CDAWeb's alone. CDAWeb's three datasets and
  // their parameters checked 2026-12-16 (HAPI info): B_RTN [nT, fill NaN]; N [cm⁻³], V_RTN [km/s], T [eV] (fill −1e31,
  // listed in that order among the others); RAD_AU, SE_LAT, SE_LON.
  const SOLO_LAUNCH = Date.UTC(2020, 1, 10, 4, 3);
  const SOLO_RPW = [Date.UTC(2020, 5, 15), Date.UTC(2025, 3, 24, 0, 3)];   // AMDA's solo-rpw-density10s, checked 2026-12-15
  /** Where each named parameter's first column falls in a HAPI CSV row (time left out), from the dataset's info for the
   *  parameters asked. The columns come in the dataset's own order; CDAWeb refuses a request that lists them in another
   *  (HAPI error 1411, checked 2026-12-16), so ask in that order too. `fallback` when there is no info. */
  function hapiOffsets(info, names, fallback) {
    if (!info || !Array.isArray(info.parameters)) return fallback;
    const at = {}; let k = 0;
    for (const p of info.parameters.slice(1)) {                       // the first is always the time
      if (!p || typeof p.name !== "string") return fallback;
      at[p.name] = k;
      k += Array.isArray(p.size) ? p.size.reduce((x, y) => x * y, 1) : 1;
    }
    return names.every(n => n in at) ? names.map(n => at[n]) : fallback;
  }
  async function soloWindow() {
    const [a, b] = window_, nil = { t: new Float64Array(0), cols: [], n: 0 }, label = "Solar Orbiter";
    if (b < SOLO_LAUNCH) {
      const ended = "Solar Orbiter launched on 2020-02-10. Pick a moment after then for its data.";
      track(label, Promise.resolve({ empty: true }));
      return { sv: {}, bu: null, kind: "solo", label, empty: true, ended, banner: "Solar Orbiter launched on 2020-02-10.", notes: ended };
    }
    const ids = { mag: "SOLO_L2_MAG-RTN-NORMAL-1-MINUTE", pas: "SOLO_L2_SWA-PAS-GRND-MOM", pos: "SOLO_HELIO1HR_POSITION" };
    const [m, pas, rpw, pos, ...infos] = await Promise.all([
      track("Solar Orbiter MAG field (RTN, 1 min)", hapi(ids.mag, ["B_RTN"], a, b, true)).catch(() => nil),
      track("Solar Orbiter SWA-PAS proton moments", hapi(ids.pas, ["N", "V_RTN", "T"], a, b, true)).catch(() => nil),
      // only where AMDA has it: past its end the request could only come back empty, and AMDA answers slowly
      b >= SOLO_RPW[0] && a <= SOLO_RPW[1] ? track("Solar Orbiter RPW electron density (AMDA)", amda("solo-rpw-density10s", "solo_rpw10s_ne", a, b)).catch(() => nil) : nil,
      track("Solar Orbiter distance from the Sun (CDAWeb HELIO1HR)", hapi(ids.pos, ["RAD_AU"], a - 3600e3, b + 3600e3, true)).catch(() => nil),
      hapiInfo(ids.mag, "B_RTN", true).catch(() => null), hapiInfo(ids.pas, "N,V_RTN,T", true).catch(() => null),
    ]);
    const [magStop, pasStop] = infos.map(stopDay), sv = {}, pos_ = (x) => isFinite(x) && x > 0;
    const [iN, iV, iT] = hapiOffsets(infos[1], ["N", "V_RTN", "T"], [0, 1, 4]);
    if (m.n) {
      const b4 = new Float32Array(m.n * 4);
      for (let i = 0; i < m.n; i++) { const v = [0, 1, 2].map(c => m.cols[c][i]), ok = v.every(x => isFinite(x) && Math.abs(x) < 1e5); for (let c = 0; c < 3; c++) b4[i * 4 + c] = ok ? v[c] : NaN; b4[i * 4 + 3] = ok ? Math.hypot(...v) : NaN; }
      if (b4.some(isFinite)) sv.fgm = set({ t: [f64(m.t), 1], b: [b4, 4] });
    }
    if (pas.n) {
      const n = pas.n, c = (k, i) => pas.cols[k][i], N = new Float32Array(n), V = new Float32Array(n * 3), S = new Float32Array(n), T = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const v = [c(iV, i), c(iV + 1, i), c(iV + 2, i)], ok = v.every(x => isFinite(x) && Math.abs(x) < 1e4);
        N[i] = pos_(c(iN, i)) && c(iN, i) < 1e5 ? c(iN, i) : NaN;
        for (let k = 0; k < 3; k++) V[i * 3 + k] = ok ? v[k] : NaN;
        S[i] = ok ? Math.hypot(...v) : NaN;
        T[i] = pos_(c(iT, i)) && c(iT, i) < 1e6 ? c(iT, i) : NaN;               // eV
      }
      if ([N, S, T].some(x => x.some(isFinite))) sv.dis = set({ t: [f64(pas.t), 1], n: [N, 1], v: [V, 3], speed: [S, 1], tp: [T, 1] });
    }
    if (rpw.n) {
      const N = Float32Array.from(rpw.cols[0], x => (pos_(x) && x < 1e5 ? x : NaN));
      if (N.some(isFinite)) sv.rpw = set({ t: [f64(rpw.t), 1], n: [N, 1] });
    }
    if (pos.n) {
      const R = Float32Array.from(pos.cols[0], x => (pos_(x) && x < 2 ? x : NaN));
      if (R.some(isFinite)) sv.orb = set({ t: [f64(pos.t), 1], r: [R, 1] });
    }
    const data = ["fgm", "dis", "rpw"].some(k => sv[k]), empty = !data, ago = (d) => d && Date.parse(d + "T23:59:59Z") < a;
    // the files' first days, from `info` (2020-04-15 and 2020-07-07 when read on 2026-12-16): between launch and then
    // there is nothing to wait for, so the banner says when the data begin, not where they end
    const startDay = (j, d) => (j && typeof j.startDate === "string" && /^\d{4}-\d\d-\d\d/.test(j.startDate) ? j.startDate.slice(0, 10) : d);
    const magStart = startDay(infos[0], "2020-04-15"), pasStart = startDay(infos[1], "2020-07-07"), before = (d) => b < Date.parse(d + "T00:00:00Z");
    const ends = [magStop && `${magStop} (MAG)`, pasStop && `${pasStop} (SWA-PAS)`].filter(Boolean).join(", ");
    const banner = empty && before(magStart) ? `No Solar Orbiter data for this moment: its field data begin on ${magStart} and its plasma moments on ${pasStart}.`
      : empty ? `No Solar Orbiter data for this moment${ends ? `. CDAWeb's L2 files run to ${ends} so far` : ""}.`
      : !sv.fgm && ago(magStop) ? `No field for this moment yet: CDAWeb's MAG files run to ${magStop} so far.`
      : !sv.dis && ago(pasStop) ? `No plasma moments for this moment yet: CDAWeb's SWA-PAS files run to ${pasStop} so far.`
      : !sv.dis && before(pasStart) ? `No plasma moments for this moment: SWA-PAS's moments begin on ${pasStart}.` : null;
    const notes = ["Solar Orbiter in its orbit about the Sun (the Sun view shows where), at the spacecraft's own time.",
      sv.fgm ? "Magnetic field in RTN coordinates, 1 minute (MAG L2, via CDAWeb). RTN: R from the Sun, T along the Sun's rotation, N completing the set." : "",
      sv.dis ? "Nᵢ, Vᵢ (RTN) and the proton temperature are SWA-PAS ground moments (L2, via CDAWeb)." : "",
      sv.rpw ? "Nₑ is RPW's electron density from the spacecraft potential, 10 s, via CDPP/AMDA." : "",
      sv.orb ? "r is the distance from the Sun, hourly (COHOWeb's HELIO1HR, via CDAWeb)." : "",
      ends ? `CDAWeb's L2 files run to ${ends}.` : ""].filter(Boolean).join(" ");
    return { sv, bu: null, kind: "solo", label, empty, banner, notes };
  }

  // ───────────────────────── MESSENGER at Mercury (Helios's fetchMESSENGER), from the PDS through CDPP/AMDA ─────────────────────────
  // Spans read from AMDA's HAPI info on 2026-11-27: the 1-s MAG average (MAG RDR, MSO, center-stamped) from 2011-03-23
  // 15:36 to 2015-04-30 15:08, FIPS's proton moments and H⁺ spectra from 2011-03-23/26 to the last day, the PDS trajectory
  // (MSO, R_M = 2440 km, 60 s) to 2015-04-29 23:59. MESSENGER struck Mercury on 2015-04-30 at 19:26 UTC.
  const MES_DATA_FROM = Date.UTC(2011, 2, 23, 15, 36, 41), MES_IMPACT = Date.UTC(2015, 3, 30, 19, 26), MES_RM_KM = 2440;
  const FIPS_NTP_HALF_S = 30;                                // NTP stamps mark the START of a 60-s accumulation (Helios); MK → eV is MK_EV
  // FIPS's E/q steps as served (eV/e, 13.6 keV → 47 eV, geometric centers); the last four of the 64 are a repeated 46 eV and dropped
  const FIPS_EQ = [13562.7, 12346.2, 11214.0, 10185.7, 9251.5, 8402.8, 7631.9, 6932.0, 6296.2, 5718.6, 5194.2, 4718.0, 4285.3, 3892.2, 3535.2,
    3210.8, 2916.4, 2648.9, 2406.0, 2185.5, 1985.2, 1803.2, 1637.6, 1487.0, 1350.4, 1226.6, 1114.2, 1012.1, 919.2, 835.0, 758.6, 688.9, 625.8,
    568.6, 516.4, 469.0, 426.0, 386.8, 351.4, 319.4, 290.2, 263.4, 239.2, 217.2, 197.3, 179.3, 163.1, 148.1, 134.3, 122.1, 110.9, 100.4, 91.2,
    82.9, 75.2, 68.2, 61.9, 56.2, 50.9, 47.2];
  /** MESSENGER in orbit, as Helios's fetchMESSENGER: MAG's 1-s field in MSO, FIPS's H⁺ spectrum, its proton density,
   *  temperature and pressure (the team's NTP moments, quality 0 only, drawn at the middle of each 60-s accumulation) and
   *  the altitude from the PDS trajectory. The flybys' 20-Hz field is in the Helios app. */
  async function messengerWindow() {
    const [a, b] = window_, nil = { t: new Float64Array(0), cols: [], n: 0 }, label = "MESSENGER";
    if (a >= MES_IMPACT || b < MES_DATA_FROM) {
      const ended = a >= MES_IMPACT ? "MESSENGER struck Mercury on 2015-04-30 at 19:26 UTC, ending its mission. Pick a moment between 2011-03-23 and 2015-04-30 for its MAG and FIPS data."
        : "MESSENGER's data from Mercury orbit begin on 2011-03-23. Its three flybys (2008-01-14, 2008-10-06, 2009-09-29) carry MAG data at 20 Hz, which the Helios app reads.";
      track(label, Promise.resolve({ empty: true }));
      return { sv: {}, bu: null, kind: "messenger", label, empty: true, ended, banner: ended.split(". ")[0] + ".", notes: ended };
    }
    const [mag, pos, ntp, spec] = await Promise.all([
      track("MESSENGER MAG (MSO, 1 s)", amda("mes-mag-orb01", "mes_b_orbmso1s", a, b)).catch(orNone(nil)),
      track("MESSENGER position (MSO)", amda("mes-orb-orb", "mes_xyz_orbmso", a, b)).catch(() => nil),
      track("MESSENGER FIPS proton moments", amda("mess-fips-ntp", "", a, b)).catch(() => nil),
      track("MESSENGER FIPS H⁺ spectra", amda("mess-fips-espec", "mes_fips_spec_h", a, b)).catch(() => nil),
    ]);
    const sv = {}, zeros = {};
    if (mag.n) {
      const b4 = new Float32Array(mag.n * 4);
      for (let i = 0; i < mag.n; i++) {
        const v = [0, 1, 2].map(c => mag.cols[c][i]), ok = v.every(isFinite);
        for (let c = 0; c < 3; c++) b4[i * 4 + c] = ok ? v[c] : NaN;
        b4[i * 4 + 3] = ok ? Math.hypot(...v) : NaN;
      }
      if (b4.some(isFinite)) sv.fgm = set({ t: [f64(mag.t), 1], b: [b4, 4] });
    }
    // FIPS NTP: n, n_err, T (MK), T_err, P (nPa), P_err, quality; "0 = Good; non-0 = Bad" (the DDR label)
    const T = [], N = [], TP = [], PP = [];
    let bad = 0;
    for (let i = 0; i < ntp.n; i++) {
      const c = (k) => (ntp.cols[k] ? ntp.cols[k][i] : NaN);
      if (c(6) !== 0) { bad++; continue; }
      T.push(ntp.t[i] + FIPS_NTP_HALF_S); N.push(c(0) > 0 ? c(0) : NaN); TP.push(c(2) > 0 ? c(2) * MK_EV : NaN); PP.push(c(4) > 0 ? c(4) : NaN);
    }
    if (T.length && [N, TP, PP].some(x => x.some(isFinite))) sv.fipsm = set({ t: [f64(T), 1], n: [f32(N), 1], tp: [f32(TP), 1], p: [f32(PP), 1] });
    // the H⁺ spectrum per keV as served, on an ascending eV axis; FIPS counts sparsely, so a zero is no counts, drawn blank
    if (spec.n) {
      const nc = FIPS_EQ.length, flux = new Float32Array(spec.n * nc);
      for (let i = 0; i < spec.n; i++) for (let j = 0; j < nc; j++) { const col = spec.cols[nc - 1 - j], v = col ? col[i] : NaN; flux[i * nc + j] = isFinite(v) ? v : NaN; }
      orZeros(sv, zeros, "hgFips", "fips", flux, () => set({ t: [f64(spec.t), 1], spec: [spec8(flux, spec.n, nc, "nflux", true), nc], etab: [Float32Array.from(FIPS_EQ.slice().reverse()), nc], eidx: [new Uint8Array(spec.n), 1] }));
    }
    {
      const t = [], km = [];
      for (let i = 0; i < pos.n; i++) { const p = [0, 1, 2].map(c => pos.cols[c][i]); if (p.every(isFinite)) { t.push(pos.t[i]); km.push((Math.hypot(...p) - 1) * MES_RM_KM); } }
      if (t.length) sv.alt = set({ t: [f64(t), 1], km: [f32(km), 1] });
    }
    const empty = !Object.keys(sv).length && !Object.keys(zeros).length;
    const banner = empty ? "No MESSENGER data for this window on AMDA (MAG, FIPS and the trajectory)." : !mag.n && !mag.short ? "No MAG data in this window: the PDS record has gaps where MAG was off." : null;
    const notes = ["MESSENGER in orbit about Mercury, at the spacecraft's own time, from the NASA PDS (MAG doi:10.17189/1522383; FIPS derived products doi:10.17189/1523000) through CDPP/AMDA.",
      sv.fgm ? "Magnetic field in MSO coordinates, the MAG team's 1-s average (MAG RDR). MSO: +X toward the Sun, +Z north of Mercury's orbit. MSM is MSO moved 479 km north." : "",
      sv.fips ? "FIPS H⁺ spectrum: differential flux per keV, 46 eV to 13.6 keV per charge, one scan every 10 s or so in the magnetosphere and every 60 s outside. Blank is no counts." : "",
      sv.fipsm ? `FIPS proton density, temperature and pressure: the team's NTP moments, quality 0 only${bad ? ` (${bad} of ${ntp.n} dropped in this window)` : ""}. Each is drawn at the middle of its 60-s accumulation. They hold only where the plasma is slow and nearly isotropic: inside the magnetosphere and near the subsolar magnetosheath. FIPS sees about 1.15π sr.` : "",
      sv.alt ? "Altitude: the distance from Mercury's center less 2,440 km, from the PDS trajectory." : "",
      "The flybys' 20-Hz field and FIPS's heavy ions are in the Helios app."].filter(Boolean).join(" ");
    return { sv, zeros, bu: null, kind: "messenger", label, empty, banner, notes };
  }
  // ── Parker Solar Probe on the Sun rung. Helios asks JPL Horizons for one state vector and draws the osculating orbit
  //    through it (ParkerClient); Horizons sends no CORS header, so a page reads CDAWeb's hourly heliocentric position
  //    (COHOWeb's HELIO1HR, as for STEREO-A) and works the velocity out from it. ──
  const MU_SUN = 1.32712440018e11, AU_KM_ = 149597870.7;       // km³/s², km
  /** Solar Ecliptic of date (AU, degrees) → the J2000 ecliptic, Cartesian AU: the general precession in longitude
   *  (5029.0966″ a century) taken off, as for STEREO-A. */
  function seToEcl(r, latDeg, lonDeg, ms) {
    const Tc = (ms - Date.UTC(2000, 0, 1, 12)) / 864e5 / 36525, lat = latDeg * DEG, lon = (lonDeg - 5029.0966 * Tc / 3600) * DEG;
    return [r * Math.cos(lat) * Math.cos(lon), r * Math.cos(lat) * Math.sin(lon), r * Math.sin(lat)];
  }
  const eclToEq = (v) => { const e = 23.43928 * DEG; return [v[0], Math.cos(e) * v[1] - Math.sin(e) * v[2], Math.sin(e) * v[1] + Math.cos(e) * v[2]]; };
  /** The Keplerian ellipse through one state (Helios's OsculatingOrbit.ellipse): `samples` points uniform in true
   *  anomaly, in the input's frame and units; none when the orbit is not bound. */
  function osculating(r, v, mu, samples = 360) {
    const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], cr = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const rm = Math.hypot(...r), h = cr(r, v), h2 = dot(h, h);
    if (!(rm > 0) || !(h2 > 0)) return [];
    const vh = cr(v, h), ev = vh.map((x, i) => x / mu - r[i] / rm), e = Math.hypot(...ev);
    if (!(e < 1)) return [];
    const p = h2 / mu, hn = h.map(x => x / Math.sqrt(h2)), P = e > 1e-8 ? ev.map(x => x / e) : r.map(x => x / rm), Q = cr(hn, P);
    return Array.from({ length: samples + 1 }, (_, i) => {
      const nu = 2 * Math.PI * i / samples, rad = p / (1 + e * Math.cos(nu));
      return [0, 1, 2].map(k => rad * (P[k] * Math.cos(nu) + Q[k] * Math.sin(nu)));
    });
  }
  /** A craft's position at the moment (J2000 ecliptic, AU) from HELIO1HR's hourly rows (Parker Solar Probe's, Solar Orbiter's), interpolated between the two about
   *  it (at perihelion it turns 6° an hour), and its osculating orbit. The velocity is the five-point derivative of the
   *  positions, its step chosen so the craft turns ~0.25 rad over it: shorter loses to the file's 4-decimal distances,
   *  longer to the curvature (a step of 6 h at perihelion would put the aphelion ~0.1 AU short). */
  function pspOrbit(r) {
    if (!r || !r.n) return null;
    const T = [], X = [];
    for (let i = 0; i < r.n; i++) {
      const v = [0, 1, 2].map(c => r.cols[c][i]);
      if (v.every(isFinite) && v[0] > 0) { T.push(r.t[i]); X.push(seToEcl(v[0], v[1], v[2], T0 + r.t[i] * 1000)); }
    }
    if (!T.length) return null;
    let k = 0; while (k < T.length - 1 && T[k + 1] <= HALF) k++;              // the last row at or before the moment
    const c0 = k + 1 < T.length && Math.abs(T[k + 1] - HALF) < Math.abs(T[k] - HALF) ? k + 1 : k;   // the nearest
    if (Math.abs(T[c0] - HALF) > 5400) return null;
    let pos = X[c0];
    if (k + 1 < T.length && T[k] <= HALF && T[k + 1] > HALF && T[k + 1] - T[k] <= 7200) {
      const f = (HALF - T[k]) / (T[k + 1] - T[k]);
      pos = [0, 1, 2].map(c => X[k][c] + (X[k + 1][c] - X[k][c]) * f);
    }
    // the stencil about the row nearest the moment, on whole hours
    const ang = (i, j) => Math.acos(Math.max(-1, Math.min(1, X[i].reduce((s, x, q) => s + x * X[j][q], 0) / (Math.hypot(...X[i]) * Math.hypot(...X[j])))));
    const nb = c0 + 1 < T.length ? c0 + 1 : c0 - 1, w = nb >= 0 ? ang(c0, nb) / (Math.abs(T[nb] - T[c0]) / 3600) : 0;   // rad an hour
    const h = Math.max(1, Math.min(12, Math.round(0.25 / Math.max(w, 1e-6))));
    let loop = [];
    const at = (dh) => { const t = T[c0] + dh * 3600; let j = c0 + dh; return j >= 0 && j < T.length && Math.abs(T[j] - t) < 60 ? j : T.findIndex(x => Math.abs(x - t) < 60); };
    const js = [-2 * h, -h, h, 2 * h].map(at);
    if (js.every(j => j >= 0)) {
      const km = (j) => X[j].map(x => x * AU_KM_), [m2, m1, p1, p2] = js.map(km);
      const v = [0, 1, 2].map(q => (m2[q] - 8 * m1[q] + 8 * p1[q] - p2[q]) / (12 * h * 3600));
      loop = osculating(km(c0), v, MU_SUN).map(p => p.map(x => x / AU_KM_));
    }
    return { pos, loop };
  }

  // ───────────────────────── GOES (Helios's GOES adapter: LASP's Space Weather Portal LaTiS) ─────────────────────────
  const LATIS = "https://lasp.colorado.edu/space-weather-portal/latis/dap";
  /** One LaTiS dataset over [a, b] as rows of numbers (time first, s after T0); fill (≤ −99999) as NaN. */
  function latis(ds, a, b) {
    const t1 = iso(b).slice(0, 19), from = (t) => `${LATIS}/${ds}.csv?time%3E=${iso(t).slice(0, 19)}&time%3C=${t1}&format_time(yyyy-MM-dd%27T%27HH:mm:ss%27Z%27)`;
    return records({ id: ds, host: "LASP", url: from(a), key: ds, a, b, format: CSV, follow: from, first: true,
                     keep: (u8) => u8.length > 40 && u8[0] !== 123 && u8[0] !== 60 }).then(({ u8, short }) => {   // rows, not a JSON or HTML error
      if (!u8) return [];
      const text = textOf(u8);
      return withShort(text.split("\n").slice(1).filter(Boolean).map(ln => {
        const f = ln.split(",");
        return [sec(Date.parse(f[0])), ...f.slice(1).map(x => { const v = num(x); return isFinite(v) && v > -99999 && Math.abs(v) < 1e30 ? v : NaN; })];
      }).filter(r => isFinite(r[0])), short);
    });
  }
  // SWPC's own GOES JSON (services.swpc.noaa.gov, the last 7 days, 5-min differential and 1-min X-ray records): the
  // smallest product that reaches back to `a`. Each record names the satellite that served it.
  async function swpcGoes(feed, product, a, b, win) {
    const back = Date.now() - a, len = back <= 6 * 3600e3 ? "6-hour" : back <= 864e5 ? "1-day" : back <= 3 * 864e5 ? "3-day" : "7-day";
    return swpcFile(`json/goes/${feed}/${product}-${len}.json`, `GOES ${feed} ${product}`, win, a, b, (list) => { const out = []; for (const o of list) {
      if (!o || typeof o.time_tag !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?Z?$/.test(o.time_tag)) continue;
      const ms = Date.parse(o.time_tag.endsWith("Z") ? o.time_tag : o.time_tag + "Z"), f = num(o.flux), sat = +o.satellite;
      if (!(ms >= a && ms <= b) || !((/keV/.test(o.energy) ? f >= 0 : f > 0) && f < 1e12) || typeof o.energy !== "string" || !/^[\d.\- ]+(keV|nm)$/.test(o.energy)) continue;
      out.push({ t: sec(ms), e: o.energy, f, sat: Number.isInteger(sat) && sat > 0 && sat < 40 ? sat : null });
    } return out; });
  }
  /** SWPC records → one record set of every energy band (ascending), and the satellite that served most of them. */
  function swpcBands(recs) {
    if (!recs.length) return null;
    const lo = (e) => parseFloat(e), bands = [...new Set(recs.map(r => r.e))].sort((p, q) => lo(p) - lo(q));
    const times = [...new Set(recs.map(r => r.t))].sort((p, q) => p - q), row = new Map(times.map((t, i) => [t, i]));
    const f = new Float32Array(times.length * bands.length).fill(NaN), col = new Map(bands.map((e, k) => [e, k])), sats = {};
    for (const r of recs) { f[row.get(r.t) * bands.length + col.get(r.e)] = r.f; if (r.sat) sats[r.sat] = (sats[r.sat] || 0) + 1; }
    const sat = Object.keys(sats).sort((p, q) => sats[q] - sats[p])[0];
    return { set: set({ t: [Float32Array.from(times), 1], f: [f, bands.length] }), bands, sat: sat ? `GOES-${sat}` : null };
  }
  /** GOES-16 … 19, as Helios's fetchGoes: the named satellite's own NOAA L2 1-min field in GSE where LaTiS has it
   *  (~2018 → ~2025-04), else SWPC's primary (secondary for GOES-18) feed in the payload Hp/He/Hn frame; integral
   *  particle fluxes from that feed (they exist only per feed); the named satellite's XRS; and, where the window reaches
   *  the last 8 days, SWPC's differential proton and electron fluxes (no archive serves them). Where the named
   *  satellite's L2 X-ray file has not arrived yet (it lags the present), SWPC's real-time X-rays from that satellite. */
  // LaTiS answers a request for the L2 field with an error where it has none, as where it is out of order (HTTP 500, seen 2026-12-26 for
  // 2018, 2024 and the present). After its last month an error is no lack of data: the feed is what there is.
  const GOES_L2_END = Date.UTC(2025, 4, 1);
  async function goesWindow(key) {
    const sat = key.slice(1), [a, b] = window_, feed = sat === "18" ? "goess" : "goesp", feedName = feed === "goess" ? "SWPC secondary feed" : "SWPC primary feed";
    const pf = feed === "goess" ? "secondary" : "primary", recent = b > Date.now() - 8 * 864e5;
    const [own, part, xrs, dpro, dele] = await Promise.all([
      sat === "19" ? Promise.resolve([]) : track(`GOES-${sat} magnetometer (NOAA L2)`, latis(`noaa_goes${sat}_magn_1m`, a, b).catch((e) => {
        if (a < GOES_L2_END) throw e;
        letGo(e.cuts || []); return Object.assign([], { empty: true });
      })).catch(orNone([])),
      track(`GOES ${pf} feed particles`, latis(`${feed}_part_flux_P5M`, a, b)).catch(() => []),
      track(`GOES-${sat} X-rays (XRS)`, latis(`noaa_goes${sat}_xrs_1m`, a, b)).catch(orNone([])),
      recent ? track(`GOES ${pf} differential protons (SWPC)`, swpcGoes(pf, "differential-protons", a, b, key)).catch(() => []) : [],
      recent ? track(`GOES ${pf} differential electrons (SWPC)`, swpcGoes(pf, "differential-electrons", a, b, key)).catch(() => []) : [],
    ]);
    const mine = own.filter(r => [1, 2, 3].every(c => Math.abs(r[c]) < 9000));
    const rows = await orElse(own, mine, `${feed}_mag_p1m is drawn in place of noaa_goes${sat}_magn_1m.`, async () =>
      (await track(`GOES ${feed === "goess" ? "secondary" : "primary"} feed magnetometer`, latis(`${feed}_mag_p1m`, a, b)).catch(() => [])).map(r => [r[0], r[1], r[2], r[3], NaN, NaN, NaN, r[4]])), fromFeed = rows !== mine;
    const sv = {};
    if (rows.length) {
      const n = rows.length, b4 = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { const r = rows[i]; b4[i * 4] = r[1]; b4[i * 4 + 1] = r[2]; b4[i * 4 + 2] = r[3]; b4[i * 4 + 3] = isFinite(r[7]) ? r[7] : Math.hypot(r[1], r[2], r[3]); }
      sv.fgm = set({ t: [Float32Array.from(rows, r => r[0]), 1], b: [b4, 4] });
    }
    // integral fluxes, ascending by threshold: P1 P5 P10 P30 P50 (P60) P100 (P500); E 0.8, 2, 4 MeV
    const fluxOf = (keep) => {
      const n = part.length, f = new Float32Array(n * keep.length);
      part.forEach((r, i) => keep.forEach((c, k) => { f[i * keep.length + k] = seen(r[c]) ? r[c] : NaN; }));
      return set({ t: [Float32Array.from(part, r => r[0]), 1], f: [f, keep.length] });
    };
    const many = (cols) => { const keep = cols.filter(c => part.some(r => r[c] > 0)); return keep.length ? { set: fluxOf(keep), keep } : null; };
    const PC = [1, 2, 3, 4, 5, 10, 6, 11], EC = [7, 8, 9], P = many(PC), E = many(EC), zeros = {};
    const PL = { 1: ">1", 2: ">5", 3: ">10", 4: ">30", 5: ">50", 10: ">60", 6: ">100", 11: ">500" }, EL = { 7: ">0.8", 8: ">2", 9: ">4" };
    if (P) sv.gpro = P.set;
    if (E) sv.gele = E.set;
    // A channel that is 0 all through the window is not in the figure, and the CSV has it (orZeros), in a file beside that of the drawn ones. LASP sends -100000
    // for a channel that a satellite has no data of, as the electrons >0.8 and >4 MeV of GOES-16, 18 and 19 (asked on 2026-12-28): so 0 is a measurement.
    for (const [key, ds, cols, names, what] of [[P ? "gP0" : "gP", "gpro", PC, PL, "Protons"], [E ? "gE0" : "gE", "gele", EC, EL, "Electrons"]]) {   // (a name of its own beside a subplot that is drawn)
      const none = cols.filter(c => part.some(r => r[c] === 0) && !part.some(r => r[c] > 0));
      if (none.length) orZeros(sv, zeros, key, ds, [0], () => fluxOf(none), { label: `${what} >E, ${pf} feed (0 throughout)`, unit: "(cm⁻²s⁻¹sr⁻¹)", log: true, lines: none.map((c, k) => ({ ds, name: "f", c: k, color: "#000", label: `${names[c]} MeV` })) });
    }
    let ownX = null;
    if (xrs.length) {
      const n = xrs.length, f = new Float32Array(n * 2);
      // long (1–8 Å) and short (0.5–4 Å): the quality-masked columns, or the raw value where its flag is 0 (Helios)
      const pick = (raw, flag, masked) => (masked > 0 ? masked : flag === 0 && raw > 0 ? raw : NaN);
      xrs.forEach((r, i) => { f[i * 2] = pick(r[2], r[4], r[6]); f[i * 2 + 1] = pick(r[1], r[3], r[5]); });
      ownX = set({ t: [Float32Array.from(xrs, r => r[0]), 1], f: [f, 2] });
    }
    // no L2 X-rays (the file lags the present): SWPC's real-time X-rays, from whichever of its feeds is this satellite
    let xFeed = null, other = [];                            // (other: the feed asked first, where it did not come: this satellite is on one of the two)
    const X = !recent ? ownX : await orElse(xrs, ownX, `NOAA SWPC's real-time X-rays are drawn in place of noaa_goes${sat}_xrs_1m.`, async () => {
      for (const f2 of ["primary", "secondary"]) {
        const recs = (await track(`GOES ${f2} X-rays (SWPC)`, swpcGoes(f2, "xrays", a, b, key)).catch((e) => { other.push(...(e.cuts || [])); return []; })).filter(r => String(r.sat) === sat);
        if (!recs.length) continue;
        const byT = new Map();
        for (const r of recs) { const k = r.e === "0.1-0.8nm" ? 0 : r.e === "0.05-0.4nm" ? 1 : -1; if (k < 0) continue; (byT.get(r.t) || byT.set(r.t, [NaN, NaN]).get(r.t))[k] = r.f; }
        const ts = [...byT.keys()].sort((p, q) => p - q), f = new Float32Array(ts.length * 2);
        ts.forEach((t, i) => { const v = byT.get(t); f[i * 2] = v[0]; f[i * 2 + 1] = v[1]; });
        if (ts.length) { xFeed = f2; letGo(other); return set({ t: [Float32Array.from(ts), 1], f: [f, 2] }); }
      }
    });
    if (X) sv.gxrs = X;
    if (X === ownX) xFeed = null;
    const DP = swpcBands(dpro), DE = swpcBands(dele);
    if (DP) sv.gdpro = DP.set;
    if (DE) sv.gdele = DE.set;
    const band = (e) => e.replace(/^(\d+)-(\d+) keV$/, (_, p, q) => (+p >= 1000 ? `${+(p / 1000).toPrecision(3)}–${+(q / 1000).toPrecision(3)} MeV` : `${p}–${q} keV`));
    const PCOL = ["#001af2", "#d90d0d", "#008000", "#ff9900", "#7f33b3", "#008c8c"], ECOL = PCOL;   // Helios's fluxPalette, in order of appearance
    const relabel = {
      gP: { lines: (P ? P.keep : []).map((c, k) => ({ ds: "gpro", name: "f", c: k, color: PCOL[k % 6], label: `${PL[c]} MeV` })), title: `Protons >E, ${feed === "goess" ? "secondary" : "primary"} feed`, label: `Protons >E, ${feed === "goess" ? "secondary" : "primary"} feed` },
      gE: { lines: (E ? E.keep : []).map((c, k) => ({ ds: "gele", name: "f", c: k, color: ECOL[k % 6], label: `${EL[c]} MeV` })), title: `Electrons >E, ${feed === "goess" ? "secondary" : "primary"} feed`, label: `Electrons >E, ${feed === "goess" ? "secondary" : "primary"} feed` },
    };
    if (DP) relabel.gDP = { lines: DP.bands.map((e, k) => ({ ds: "gdpro", name: "f", c: k, color: PCOL[k % 6], label: band(e) })), title: `Protons (diff.), ${DP.sat || `${pf} feed`}`, label: `Protons (diff.), ${DP.sat || `${pf} feed`}` };
    if (DE) relabel.gDE = { lines: DE.bands.map((e, k) => ({ ds: "gdele", name: "f", c: k, color: ECOL[k % 6], label: band(e) })), title: `Electrons (diff.), ${DE.sat || `${pf} feed`}`, label: `Electrons (diff.), ${DE.sat || `${pf} feed`}` };
    if (xFeed) relabel.gX = { title: `X-rays (XRS), SWPC real time`, label: "X-rays (XRS)" };
    if (fromFeed) relabel.b = { title: "B — payload frame (Hp, He, Hn)", lines: [{ ds: "fgm", name: "b", c: 3, color: "#151515", label: "|B|" },
      { ds: "fgm", name: "b", c: 0, color: "#2a46d6", label: "H_{p}", vec: true }, { ds: "fgm", name: "b", c: 1, color: "#1e8a36", label: "H_{e}", vec: true },
      { ds: "fgm", name: "b", c: 2, color: "#d8282a", label: "H_{n}", vec: true }] };
    const empty = !Object.keys(sv).length && !Object.keys(zeros).length;
    return { sv, zeros, bu: null, kind: "goes", label: `GOES-${sat}`, relabel, empty, banner: empty ? `No GOES-${sat} data for this window at LASP's portal${recent ? " or NOAA SWPC" : ""}.`
               : !Object.keys(sv).length ? "Only integral particle fluxes came for this window. They are 0 throughout and are not drawn. A saved file has them." : null,
             notes: `GOES-${sat} via LASP's Space Weather Portal (LaTiS), as Helios reads it. ${fromFeed ? `The field is the ${feedName}'s, in the payload Hp/He/Hn frame: GOES-${sat}'s own L2 magnetometer file did not come from LASP's portal for this interval. The feed's field is from the satellite SWPC had on that feed, which may not be GOES-${sat}.` : `The field is GOES-${sat}'s own NOAA L2 1-minute product, in GSE.`} Integral particle fluxes exist only as the ${feedName}, which may be another satellite.` +
                    (xFeed ? ` The X-rays are SWPC's real-time ${xFeed}-feed record from GOES-${sat} (electron-corrected): NOAA's per-satellite L2 file has not reached this interval yet.` : "") +
                    (DP || DE ? ` The differential fluxes are SWPC's real-time ${pf}-feed products (SEISS SGPS protons, MPS-HI electrons), kept for 7 days only, so they appear for recent moments alone; each is named by the satellite that served it.` : "") };
  }

  // ───────────────────────── all-sky imagers: each UTC day's stations, by their keograms (UCalgary) ─────────────────────────
  const KEO_NETS = ["themis", "rego", "trexRGB", "smile"], KEO_TASK = "All-sky imager keograms (UCalgary)";
  /** A listing that did not come is asked for again after 30 s, then 1, 2, 4 and at most 5 minutes. */
  const KEO_RETRY = 30e3, KEO_RETRY_MAX = 300e3;
  /** UCalgary posts a day's keograms while the day goes on. Read on 2026-12-22 at 02:42 and 03:03 UT: the 22nd's were there,
   *  THEMIS's rewritten every 30 minutes and SMILE's every 20; the 21st's had last been written by 00:00:10 (THEMIS, TREx,
   *  SMILE) and at 02:15 (REGO). So:
   *    - a day is open until 3 h after its end: a keogram that is not there may still come;
   *    - a listing is asked for again every 21 minutes until 36 h after the day's end, as often as LeoSkyData.keogramList
   *      asks UCalgary for one. */
  const KEO_OPEN = 864e5 + 3 * 3600e3, KEO_AGAIN = 21 * 60e3 + 1000, KEO_FINAL = 864e5 + 36 * 3600e3;
  const dayStart = (ms) => Math.floor(ms / 864e5) * 864e5;
  /** The networks of a site's cameras in service in the month of `day` (asi-sites.json cams: network, first month, last month). */
  function inServiceOn(site, day) {
    const d = new Date(day), ym = d.getUTCFullYear() * 100 + d.getUTCMonth() + 1;
    return site.cams.filter(c => ym >= c[1] && ym <= c[2]).map(c => c[0]);
  }
  /**
   * One UTC day's stations, from the site table and the keogram listings in so far (keo: { network: { site: url } }):
   *   - list: the sites with a camera in service that day. Where UCalgary has answered for a network, its cameras are the
   *     ones that published a keogram that day (Helios: in service at the instant, and once the listing is in, with a
   *     keogram that UT day); an empty listing leaves none of them. A site's `nets` are those cameras, `inService` every
   *     camera in service, keogram or not (the hover card, the keogram window's chips), `cams` its row of the table;
   *   - open: the day is not over (KEO_OPEN), and a listing without a camera does not say that it did not run. The day before's
   *     does (`last`: that day's listings): its cameras stay, with those that have a keogram already. (In real time every
   *     station went at 00 UT, with the new day's empty listing, 2026-12-21. Every site in service would be too many: in June
   *     2026, 23 were and 6 recorded);
   *   - listed: which networks' listings are in; nets: the networks with a camera in service anywhere; keoLists: the
   *     listings; waiting: the networks whose first answer is awaited.
   */
  function stationsOfDay(sites, day, keo, waiting, last = null) {
    const told = last || keo;                               // the listings that say which cameras ran
    const list = sites.map((s) => {
      const inService = inServiceOn(s, day), urls = {};
      for (const net of inService) if (keo[net] && keo[net][s.code]) urls[net] = keo[net][s.code];
      const nets = inService.filter(net => urls[net] || !told[net] || told[net][s.code]);
      return { code: s.code, name: s.name, lat: s.lat, lon: s.lon, nets, inService, cams: s.cams, keo: urls,
               ...(s.placements ? { placements: s.placements } : {}) };   // placements: where a moved camera stood (js/leo-sky.js position)
    }).filter(s => s.nets.length);
    return { day, list, listed: Object.fromEntries(KEO_NETS.map(n => [n, !!keo[n]])), nets: KEO_NETS.filter(n => sites.some(s => inServiceOn(s, day).includes(n))), keoLists: keo, waiting, open: !!last };
  }
  /**
   * The stations by UTC day. Until 2026-12-21 they were worked out once, for the day of the moment loaded: past 00 UT the
   * marks, the legend and the cameras asked for were still that day's.
   *   - on(ms): the stations of the day holding ms. Its listings are asked for the first time it is wanted, through
   *     LeoSkyData's gate, for the networks with a camera in service that day. (The page asked for all four at once,
   *     beside the gate's three requests.) A day the timeline does not reach is not asked for.
   *   - A listing that fails is asked for again (KEO_RETRY), never during a rest UCalgary asked for; the others are kept.
   *     So is one that came, while the day's keograms may still be posted (KEO_AGAIN, KEO_FINAL). While the day is open, the
   *     day before's listings are asked for once the first of its own is in.
   *     Only on() asks: a timer calls `changed` when a listing is due, and the view, if it still shows that day, draws it.
   *   - `changed` is called when an answer comes too. held(ms): the same day's stations, asking nothing.
   *   - first(ms): settles once each of that day's listings has come or failed; it rejects when none came.
   */
  function stationDays(sites, changed) {
    const days = new Map(), from = dayStart(T0), to = dayStart(T0 + SPAN * 1000);      // the days the timeline reaches
    let timer = 0, timerAt = Infinity;
    // the soonest first; on() sets the next one. (Timers stand still while the computer sleeps, and the clock goes on: one that is overdue was
    // set before a sleep, and refused every wait set after it for up to 21 minutes until 2026-12-22.)
    function wake(at) {
      if (timerAt <= at && timerAt > Date.now() - 2e3) return;
      clearTimeout(timer); timerAt = at;
      timer = setTimeout(() => { timerAt = Infinity; changed(); }, Math.max(0, at - Date.now()) + 20);
    }
    /** Asks for the listings of `e` that are due. `again` false (the day before's): a listing that came is not asked for again, and the
     *  requests let the sky's go first. The present's globe shows the pictures and not the keograms: there all of them do. */
    function ask(e, again = true) {
      const D = window.LeoSkyData, now = Date.now();
      if (!D) return;
      for (const [net, a] of Object.entries(e.asks)) {
        if (a.pending || (!again && e.keo[net])) continue;
        const due = Math.max(a.due, now + D.resting().ucalgary);
        if (due > now) { wake(due); continue; }
        a.pending = true; e.out = null;
        a.answer = D.keogramList(net, e.day, GLOBE_FIRST ? 3 : again ? 1 : 2).catch(() => null).then((bySite) => {
          const now = Date.now();
          a.pending = false;
          for (const x of days.values()) x.out = null;       // (the day after may stand on this one too)
          // (what came can be LeoSkyData's older copy: due when that is, a minute on when UCalgary did not answer)
          if (bySite) { e.keo = Object.assign({}, e.keo, { [net]: bySite }); a.fails = 0; a.due = now < e.day + KEO_FINAL ? now + Math.min(KEO_AGAIN, D.keogramsDue(net, e.day) + 1000) : Infinity; }
          else a.due = now + Math.max(Math.min(KEO_RETRY * 2 ** a.fails++, KEO_RETRY_MAX), D.resting().ucalgary);
          changed();                                         // (the view, drawing that day, sets the timer for a.due)
        });
      }
    }
    function dayOf(ms) {
      const day = dayStart(ms);
      if (!days.has(day)) days.set(day, { day, keo: {}, out: null, asks: Object.fromEntries(stationsOfDay(sites, day, {}, []).nets.map(n => [n, { pending: false, fails: 0, due: 0 }])) });
      return days.get(day);
    }
    const isOpen = (e) => Date.now() < e.day + KEO_OPEN, before = (e) => dayOf(e.day - 1);
    const held = (ms) => {
      const e = dayOf(ms), open = isOpen(e);
      if (!e.out || e.out.open !== open)
        e.out = stationsOfDay(sites, e.day, e.keo, Object.keys(e.asks).filter(n => e.asks[n].pending && !e.asks[n].fails && !e.keo[n]), open ? before(e).keo : null);
      return e.out;
    };
    const on = (ms) => {
      const e = dayOf(ms);
      if (e.day >= from && e.day <= to) { ask(e); if (isOpen(e) && Object.keys(e.keo).length) ask(before(e), false); }
      return held(ms);
    };
    async function first(ms) {
      on(ms);
      const e = dayOf(ms), nets = Object.keys(e.asks);
      await Promise.all(nets.map(n => e.asks[n].answer));
      if (nets.length && !nets.some(n => e.keo[n])) throw new Error("UCalgary's listings did not come");
      return { empty: !nets.some(n => Object.keys(e.keo[n] || {}).length) };
    }
    return { on, held, first };
  }

  // ───────────────────────── ESA's Cluster Science Archive: PEACE, as CEF in a gzipped tar ─────────────────────────
  const CSA = "https://csa.esac.esa.int/csa-sl-tap/data";
  /** The .cef files in a product delivery (a .tgz). A PEACE delivery also holds C<n>_CQ_PEA_CAVEATS__….cef where ESA has a
   *  warning for its time: those are in the array's `caveats`, [{ file, text }]. A 404 is the archive's "no data". */
  async function csaFiles(dataset, a, b) {
    const url = `${CSA}?RETRIEVAL_TYPE=product&DATASET_ID=${dataset}&START_DATE=${iso(a)}&END_DATE=${iso(b)}&DELIVERY_FORMAT=CEF&DELIVERY_INTERVAL=ALL`;
    // (a gzip stream that broke off does not inflate: it is asked for once more, and a kept one that does not is thrown away)
    let tar = null, of = null;
    const inflates = (u8) => u8[0] !== 0x1f || of === u8 || gunzip(u8).then((t) => { tar = t; of = u8; return true; }, () => false);
    const gz = await kept(url, () => wholeOf(`CSA ${dataset}`, () => slot(async () => { const r = await get(url, undefined, 90000); if (r.status === 404) return new Uint8Array(0); if (!r.ok) throw new Error(`CSA ${r.status}`); const body = await bodyOf(r); bytes += body.length; emit(); if (body[0] !== 0x1f && !/\bno (?:data|files?|products?)\b/i.test(new TextDecoder().decode(body.subarray(0, 2000)))) throw new Error("CSA sent no delivery"); return body; }, true), inflates),
                          (u8) => u8.length > 2 && u8[0] === 0x1f && inflates(u8)).catch((e) => { lost(dataset, a, b, e, "ESA"); throw e; });
    cuts.delete(`${dataset}|${a}`);
    const files = Object.assign([], { caveats: [] });
    if (gz[0] !== 0x1f) return files;                        // not gzip: no data for the interval
    if (of !== gz) tar = await gunzip(gz);
    const dec = new TextDecoder(), str = (x, y) => dec.decode(tar.subarray(x, y)).replace(/\0[\s\S]*$/, "");
    let longName = null;
    for (let o = 0; o + 512 <= tar.length;) {                // ustar: a 512-byte header, the file, padding to 512
      let name = str(o, o + 100);
      if (!name) break;
      const size = parseInt(str(o + 124, o + 136).trim() || "0", 8), type = String.fromCharCode(tar[o + 156]);
      if (type === "L") { longName = str(o + 512, o + 512 + size); o += 512 + Math.ceil(size / 512) * 512; continue; }   // GNU: the next entry's long name
      if (longName) { name = longName; longName = null; }
      if (/\.cef$/i.test(name)) {
        const text = dec.decode(tar.subarray(o + 512, o + 512 + size));
        if (/_CQ_PEA_CAVEATS/i.test(name)) files.caveats.push({ file: name.split("/").pop(), text }); else files.push(text);
      }
      o += 512 + Math.ceil(size / 512) * 512;
    }
    return files;
  }
  /** One CEF file: the record-varying variables' places from the header (a variable with DATA there is a constant),
   *  then each record's tokens. Returns { consts, layout, records }. */
  function parseCEF(txt) {
    const cut = txt.indexOf("DATA_UNTIL"), head = txt.slice(0, cut), layout = {}, consts = {};
    let off = 0;
    for (const m of head.matchAll(/START_VARIABLE\s*=\s*(\S+)([\s\S]*?)END_VARIABLE/g)) {
      const name = m[1].split("__")[0], body = m[2], sz = /SIZES\s*=\s*([\d,\s]+)/.exec(body);
      const n = sz ? sz[1].split(",").map(x => +x.trim() || 1).reduce((p, q) => p * q, 1) : 1, data = /^\s*DATA\s*=\s*([^\n!]+(?:\n[ \t]+[-\d.,eE \t]+)*)/m.exec(body);
      if (data) consts[name] = data[1].replace(/[\s"]/g, "").split(",").filter(Boolean).map(Number);
      else { layout[name] = [off, n]; off += n; }
    }
    const body = txt.slice(txt.indexOf("\n", cut) + 1), records = [];
    for (const r of body.split("$")) {
      const line = r.trim();
      if (!line || line[0] === "!") continue;
      const tok = line.replace(/\n/g, " ").split(",").map(x => x.trim()).filter(Boolean);
      if (tok.length === off) records.push(tok);
    }
    return { consts, layout, records };
  }
  /** ESA's warnings in a delivery's caveat files: [{ from, to (s after T0), text, file }], in ESA's own words. A file that
   *  cannot be read gives { file, unread: true }, and one that also gave a warning says that a part of it could not
   *  (part: true). Each record is a time range and a quoted text; it ends at the file's marker, or without one with its
   *  line (CEF 2.0). The marker, a comma and a "!" (a comment) count outside the quotes alone. As Helios's ArchiveWarnings. */
  function peaceWarnings(caveats) {
    const out = [], ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d*)?)?Z?$/;
    const when = (x) => (ISO.test(x) && isFinite(Date.parse(`${x.slice(0, 16)}Z`)) ? Math.floor(hapiTime(x) + 1e-6) : NaN);   // to the millisecond, cut
    for (const { file, text } of caveats || []) {
      const lines = text.split(/\r\n|\r|\n/), value = (key, ln) => { const m = new RegExp(`^\\s*${key}\\s*=\\s*(.*?)\\s*$`).exec(ln); return m && m[1].replace(/^"+|"+$/g, ""); };
      const head = lines.findIndex(ln => value("DATA_UNTIL", ln) !== null), until = head < 0 ? "" : value("DATA_UNTIL", lines[head]), n0 = out.length;
      const marker = (lines.slice(0, Math.max(head, 0)).map(ln => value("END_OF_RECORD_MARKER", ln)).find(Boolean) || "")[0];
      let unread = !until || text.length > 1 << 20, f = [""], quoted = false, words = false, any = false;
      const close = () => {
        const [range, said] = f, [from, to] = range.split("/").map(when), ok = any && words && f.length === 2 && range.split("/").length === 2 && to >= from;
        if (any && !ok) unread = true;
        // one line of plain text: a control or formatting character could turn the direction of what stands around it
        const says = ok ? said.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim() : "";
        if (says && says !== "NA" && !range.startsWith("9999") && !out.some(w => w.from === sec(from) && w.to === sec(to) && w.text === says)) out.push({ from: sec(from), to: sec(to), text: says, file });
        f = [""]; words = any = false;
      };
      for (const ln of unread ? [] : lines.slice(head + 1)) {
        if (!quoted && !any) { const s = ln.trim(); if (!s || s[0] === "!") continue; if (s.startsWith(until)) break; }
        for (const c of ln) {
          if (c === '"') { quoted = !quoted; words = any = true; continue; }
          if (!quoted) {
            if (c === marker) { close(); continue; }
            if (c === "!") break;
            if (c === ",") { f.push(""); continue; }
            if (/\s/.test(c)) continue;
            any = true;
          }
          f[f.length - 1] += c;
        }
        if (quoted) f[f.length - 1] += " "; else if (!marker) close();
      }
      if (any) unread = true;                                // cut off
      if (unread) out.push(out.length > n0 ? { file, unread: true, part: true } : { file, unread: true });
    }
    return out;
  }
  const PP_PEACE_END = Date.UTC(2024, 0, 1);
  /** CSA's C<n>_CP_PEA_MOMENTS (Helios's clusterPeaceMomentsCSA): rows [t, n, vx, vy, vz, T∥, T⊥] in the PP file's
   *  units (cm⁻³, km/s GSE, MK); fill (|x| ≥ 1e30 or −1) as NaN. `heard` is given ESA's warnings. */
  async function peaceMomentsCSA(C, a, b, heard = null) {
    const out = [], files = await csaFiles(`${C}_CP_PEA_MOMENTS`, a, b);
    if (heard) heard(peaceWarnings(files.caveats));
    for (const f of files) {
      const { layout, records } = parseCEF(f), at = (name) => layout[name] ? layout[name][0] : -1;
      const iN = at("Data_Density"), iV = at("Data_Velocity_GSE"), iA = at("Data_Temperature_ComponentParallelToMagField"), iE = at("Data_Temperature_ComponentPerpendicularToMagField");
      const val = (tok, i) => { if (i < 0) return NaN; const x = +tok[i]; return isFinite(x) && Math.abs(x) < 1e30 && x !== -1 ? x : NaN; };
      for (const tok of records) {
        const ms = hapiTime(tok[0]);
        if (!(ms >= a && ms <= b)) continue;
        const v = iV < 0 ? [NaN, NaN, NaN] : [0, 1, 2].map(k => { const x = +tok[iV + k]; return isFinite(x) && Math.abs(x) < 1e30 ? x : NaN; });
        out.push([sec(ms), val(tok, iN), v[0], v[1], v[2], val(tok, iA), val(tok, iE)]);
      }
    }
    return out.sort((p, q) => p[0] - q[0]);
  }
  /** PEACE's pitch-angle DEFlux, averaged over pitch angle (sin-weighted) into an omni spectrogram on its own clock, as
   *  the demo's prepare_hso_missions.py builds Cluster 4's; energy tables per record, ascending. `heard` is given ESA's
   *  warnings for the data, which stay as they are. S.share: for each value the
   *  share of the pitch-angle bins that have data, for a saved file: 1 all of them, 0 none (the value is NaN). S.pitches: how many bins there are. */
  async function peaceSpectra(C, a, b, heard = null) {
    const files = await csaFiles(`${C}_CP_PEA_PITCH_SPIN_DEFlux`, a, b);
    if (heard) heard(peaceWarnings(files.caveats));
    if (!files.length) return null;
    const T = [], rows = [], shares = [], tabs = [], keys = new Map(), eidx = [], half = [[], []], nps = new Set();
    for (const f of files) {
      const { consts, layout, records } = parseCEF(f), pitch = consts.Sweep_PitchAngle;
      const toEnds = ["time_tags_DeltaLower", "time_tags_DeltaUpper"].map(name => (layout[name] || [])[0]);
      const [oE, nE] = layout.Sweep_Energy || [], [oD, nD] = layout.Data || [];
      if (!pitch || oE === undefined || oD === undefined) continue;
      const np = pitch.length, ne = nE, w = pitch.map(p => Math.sin(p * DEG));
      nps.add(np);
      for (const tok of records) {
        const ms = hapiTime(tok[0]);
        if (!(ms >= a && ms <= b)) continue;
        const E = [];
        for (let k = 0; k < ne; k++) { const e = +tok[oE + k]; E.push(e > 0 ? e : NaN); }
        const omni = new Float64Array(ne).fill(NaN), share = new Float64Array(ne);
        for (let k = 0; k < ne; k++) {
          let s = 0, ws = 0, bins = 0;
          for (let p = 0; p < np; p++) { const v = +tok[oD + p * ne + k]; if (v >= 0 && v < 1e30) { s += v * w[p]; ws += w[p]; bins++; } }
          if (ws > 0) omni[k] = s / ws;
          share[k] = bins / np;
        }
        const order = E.map((e, k) => [e, k]).filter(([e]) => isFinite(e)).sort((p, q) => p[0] - q[0]).map(x => x[1]);
        if (order.length < 2) continue;
        // PEACE carries its sweep per record and changes it with the mode: each record is labeled by its own valid
        // levels (ClusterCIS.peaceSpectrogram). Until 2026-12-20 every record took the first record's energies.
        // The energies are as sent (until 2026-12-24 to 0.1 eV, 0.5 % of the lowest).
        const tab = order.map(k => E[k]), key = tab.join();
        if (!keys.has(key)) { keys.set(key, tabs.length); tabs.push(tab); }
        T.push(sec(ms)); rows.push(order.map(k => omni[k])); shares.push(order.map(k => share[k])); eidx.push(keys.get(key));
        toEnds.forEach((o, k) => half[k].push(+tok[o]));
      }
    }
    if (!T.length) return null;
    const n = T.length, nc = tabs.reduce((m, tb) => Math.max(m, tb.length), 0), flux = new Float32Array(n * nc).fill(NaN), share = new Float64Array(n * nc).fill(NaN);
    rows.forEach((r, i) => { for (let k = 0; k < r.length; k++) { flux[i * nc + k] = r[k]; share[i * nc + k] = shares[i][k]; } });
    const etab = new Float32Array(tabs.length * nc);              // a shorter sweep is padded past its top level, as THEMIS's
    tabs.forEach((tb, j) => { for (let c = 0; c < nc; c++) etab[j * nc + c] = c < tb.length ? tb[c] : tb[tb.length - 1] * (1 + 1e-3 * (c - tb.length + 1)); });
    const S = set({ t: [Float64Array.from(T), 1], spec: [spec8(flux, n, nc, "des"), nc], etab: [etab, nc], eidx: [Uint16Array.from(eidx), 1] });
    if (tabs.some(tb => tb.length < nc)) S.etabN = tabs.map(tb => tb.length);
    // ESA's tag is the middle of the spin, and the file gives the seconds from it to either end, about 2 (the header:
    // "Actual Lower Epoch Edge = time_tags - time_tags_DeltaLower"); hso.js's cadence() places each spin by them, and
    // where there are none by the length of a spin, about 4.1 s
    S.mid = 4.1; S.slow = true; S.half = half; S.share = share; S.pitches = nps.size === 1 ? [...nps][0] : 0;   // (0: not the same number in all of the files)
    return S;
  }

  // ───────────────────────── frames and the Sun ─────────────────────────
  /** MEC's quaternion ((qx, qy, qz), qw) as a row-major rotation matrix. */
  function rot(x, y, z, w) {
    return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
            2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
            2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
  }
  const mul = (A, B) => { const C = new Array(9).fill(0); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j]; return C; };
  const T_ = (A) => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
  const app = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];
  /** The Sun's direction in J2000 (equatorial) and the obliquity, low precision (Astronomical Almanac): ~0.01°. */
  function sunJ2000(ms) {
    const d = (ms - Date.UTC(2000, 0, 1, 12)) / 864e5, g = (357.529 + 0.98560028 * d) * DEG, q_ = 280.459 + 0.98564736 * d;
    const L = (q_ + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * DEG, e = (23.439 - 0.00000036 * d) * DEG;
    return { u: [Math.cos(L), Math.cos(e) * Math.sin(L), Math.sin(e) * Math.sin(L)], eps: e };
  }
  /** Whether M, a rotation read from one of MEC's ECI → GSE quaternions, must be transposed to take J2000 to GSE: the
   *  way that lands the Sun on +X and the ecliptic pole on +Z. The Sun alone cannot tell at an equinox, where it lies on
   *  the axis the two ways share: for about a day either side the wrong way scored higher, and 2025-03-20 tilted the
   *  ecliptic 47° on the Sun view. */
  function transposed(M, ms) {
    const s = sunJ2000(ms), pole = [0, -Math.sin(s.eps), Math.cos(s.eps)], lands = (A) => app(A, s.u)[0] + app(A, pole)[2];
    return lands(T_(M)) > lands(M);
  }
  /** J2000 → GSE from the Sun and the ecliptic pole alone (rows: X to the Sun, Y, Z the ecliptic pole). */
  function j2000ToGSEApprox(ms) {
    const { u: X, eps } = sunJ2000(ms), Z = [0, -Math.sin(eps), Math.cos(eps)];
    const Y = [Z[1] * X[2] - Z[2] * X[1], Z[2] * X[0] - Z[0] * X[2], Z[0] * X[1] - Z[1] * X[0]];
    return [...X, ...Y, ...Z];
  }

  // ───────────────────────── the planets (JPL's approximate elements, 1800–2050) ─────────────────────────
  const ELEM = {   // a (AU), e, I, L, ϖ, Ω (deg) and their rates per century
    mercury: [0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593, 0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
    venus: [0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255, 0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418],
    earth: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0, 0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0],
    mars: [1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
    jupiter: [5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
  };
  /** Heliocentric J2000 equatorial position, AU. */
  function planet(name, ms) {
    const E_ = ELEM[name], T = (ms - Date.UTC(2000, 0, 1, 12)) / 864e5 / 36525, el = E_.slice(0, 6).map((v, i) => v + E_[i + 6] * T);
    const [a, e, I, L, w, O] = [el[0], el[1], el[2] * DEG, el[3] * DEG, el[4] * DEG, el[5] * DEG], om = w - O;
    let M = ((L - w) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI, Ea = M + e * Math.sin(M);
    for (let k = 0; k < 8; k++) Ea -= (Ea - e * Math.sin(Ea) - M) / (1 - e * Math.cos(Ea));
    const xp = a * (Math.cos(Ea) - e), yp = a * Math.sqrt(1 - e * e) * Math.sin(Ea);
    const co = Math.cos(om), so = Math.sin(om), cO = Math.cos(O), sO = Math.sin(O), cI = Math.cos(I), sI = Math.sin(I);
    const x = (co * cO - so * sO * cI) * xp + (-so * cO - co * sO * cI) * yp;
    const y = (co * sO + so * cO * cI) * xp + (-so * sO + co * cO * cI) * yp;
    const z = (so * sI) * xp + (co * sI) * yp, eps = 23.43928 * DEG;
    return [x, Math.cos(eps) * y - Math.sin(eps) * z, Math.sin(eps) * y + Math.cos(eps) * z];
  }

  // ───────────────────────── SSCWeb ─────────────────────────
  const stamp = (ms) => iso(ms).replace(/[-:]/g, "");
  /** Positions (GSE, R_E) of several observatories over [a, b]: { id: { t (s after T0), p } }. P: { signal, add(n bytes) }, as in hapi(). */
  async function ssc(ids, a, b, P = null) {
    await relay;
    const url = `${SSC}/locations/${ids.join(",")}/${stamp(a)},${stamp(b)}/gse/`;
    // (SSCWeb's answers come gzipped and in chunks, without a length: a browser takes one that breaks off for a whole one, as CDAWeb's. JSON says it.)
    const got = await kept(url, () => wholeOf("SSCWeb", async () => {
      const r = await get(url, { headers: { Accept: "application/json" }, ...(P && P.signal ? { signal: P.signal } : {}) }, 45000, P && P.add);
      if (!r.ok) throw new Error(`SSCWeb: HTTP ${r.status}`);
      const body = await bodyOf(r); bytes += body.length; emit();
      if (!body.length || body[0] === 60) throw new Error("SSCWeb: no answer, or a page in its place");   // (not asked for again at once, as one that broke off is)
      return body;
    }, reads), (u8) => u8.length > 400 && u8[0] === 91 && reads(u8));   // a JSON array with data in it
    const res = jsonOf(got)[1].Result[1], out = {};
    for (const it of (res.Data && res.Data[1]) || []) {
      const s = it[1], c = s.Coordinates[1][0][1], X = c.X[1], Y = c.Y[1], Z = c.Z[1], T = s.Time[1], o = out[s.Id] = { t: [], p: [] };
      T.forEach((x, i) => {                                  // (a missing value is -1e31 there, and none of these craft goes 1e7 km from the Earth)
        const p = [X[i], Y[i], Z[i]];
        if (p.every(v => Number.isFinite(v) && Math.abs(v) < 1e7)) { o.t.push(sec(Date.parse(x[1]))); o.p.push(p.map(v => v / RE_KM)); }
      });
    }
    return out;
  }
  // SSCWeb's definitive THEMIS and ARTEMIS files end days to weeks before today (2026-11-15: ARTEMIS P1 on Nov 7, P2 and
  // THEMIS A/D/E on Nov 10), so a recent moment drew none of them (user report: ARTEMIS missing on 2026-11-12). As
  // Helios's FleetClient: the definitive file where it holds the whole time bar, SSCWeb's predicted one where it does not, or where
  // the definitive one has a hole over the moment loaded. (With a hole elsewhere in the bar it stays, and the craft is not drawn there.) One file for
  // the whole time bar: the two are never joined. The bar holds two hours either side of
  // the moment (hso.js, barTo). More is asked for, for the dashed orbits: one drawn from a definitive file ends where that ends. The present's strip of
  // time, and the bar of its other views, can go wherever KEEP does.
  const SSC_PRED = { themisa: "themisapred", themisd: "themisdpred", themise: "themisepred", artemisp1: "artemisp1pred", artemisp2: "artemisp2pred" };
  async function sscBest(ids, a, b, P = null) {
    const got = await ssc(ids.concat(ids.filter(id => SSC_PRED[id]).map(id => SSC_PRED[id])), a, b, P), out = {};
    const [bar0, bar1] = PRESENT_VIEW ? [Math.max(KEEP[0], sec(a) + 900), Math.min(KEEP[1], sec(b) - 900)] : [0, SPAN];
    const holdsAll = (o) => o && o.t.length && o.t[0] <= bar0 && o.t[o.t.length - 1] >= bar1;
    for (const id of ids) {
      const d = got[id], pr = SSC_PRED[id] && got[SSC_PRED[id]];
      const use = (holdsAll(d) && stands(d)) || !stands(pr) ? d : pr;        // (a prediction without the moment serves nothing)
      if (use) out[id] = Object.assign(use, { predicted: use === pr });
    }
    return out;
  }
  const r3 = (p, d = 3) => p.map(x => +x.toFixed(d));
  function posAt(o, t) {
    const n = o.t.length;
    if (!n) return null;
    if (t <= o.t[0]) return o.p[0];
    if (t >= o.t[n - 1]) return o.p[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (o.t[m] <= t) lo = m; else hi = m; }
    const f = (t - o.t[lo]) / (o.t[hi] - o.t[lo]);
    return [0, 1, 2].map(i => o.p[lo][i] + (o.p[hi][i] - o.p[lo][i]) * f);
  }
  /** Whether an ephemeris holds the moment loaded. */
  const covers = (o) => !!o && o.t.length > 0 && o.t[0] <= HALF && o.t[o.t.length - 1] >= HALF;
  /** The holes in an ephemeris: [the last row before, the first one after], where more than two rows running are missing. SSCWeb's rows are 1 to 12 minutes
   *  apart, even for each craft; with too few of them to tell, 12 is taken. Also where two rows are too far around the Earth for a curve (js/scene-paths.js, wide): there no
   *  orbit is drawn, and no mark. */
  function holes(o) {
    const d = o.t.slice(1).map((x, i) => x - o.t[i]), usual = d.length < 8 ? 720 : d.slice().sort((x, y) => x - y)[d.length >> 1], out = [];
    d.forEach((x, i) => { if (x > 3 * usual || window.ScenePaths.wide(o.p[i], o.p[i + 1])) out.push([o.t[i], o.t[i + 1]]); });
    return out;
  }
  /** Whether it has the moment loaded between two rows that stand next to each other: in a hole a craft has no position. */
  const stands = (o) => covers(o) && !holes(o).some(([a, b]) => a < HALF && b > HALF);
  /** The same for any time: → a function of it. */
  const support = (o) => { const n = o.t.length, H = holes(o); return (t) => n > 0 && t >= o.t[0] && t <= o.t[n - 1] && !H.some(([a, b]) => t > a && t < b); };
  /** Every k-th sample, at most m of them, over [a, b] seconds. */
  function thin(o, a, b, m) {
    const idx = []; for (let i = 0; i < o.t.length; i++) if (o.t[i] >= a && o.t[i] <= b) idx.push(i);
    const k = Math.max(1, Math.ceil(idx.length / m));
    return idx.filter((_, j) => j % k === 0).map(i => r3(o.p[i]));
  }
  /** The timeline the view interpolates: every row SSCWeb sent across KEEP, one past each end. (One in ten minutes until 2026-12-27: the straight line
   *  between two of those ran up to some 400 km below the orbit near a low perigee, and through the Earth there.) */
  function timeline(o) {
    const t = [], p = [];
    for (let i = 0; i < o.t.length; i++) if (o.t[i] >= KEEP[0] - 900 && o.t[i] <= KEEP[1] + 900) { t.push(o.t[i]); p.push(o.p[i]); }
    return { t, p, holes: holes(o) };
  }
  /** Every row SSCWeb sent over [a, b] and over KEEP, unrounded: the view draws the orbit from a to b and the craft's mark from the one curve through them
   *  (js/scene-paths.js). `moon`: the rows about the Moon, each at its own time, and none where the Moon has no position. */
  function pathOf(o, a, b, moon = null) {
    const t = [], p = [], from = Math.min(a, KEEP[0] - 900), to = Math.max(b, KEEP[1] + 900), known = moon ? support(moon) : () => true;
    for (let i = 0; i < o.t.length; i++) if (o.t[i] >= from && o.t[i] <= to && known(o.t[i])) { const m = moon ? posAt(moon, o.t[i]) : [0, 0, 0]; t.push(o.t[i]); p.push([0, 1, 2].map(k => o.p[i][k] - m[k])); }
    return { t, p, a, b };
  }
  function lunarRing(q, a, b) {                               // Helios's lunarRing: the circle through the Moon in the arc's plane
    const R = Math.hypot(...q), cr = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const nz = (v) => { const m = Math.hypot(...v); return v.map(x => x / m); };
    const nrm = nz(cr(a, b)), u0 = q.map(x => x / R), v = nz(cr(nrm, u0)), u = cr(v, nrm);
    return Array.from({ length: 97 }, (_, k) => { const f = 2 * Math.PI * k / 96; return r3([0, 1, 2].map(i => R * (u[i] * Math.cos(f) + v[i] * Math.sin(f))), 2); });
  }

  // ───────────────────────── the scene ─────────────────────────
  let mecP = null, mec1P = null, mecS = null;              // (mec1P: MMS1's own MEC, the first of mec()'s four; mecS: SSCWeb's, where they were asked for)
  let mecHas = null, mecNow = null, mecSoon = null;         // mecHas: what MEC has of the moment, where SSCWeb is asked for the whole time bar. mecNow: what is drawn while the rest is awaited; mecSoon: who is to be told of it
  const PART_AFTER = 5e3, SSC_AFTER = 20e3;                 // how long MMS1 waits for all of MMS2–4, and how long MMS1's MEC is waited for before SSCWeb is asked
  const mecRest = {}, MEC1 = "MMS ephemeris (MEC)", MEC234 = "MMS2–4 positions (MEC)", MMS_SSC = "MMS positions (SSCWeb) and computed frames";   // (mecRest: MMS2–4's by number)
  /** MMS1's MEC for ±43 h (the track, the frames, Kp and the dipole tilt) and MMS2–4's positions for the formation. Asked again (mecP = null), what came whole is kept. */
  function mec() {
    if (mecP) return mecP;
    const a = AT - 43 * 3600e3, b = AT + 43 * 3600e3, k0 = T0 + KEEP[0] * 1000, k1 = T0 + KEEP[1] * 1000;
    const none = { t: new Float64Array(0), cols: [], n: 0, empty: true }, lost = { t: none.t, cols: [], n: 0, lost: true };
    const fromSSC = () => (mecS = mecS || mecFromSSC(a, b).then((x) => { if (x[0].lost) mecS = null; return x; }));   // (a failure is not remembered)
    // before MMS (Helios's pre-MMS epochs, 2026-10-15): nothing is asked of MMS's archives; the frames are worked out
    // here, and the view opens with the other missions and the planets
    if (AT < MMS_SINCE) return (mecP = Promise.resolve(framesOnly(a, b)));
    if (NOW) return (mecP = fromSSC());                     // the present: MEC's files are weeks away, so not asked
    if (!mec1P || failed(MEC1)) mec1P = trackView(MEC1, opening((P) => hapiChunked("MMS1_MEC_SRVY_L2_EPHT89D", ["mms1_mec_dipole_tilt", "mms1_mec_kp",
      "mms1_mec_quat_eci_to_geo", "mms1_mec_quat_eci_to_sm", "mms1_mec_r_gse", "mms1_mec_quat_eci_to_gse"], a, b, 4, undefined, P))
      .then(r => (r.n ? placed(mecCols(whole(r, 17)), [0, 1, 2, ...Array.from({ length: 12 }, (_, i) => 5 + i)]) : withShort({ ...none }, r.short)))
      .then(r => (rowAt(r.t, HALF, 90) < 0 ? Object.assign(r, { empty: true }) : r))).catch(() => none);   // (rows, but none for this moment: "no data")
    const rest = [2, 3, 4].map((n) => {
      const p = mecRest[n] = mecRest[n] || opening((P) => hapi(`MMS${n}_MEC_SRVY_L2_EPHT89D`, [`mms${n}_mec_r_gse`], k0, k1, undefined, undefined, { ...P, there: true })).then(r => placed(whole(r, 3), [0, 1, 2]));
      p.then((r) => { if (r.short) delete mecRest[n]; }, () => { delete mecRest[n]; });
      return p;
    });
    if (tasks.get(MEC234) !== "ok") trackView(MEC234, Promise.all(rest).then(rs => ({ empty: rs.some(r => rowAt(r.t, HALF, 90) < 0), short: lacks(rs) }))).catch(() => {});
    // One of the four can be silent for over three minutes. Until all have ended: MMS1 with those of the others that have come (null: awaited), and SSCWeb's
    // positions where MMS1 has not come, or stops within the time bar. SSCWeb is asked once: the answer (early) serves the end of this round too.
    const come = [null, null, null, null], show = (x) => { mecNow = x; if (mecSoon) mecSoon(); };
    let left = 4, late = false, early = null, timer = 0; mecNow = null;
    const standIn = () => !!mecNow && !!mecNow[0].computed;   // (SSCWeb's four stand in: they stay until all of MEC's have ended, or the formation would go again)
    const part = () => { if (late && left && !standIn() && come[0] && rowAt(come[0].t, HALF, 90) >= 0) show(come.slice()); };
    [mec1P, ...rest].forEach((p, i) => p.then((r) => { come[i] = r; }, () => {}).then(() => { left--; part(); }));
    timer = setTimeout(() => {
      late = true; part();
      timer = setTimeout(() => {
        if (!left || (come[0] && holdsBar(come[0].t))) return;
        early = fromSSC(); early.then((x) => { if (left && !x[0].noMMS && !(come[0] && holdsBar(come[0].t))) show(x); });
      }, SSC_AFTER - PART_AFTER);
    }, PART_AFTER);
    return (mecP = Promise.all([mec1P, ...rest.map(p => p.catch(() => lost))]).then(async (got) => {
      clearTimeout(timer);
      const short = got.flatMap(r => (r && r.short) || []);
      if (holdsBar(got[0].t) && !short.length) {
        const unsay = () => { if (failed(MMS_SSC)) { tasks.delete(MMS_SSC); emit(); } };   // (nothing of SSCWeb's is needed)
        cuts.delete("mec"); unsay(); if (early) early.then(unsay); emit(); return got;
      }
      if (rowAt(got[0].t, HALF, 90) >= 0) { mecHas = got; if (!standIn()) show(got); }
      const own = await (early || fromSSC());
      // SSCWeb has none either: what there is of MEC. Where MEC did not come, that is no word on whether there was an MMS: its positions are missing.
      if (own[0].noMMS) return mecHas || (failed(MEC1) ? [{ ...own[0], lost: true }, ...own.slice(1)] : own);
      if (!short.length) return own;
      // MEC's answer stayed short. The orbit and the formation would stop where it does: they come from SSCWeb, or from what there is of MEC.
      const ids = [...new Set(short.map(c => c.id))], why = short.some(c => c.sure) ? `CDAWeb's ${ids.length > 1 ? "answers" : "answer"} for ${ids.join(", ")} broke off` : `CDAWeb did not say whether there are more of ${ids.join(", ")}`;
      letGo(short);
      cuts.set("mec", { say: `The positions of MMS are SSCWeb's, because ${why}.`, view: true }); emit();
      return own;
    }));
  }
  /** An answer with every column that was asked for. A row that is cut short is no answer. */
  function whole(r, n) { if (r.n && r.cols.length < n) throw new Error(`MEC: ${r.cols.length} columns of ${n}`); return r; }
  /** The rows with a number in each of the columns `c`. Behind the end of an orbit MEC goes on for a day with the orientation alone and -1.0E31 for the
   *  position (MMS1 from 2026-11-08 00:13:30, as read on 2026-12-26). One such row left the Magnetosphere view black. */
  function placed(r, c) {
    const keep = []; for (let i = 0; i < r.n; i++) if (c.every(k => isFinite(r.cols[k][i]))) keep.push(i);
    return keep.length === r.n ? r : Object.assign({}, r, { t: Float64Array.from(keep, i => r.t[i]), cols: r.cols.map(v => Float64Array.from(keep, i => v[i])), n: keep.length });
  }
  /** The row nearest to t (s), or -1 where none is within `s` seconds. */
  function rowAt(ts, t, s) { const i = ts.length ? nearest(ts, t) : 0; return Math.abs(ts[i] - t) <= s ? i : -1; }
  /** Whether there is a row within 90 s of each five minutes of the time bar. */
  function holdsBar(ts) { for (let t = 0; t <= SPAN; t += 300) if (rowAt(ts, t, 90) < 0) return false; return true; }
  // ── a moment MEC has not reached (its files follow the day by weeks), or did not answer for: the same columns from SSCWeb's positions and
  //    frames worked out here, so the HSO and the other missions' windows open while MMS's own data are still to come ──
  /** Rotations about z and y of the FRAME by a (radians), row-major. */
  const R3 = (a) => [Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 1];
  const R2 = (a) => [Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a)];
  /** IGRF-14's dipole axis (toward the northern geomagnetic pole) in GEO at a date. */
  function dipoleGEO(ms) {
    const T = window.IGRF14, yr = 1970 + ms / (365.2425 * 864e5), last = T.epochs.length - 1;
    const at = (k, h) => {
      const A = h ? T.h : T.g, SV = h ? T.hSV : T.gSV;
      if (yr >= T.epochs[last]) return A[last][k] + SV[k] * (yr - T.epochs[last]);
      if (yr <= T.epochs[0]) return A[0][k];
      const i = Math.min(Math.floor((yr - T.epochs[0]) / 5), last - 1), f = (yr - T.epochs[i]) / (T.epochs[i + 1] - T.epochs[i]);
      return A[i][k] + (A[i + 1][k] - A[i][k]) * f;
    };
    const g10 = at(0, false), g11 = at(1, false), h11 = at(1, true), b0 = Math.hypot(g10, g11, h11);
    return [-g11 / b0, -h11 / b0, -g10 / b0];
  }
  /** ECI (J2000) → GSE, GEO and SM, and the dipole tilt (deg), computed: IAU 1976 precession to the equator of date,
   *  GMST (IAU 1982) about its pole, the Sun and ecliptic pole of date (Astronomical Almanac, ~0.01°), the IGRF dipole
   *  (Hapgood 1992's chain). Within a few hundredths of a degree of MEC's quaternions; nutation is left out. */
  function framesAt(ms) {
    const d = (ms - Date.UTC(2000, 0, 1, 12)) / 864e5, Tc = d / 36525, as = Math.PI / 648000;
    const zeta = (2306.2181 * Tc + 0.30188 * Tc * Tc + 0.017998 * Tc ** 3) * as, z = (2306.2181 * Tc + 1.09468 * Tc * Tc + 0.018203 * Tc ** 3) * as;
    const th = (2004.3109 * Tc - 0.42665 * Tc * Tc - 0.041833 * Tc ** 3) * as;
    const P = mul(R3(-z), mul(R2(th), R3(-zeta)));          // J2000 → mean equator and equinox of date
    const gmst = ((280.46061837 + 360.98564736629 * d + 0.000387933 * Tc * Tc - Tc ** 3 / 38710000) % 360) * DEG;
    const geoD = R3(gmst), gseD = j2000ToGSEApprox(ms);      // of date → GEO; of date → GSE (the Almanac's Sun is of date)
    const gse = mul(gseD, P), geo = mul(geoD, P);
    const dip = app(mul(gseD, T_(geoD)), dipoleGEO(ms));     // the dipole in GSE
    let Y = [dip[2] * 0 - 0, dip[2], -dip[1]];               // dip × X̂
    const ny = Math.hypot(...Y); Y = Y.map(v => v / ny);
    const X = [Y[1] * dip[2] - Y[2] * dip[1], Y[2] * dip[0] - Y[0] * dip[2], Y[0] * dip[1] - Y[1] * dip[0]];   // Y × Z
    const sm = mul([...X, ...Y, ...dip], gse);
    return { gse, geo, sm, tilt: Math.asin(Math.max(-1, Math.min(1, dip[0]))) / DEG };
  }
  /** A rotation matrix (row-major) as the quaternion (x, y, z, w) rot() turns back into it. */
  function quatOf(M) {
    const tr = M[0] + M[4] + M[8];
    if (tr > 0) { const S = Math.sqrt(tr + 1) * 2; return [(M[7] - M[5]) / S, (M[2] - M[6]) / S, (M[3] - M[1]) / S, S / 4]; }
    if (M[0] > M[4] && M[0] > M[8]) { const S = Math.sqrt(1 + M[0] - M[4] - M[8]) * 2; return [S / 4, (M[1] + M[3]) / S, (M[2] + M[6]) / S, (M[7] - M[5]) / S]; }
    if (M[4] > M[8]) { const S = Math.sqrt(1 + M[4] - M[0] - M[8]) * 2; return [(M[1] + M[3]) / S, S / 4, (M[5] + M[7]) / S, (M[2] - M[6]) / S]; }
    const S = Math.sqrt(1 + M[8] - M[0] - M[4]) * 2; return [(M[2] + M[6]) / S, (M[5] + M[7]) / S, S / 4, (M[3] - M[1]) / S];
  }
  /** No MMS at this moment (before its launch, or no positions anywhere): MEC's columns with the positions and Kp left
   *  empty and the frames worked out here every 5 minutes over ±43 h. `noMMS` tells the scene to draw no MMS; `lost`: because SSCWeb did not answer. */
  function framesOnly(a, b, lost = false) {
    const t = [];                                           // every minute, so the scene's 5-minute frame grid finds one within 30 s
    for (let ms = Math.ceil(a / 60e3) * 60e3; ms <= b; ms += 60e3) t.push((ms - T0) / 1000);
    const n = t.length, cols = Array.from({ length: 17 }, () => new Float64Array(n).fill(NaN));
    t.forEach((ti, i) => {
      const F = framesAt(T0 + ti * 1000), Q = [quatOf(F.gse), quatOf(F.geo), quatOf(F.sm)];
      cols[4][i] = F.tilt;
      Q.forEach((q4, k) => { for (let c = 0; c < 4; c++) cols[5 + 4 * k + c][i] = q4[c]; });
    });
    return [{ t: Float64Array.from(t), cols, n, computed: true, noMMS: true, ...(lost ? { lost } : {}) }, null, null, null];
  }
  async function mecFromSSC(a, b) {
    const pos = await trackView(NOW ? "MMS positions (SSCWeb, predicted) and computed frames" : MMS_SSC,
      opening((P) => ssc(["mms1", "mms2", "mms3", "mms4"], a, b, P), "ssc").then(o => (covers(o.mms1) ? o : { empty: true }))).catch(() => ({ lost: true }));
    const o1 = pos.mms1;
    if (!o1) return framesOnly(a, b, !!pos.lost);           // no MMS positions anywhere: the view is without MMS
    const n = o1.t.length, cols = Array.from({ length: 17 }, () => new Float64Array(n));
    for (let i = 0; i < n; i++) {
      const F = framesAt(T0 + o1.t[i] * 1000), Q = [quatOf(F.gse), quatOf(F.geo), quatOf(F.sm)];
      for (let c = 0; c < 3; c++) cols[c][i] = o1.p[i][c] * RE_KM;
      cols[3][i] = NaN; cols[4][i] = F.tilt;                 // Kp comes from OMNI2 (auroralDriver)
      Q.forEach((q4, k) => { for (let c = 0; c < 4; c++) cols[5 + 4 * k + c][i] = q4[c]; });
    }
    const other = (o) => {
      if (!o || !o.t.length) return null;
      return { t: Float64Array.from(o.t), cols: [0, 1, 2].map(c => Float64Array.from(o.p, p => p[c] * RE_KM)), n: o.t.length };
    };
    return [{ t: Float64Array.from(o1.t), cols, n, computed: true }, other(pos.mms2), other(pos.mms3), other(pos.mms4)];
  }
  /** MEC's columns in the order the rest reads them: r[3], Kp, tilt, GSE[4], GEO[4], SM[4]. */
  function mecCols(r) {
    const c = r.cols;
    return Object.assign({}, r, { cols: [c[10], c[11], c[12], c[1], c[0], c[13], c[14], c[15], c[16], c[2], c[3], c[4], c[5], c[6], c[7], c[8], c[9]] });
  }
  function nearest(t, x) { let b = 0; for (let i = 1; i < t.length; i++) if (Math.abs(t[i] - x) < Math.abs(t[b] - x)) b = i; return b; }

  /** What the present takes from NOAA as it opens: `p`, or `none` once NOAA has refused it or has not answered within PRESENT. hso-now.js goes on asking and
   *  draws the boundaries, the oval and the lines again when the wind or Kp is in. (2026-12-22: with every request to NOAA refused, the present did not open at all.) */
  const PRESENT = OPEN_BY, NOW_WIND = "Real-time solar wind (NOAA SWPC RTSW)";
  const within = (p, none) => Promise.race([p, sleep(PRESENT).then(() => none)]).catch(() => none);
  /** Resolved when the craft are to be asked for (GLOBE_FIRST). */
  let wantCraft = () => {};
  const craftWanted = new Promise((r) => { wantCraft = r; });
  /** How many answers the view still waits for, by what they bring to it. */
  const WAITS = { mms: 0, craft: 0, wind: 0, kp: 0, mec: 0, sun: 0, better: 0 };   // (mec: MEC's Kp. better: MEC's positions of MMS, while SSCWeb's are drawn)
  /** MMS1's orbit for its marker, a point a minute, and the wind for the boundaries: the view holds these two, and they are filled in place. */
  const ORBIT = { t: f32([]), r: f32([]), cols: { t: 1, r: 3 } };
  const WIND = { t: f32([]), cols: {} };

  // The wind for the boundaries is OMNI's HRO2, and its HRO where that has none (Omni.join), as in OMNI's window. Both are asked for at once, for all that the
  // window shows, so one answer of each does for the two. windGot: the answers as js/omni.js has them, HRO2's and HRO's: usable, empty or failed; null while
  // one is not in. windDrawn: those of them that the boundaries are drawn from, which is what the view's words are about.
  const OMNIS = ["HRO2", "HRO"], SECOND = 500;        // SECOND: how long HRO2 is waited for before the boundaries are drawn from HRO alone, ms
  let windGot = [null, null], windDrawn = [null, null], windHold = 0, windUp = () => {};
  const blows = (x) => !!x && x.rows.some(r => r.slice(1, 7).some(isFinite));   // it has a field or a plasma (not only the indices)
  const windFirst = new Promise((r) => { windUp = r; });    // there is a wind to draw, or none will come
  /** Version k of it. One that broke off is drawn as far as it goes. `had`: what an earlier answer brought, which stays until there is more. */
  async function omniWind(k, had = null) {
    const last = (x) => x.rows[x.rows.length - 1][0], more = (x) => x.state === "usable" && (!had || last(x) >= last(had)), is = (x) => { windGot[k] = x; windCame(); return x; };
    const part = (x) => { if (more(x)) is(Omni.goingOn(x)); };   // (an answer that broke off: drawn as far as it goes while the rest is asked for)
    try {
      const { got, short } = await (omniAsked[k] = opening((P) => omniVersion(Omni[OMNIS[k]], { ...P, part })));
      return is(!short ? got : Omni.cutShort(!had || more(got) ? got : had, "the answer was cut short"));
    } catch (e) { return is(had ? Omni.cutShort(had, "the answer was cut short") : Omni.failed(e.message || String(e))); }
  }
  /** What became of the two requests, for the view's words. */
  const windVerdict = () => Omni.verdict(...windDrawn);

  /** The view's wind from what is in. (The present's is already in the shape, its times the arrivals at the nose.) */
  const fillWind = () => { if (!NOW) { windDrawn = windGot.slice(); Object.assign(WIND, Omni.forView(Omni.join(...windDrawn), T0)); } return WIND; };
  const windDraw = () => { clearTimeout(windHold); windHold = 0; fillWind(); if (NOW || windGot.every(Boolean) || windGot.some(blows)) windUp(); window.dispatchEvent(new Event("hso-wind")); };
  /** Something of it came. HRO's comes first now and then: drawn at once, the boundaries would jump as soon as HRO2's is in. */
  const windCame = () => { if (!NOW && !blows(windGot[0]) && !windGot.every(Boolean)) windHold = windHold || setTimeout(windDraw, SECOND); else windDraw(); };
  let windP = null;
  const WIND_TASK = "OMNI solar wind";
  /** The wind for the boundaries, asked once: OMNI's, at the present NOAA's. It fills WIND as it comes, and never rejects:
   *  an archive that does not answer is no reason to keep the view shut, and the view and the data list say what is missing (S.lacks). `again`: once more, for what is missing of it. */
  function askWind(again = false) {
    if (windP && !again) return windP;
    WAITS.wind++;
    if (NOW && !again && window.HSO_NOW.place) trackView("Position of the L1 monitor (NOAA SWPC)", window.HSO_NOW.place()).catch(() => {});
    windP = (NOW ? trackView(NOW_WIND, window.HSO_NOW.wind()).then((w) => { Object.assign(WIND, w); }) : trackView(WIND_TASK, omniWinds(again)))
      .catch(() => {}).then(() => { WAITS.wind--; windDraw(); });
    return windP;
  }
  /** Both versions, or `again` those of them that lack something. Failed where none can be drawn and one did not come, short where one is missing beside the other. */
  async function omniWinds(again) {
    const which = [0, 1].filter(k => !again || !windGot[k] || Omni.lacks(windGot[k])), had = windGot.map(x => (x && x.state === "usable" ? x : null));
    if (again) { for (const k of which) windGot[k] = had[k] && Omni.goingOn(had[k]); windDraw(); }
    await Promise.all(which.map(k => omniWind(k, again ? had[k] : null)));
    const bad = windGot.findIndex(Omni.lacks), any = windGot.some(x => x.state === "usable");
    if (bad >= 0 && !any) throw new Error(`${Omni[OMNIS[bad]].id}: ${windGot[bad].why}`);
    return { empty: !any, short: bad >= 0 };
  }
  const KP_TASK = "Kp (OMNI2) and AL (OMNI)";
  const DRIVER = {};                                        // what sizes the oval, as far as it has come (auroralDriver)
  let driverP = null, redraw = null;                        // redraw: the scene again from what is in hand, once the view is up
  /** Kp and AL, asked once; each of the three answers is in DRIVER as it comes. (The present's Kp is on the data list by itself: here it would be ticked as loaded when it was not.) */
  function askDriver() {
    if (driverP) return driverP;
    const p = auroralDriver((x) => { Object.assign(DRIVER, x); if (redraw) redraw(); }, DRIVER);
    return (driverP = NOW ? p : trackView(KP_TASK, p));
  }

  async function context() {
    askWind(); const [first] = GLOBE_FIRST ? [LATE] : await Promise.all([byThen(mec()), byThen(windFirst)]);
    const [m1] = first === LATE ? framesOnly(AT - 43 * 3600e3, AT + 43 * 3600e3) : first;
    if (!m1.n) throw new Error("No MMS positions for this moment: neither CDAWeb's MEC nor SSCWeb has any. MMS launched in March 2015.");
    if (!m1.noMMS) Object.assign(ORBIT, orbitOf(m1));
    const of = (m1) => {
      const i0 = nearest(m1.t, HALF);
      return { kp: m1.cols[3][i0], dipoleTilt: m1.cols[4][i0], rCrossing: m1.noMMS || rowAt(m1.t, HALF, 90) < 0 ? null : [0, 1, 2].map(c => m1.cols[c][i0] / RE_KM) };
    };
    const m = {
      event: { name: `${NOW ? "Now" : "Live"} · ${iso(AT)}`, t0: iso(T0), span: [0, SPAN], crossing: HALF, focus: [HALF - 300, HALF + 300], ...of(m1), live: true, now: NOW,
               ...(m1.noMMS && !m1.lost && first !== LATE ? { noMMS: true } : {}) },   // (noMMS: there was no MMS then. Positions that are late or did not come are no reason to keep its windows shut)
      craft: { 1: {}, 2: {}, 3: {}, 4: {} },
      spectra: { dis: { log10: SPEC_RANGE.dis, units: "keV/(cm² s sr keV)" }, des: { log10: SPEC_RANGE.des, units: "keV/(cm² s sr keV)" } },
      units: { b: "nT", n: "cm⁻³", v: "km/s", t: "eV", e: "eV", j: "µA/m²", p: "nPa", r: "R_E (6371.2 km), GSE" },
      sources: NOW ? ["NOAA SWPC RTSW (real time)", "SSCWeb (live)"] : ["CDAWeb HAPI (live)", "SSCWeb (live)"],
    };
    if (first === LATE) (GLOBE_FIRST ? craftWanted : Promise.resolve()).then(mec).then(([x]) => { Object.assign(m.event, of(x)); });
    return { m, ctx: { orbit: ORBIT, omni: fillWind() } };
  }
  /** MMS1's orbit from MEC's columns (or SSCWeb's in their shape), a point a minute across the overview, at the present across its strip of time. */
  function orbitOf(m1) {
    const ot = [], or = [];
    for (let i = 0; i < m1.n; i++) {
      if (m1.t[i] < Math.min(-3600, KEEP[0]) || m1.t[i] > Math.max(SPAN + 3600, KEEP[1]) || (ot.length && m1.t[i] - ot[ot.length - 1] < 59)) continue;
      ot.push(m1.t[i]); or.push(m1.cols[0][i] / RE_KM, m1.cols[1][i] / RE_KM, m1.cols[2][i] / RE_KM);
    }
    return { t: f32(ot), r: f32(or) };
  }

  /** The MMS loop (prepare_hso_scene: computeLoopPoints): one orbital period between like extrema of |r|. */
  function loopOf(P) {
    const r = P.map(p => Math.hypot(...p)), n = r.length, minGap = Math.max(8, n >> 3), rmax = Math.max(...r), rmin = Math.min(...r);
    const extrema = (minima) => {
      const w = Math.max(4, minGap >> 1), idx = [];
      for (let i = 1; i < n - 1; i++) {
        let ok = true;
        for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w) && ok; j++) if (j !== i && (minima ? r[j] < r[i] : r[j] > r[i])) ok = false;
        if (ok && (!idx.length || i - idx[idx.length - 1] >= minGap)) idx.push(i);
      }
      return idx;
    };
    for (const kind of [true, false]) {
      const e = extrema(kind);
      if (e.length >= 2 && Math.abs(r[e[0]] - r[e[1]]) < 0.25 * (rmax - rmin)) return [e[0], e[1]];
    }
    return [0, n - 1];
  }

  const MINUTE = 60e3, KP_BLOCK = 3 * 3600e3, AL_LEAST = 30;
  const minuteOf = (ms) => Math.floor(ms / MINUTE);
  /** OMNI's one-minute AL as { minute (since 1970): nT }, its fill (99999) left out. */
  function alMinutes(r) {
    const out = new Map();
    for (let i = 0; i < r.n; i++) { const v = r.cols[0][i]; if (isFinite(v) && Math.abs(v) < 99990) out.set(minuteOf(Math.round(T0 + r.t[i] * 1000)), v); }
    return withShort(out, r.short);
  }
  /** AL [nT] at minute m: the mean over the hour around it, from 30 minutes before through 29 after; null with fewer than
   *  AL_LEAST of its minutes. */
  function alAround(al, m) {
    let s = 0, n = 0;
    for (let k = m - 30; k < m + 30; k++) if (al.has(k)) { s += al.get(k); n++; }
    return n >= AL_LEAST ? +(s / n).toFixed(0) || 0 : null;   // (|| 0: −0.3 rounds to −0)
  }
  /** OMNI2's Kp at ms (k: its hourly KP1800, tens + units: 33 is 3+, 37 is 4−; fill 99): the value of the three-hour block
   *  ms is in (00–03 UT …; the hourly rows repeat it), else of the nearest row within 90 minutes, else null. */
  function kpAt(k, ms) {
    let code = null, near = 5400e3;
    for (let i = 0; k && i < k.n; i++) {
      const c = Math.round(k.cols[0][i]), at = Math.round(T0 + k.t[i] * 1000);
      if (!(c >= 0 && c < 99)) continue;
      if (Math.floor(at / KP_BLOCK) === Math.floor(ms / KP_BLOCK)) { code = c; break; }
      if (Math.abs(at - ms) <= near) { near = Math.abs(at - ms); code = c; }
    }
    return code === null ? null : +(Math.floor(code / 10) + Math.floor((code % 10) / 3) / 3).toFixed(2);
  }
  /**
   * What sizes the auroral oval, by the minute: ms → { al, kp, from, kpFrom }. A UTC minute has one oval however it is
   * reached. Until 2026-12-21 the moment loaded gave one for the whole timeline: 2024-05-11 06:00 UT was drawn at AL
   * −972 nT when stepped to from 05:12, and at −585 nT when loaded.
   *   - al [nT]: alAround, from HRO2 where it has the minutes, else from HRO on its own (`from`), else null. (Helios's
   *     AuroralDriverClient takes the clock hour's mean; this page's has always been centered.)
   *   - kp: OMNI2's for the minute (kpAt), else MEC's at the minute (`mecKp`), else NOAA's of the last week (`noaa`: js/now-rules.js, kpRows), else 2
   *     (`kpFrom`: OMNI2, MEC, NOAA or assumed).
   */
  function ovalInput({ k, hro2, hro }, mecKp, noaa = null) {
    const rows = noaa || [];
    let last = null;
    return (ms) => {
      const m = minuteOf(ms);
      if (last && last.m === m) return last.out;
      const t = m * MINUTE, al2 = hro2 && alAround(hro2, m), al1 = al2 == null && hro ? alAround(hro, m) : null, own = kpAt(k, t), mk = own === null ? mecKp(t) : null;
      const x = rows.length ? window.NowRules.kpPast(t, own, mk, rows) : { kp: own ?? mk ?? 2, from: own !== null ? "OMNI2" : mk !== null ? "MEC" : "assumed" };
      const out = { al: al2 ?? al1 ?? null, kp: x.kp, from: al2 != null ? "HRO2" : al1 != null ? "HRO" : null, kpFrom: x.from };
      last = { m, out };
      return out;
    };
  }
  /** ovalInput's rows for the whole timeline: OMNI2's Kp for the blocks it touches and two hours either side (an hourly row
   *  is stamped HH:30 and sent only when its whole hour is asked for), and OMNI's one-minute AL_INDEX, HRO2's and HRO's,
   *  with half an hour more at each end. The present has NOAA's Kp (hso-now.js) and no AL. `heard`: told of each of the three as it comes; `had`: those in
   *  hand already, which are not asked for again unless they are short. */
  async function auroralDriver(heard = () => {}, had = {}) {
    if (NOW) {
      await within(trackView("Kp (NOAA SWPC)", window.HSO_NOW.kp()), null);
      return { now: window.HSO_NOW.kpNow() };                // from what has come by now, also if one of its two files has not
    }
    const end = T0 + SPAN * 1000, block = (ms, d) => (Math.floor(ms / KP_BLOCK) + d) * KP_BLOCK;
    const as = (key, ask) => (had[key] && !had[key].short ? Promise.resolve(had[key]) : opening(ask, "cda", "later").then(key === "k" ? (v) => v : alMinutes).then((v) => { heard({ [key]: v }); return v; }, () => had[key] || null));
    const index = (key, id) => as(key, (P) => hapi(id, ["AL_INDEX"], (minuteOf(T0) - 30) * MINUTE, (minuteOf(end) + 30) * MINUTE, true, undefined, P));
    const [k, hro2, hro] = await Promise.all([as("k", (P) => hapi("OMNI2_H0_MRG1HR", ["KP1800"], block(T0, 0) - 7200e3, block(end, 1) + 7200e3, true, undefined, P)),
                                              index("hro2", "OMNI_HRO2_1MIN"), index("hro", "OMNI_HRO_1MIN")]);
    // none of the three has a value: "no data" on the data list where all of them answered, else "failed" (it was ticked as loaded, and the view says that it has none)
    const none = !(k && k.cols.length && k.cols[0].some(c => c >= 0 && c < 99)) && !(hro2 && hro2.size) && !(hro && hro.size);
    if (none && !(k && hro2 && hro)) throw new Error("no Kp or AL: CDAWeb did not answer");
    return { k, hro2, hro, short: lacks([k, hro2, hro]) || !k || ((!hro2 || !hro) && !(hro2 && hro2.size) && !(hro && hro.size)), empty: none };   // (one of the two is missing, and was refused: "incomplete")
  }
  /** The stars of assets/data/hso/stars.bin (in GSE at the demo's moment) in GSE at this one: J2000 between the two. null where these are no stars. */
  function starsAt(buf) {
    if (!buf || !buf.byteLength || buf.byteLength % 10) return null;
    const demoMs = Date.UTC(2015, 9, 16, 13, 7, 2), R = mul(j2000ToGSEApprox(AT), T_(j2000ToGSEApprox(demoMs)));
    const sv = new DataView(buf), out = new DataView(new ArrayBuffer(buf.byteLength));
    for (let o = 0; o < buf.byteLength; o += 10) {
      const v = [sv.getInt16(o, true) / 32767, sv.getInt16(o + 2, true) / 32767, sv.getInt16(o + 4, true) / 32767], u = app(R, v);
      if (Math.abs(Math.hypot(...v) - 1) > 0.01) return null;   // (a direction has length 1; a page sent in the file's place has not)
      for (let c = 0; c < 3; c++) out.setInt16(o + c * 2, Math.round(Math.max(-1, Math.min(1, u[c])) * 32767), true);
      for (let c = 6; c < 10; c++) out.setUint8(o + c, sv.getUint8(o + c));
    }
    return out.buffer;
  }
  async function scene() {
    // The all-sky stations by UTC day. The listings of the day loaded are asked for now, and the view is told as they come.
    // The scene does not wait for them (it did, and with UCalgary silent the page opened over a minute late).
    // The list of their sites is a file of the page's own. Without it there are no stations, and the view says so.
    let stations = stationDays([], () => {}), sites = "loading";
    const SITES_TASK = "Sky cameras (list)";
    const askSites = () => {
    const siteList = ownFile("assets/data/live/asi-sites.json", (r) => r.json().then(x => (Array.isArray(x) && x.length && x.every(s => s && typeof s.code === "string" && isFinite(s.lat) && isFinite(s.lon) && Array.isArray(s.cams)) ? x : null)));
    const stationsP = siteList.then((table) => {
      if (!table) throw new Error("the list of sky cameras did not load");
      // an address that opens the LEO view, and the present: the lists of its sky pictures come first (they came last, and the first picture 8 s after the view)
      if ((GLOBE_FIRST || /rung=leo/.test(location.hash)) && window.LeoSkyData) {
        const ym = new Date(AT).toISOString().slice(0, 7).replace("-", "");
        for (const net of ["themis", "trexRGB", "smile"]) if (table.some(s => s.cams.some(c => c[0] === net && ym >= c[1] && ym <= c[2]))) window.LeoSkyData.montageList(net, AT);
      }
      const st = stationDays(table, () => {
        const was = tasks.get(KEO_TASK), d = st.held(AT);    // it came at a later try, or was posted since
        if (was === "error" ? Object.values(d.listed).some(Boolean) : was === "none" && d.list.some(s => Object.keys(s.keo).length)) { tasks.set(KEO_TASK, "ok"); emit(); }
        window.dispatchEvent(new Event("hso-stations"));
      });
      stations = st; sites = "";
      window.dispatchEvent(new Event("hso-stations"));
      return st;
    });
    trackView(KEO_TASK, stationsP.then(st => st.first(AT))).catch(async () => {
      if (await siteList) return;
      sites = "failed"; tasks.delete(KEO_TASK);                // (it was never asked for)
      ofView.add(SITES_TASK); tasks.set(SITES_TASK, "error"); taskSeq.set(SITES_TASK, ++taskN); emit();
      window.dispatchEvent(new Event("hso-stations")); look();
    });
    return siteList;
    };
    const siteList = askSites();
    // the stars: the demo's list is in GSE at its own moment; turned back to J2000 and on to GSE at this one
    const starsP = ownFile("assets/data/hso/stars.bin", (r) => r.arrayBuffer()).then(starsAt);
    // Asked in the order the view needs them: the wind, Kp and AL, MMS, the other craft, those near the Sun. What is in hand of the craft, and what each
    // answer adds to it: until the view is up they are only gathered.
    const have = { mms: null, soon: null, craft: {}, sun: {} };   // (soon: MMS while the rest of it is awaited, see mecNow)
    const mmsHeld = () => (have.soon && (!have.mms || have.mms[0].lost) ? have.soon : have.mms);
    let put = null;                                         // set once the view is up: the scene again from what is in hand
    const joins = (part, p, take) => { WAITS[part]++; return p.then(take, () => {}).then(() => { WAITS[part]--; if (put) put(); look(); }); };
    askWind().then(() => look());
    let kpRows = null;                                      // MEC's own rows, whose Kp stands in where OMNI2 has none (also where the positions are SSCWeb's)
    const askKp = () => joins("kp", askDriver(), (d) => { Object.assign(DRIVER, d); });
    let hand = () => {};                                    // SSCWeb's positions drawn: MEC's are awaited ("better"). A part of MEC's drawn: positions are ("mms")
    const askMMS = (part = "mms") => {
      WAITS[part]++;
      if (part === "mms") hand = (to) => { WAITS[part]--; part = to; WAITS[part]++; };
      const p = mec().then((got) => { have.mms = got; }, () => {}).then(() => { WAITS[part]--; hand = () => {}; have.soon = null; if (put) put(); look(); });
      if (mec1P) { WAITS.mec++; mec1P.then((r) => { WAITS.mec--; if (r.n) kpRows = r; if (put) put(); }); }
      return p;
    };
    mecSoon = () => { if (!mecNow) return; have.soon = mecNow; hand(mecNow[0].computed ? "better" : "mms"); if (put) put(); };
    mecSoon();
    const kpP = askKp(), mmsP = GLOBE_FIRST ? null : askMMS();
    // the last days, which no archive's Kp has reached: NOAA's own list
    const NOAA_KP = "Kp (NOAA SWPC)", noaa = { rows: null, waits: false, lost: () => !noaa.waits && !noaa.rows && failed(NOAA_KP) };
    const askNOAA = () => {
      noaa.waits = true;
      joins("kp", trackView(NOAA_KP, get("https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json", undefined, 12e3).then(r => { if (!r.ok) throw new Error(`NOAA SWPC: HTTP ${r.status}`); return r.json(); }).then((list) => {
        const rows = window.NowRules.kpRows(list);
        if (!rows.length) throw new Error("NOAA SWPC gave no Kp");
        return rows;
      })).finally(() => { noaa.waits = false; }), (rows) => { noaa.rows = rows; });
    };
    if (!NOW && window.NowRules && AT >= Date.now() - (window.NowRules.KP_DAYS + 1) * 864e5) askNOAA();
    const FLEETS = {
      "Fleet: THEMIS, SDO, Van Allen Probes, Arase, TRACERS": (P) => sscBest(["themisa", "themisd", "themise", "sdo", "rbspa", "rbspb",
        ...(AT >= Date.UTC(2017, 0, 1) ? ["arase"] : []), ...(AT >= Date.UTC(2025, 6, 23) ? ["tracers1", "tracers2"] : [])], AT - 13 * 3600e3, AT + 13 * 3600e3, P),
      // the Moon and ARTEMIS to 31 h ahead: ARTEMIS's loop is drawn over the 30 h from the moment, about the Moon
      "Fleet: the Moon and ARTEMIS": (P) => sscBest(["moon", ...(AT >= Date.UTC(2011, 6, 1) ? ["artemisp1", "artemisp2"] : [])], AT - 13 * 3600e3, AT + 31 * 3600e3, P),
      "Fleet: Cluster": (P) => ssc(["cluster1", "cluster2", "cluster3", "cluster4"], AT - 27 * 3600e3, AT + 27 * 3600e3, P),
      "Fleet: Geotail and the L1 monitors": (P) => ssc(["geotail", "ace", "dscovr", "wind", ...(AT >= SOLAR1_SINCE ? ["solar1"] : []), ...(AT >= IMAP_SINCE ? ["imap"] : [])], AT - 62 * 3600e3, AT + 62 * 3600e3, P),
    };
    const askFleets = (which = () => true) => Object.keys(FLEETS).filter(which).map(k => trackView(k, opening((P) => FLEETS[k](P), "ssc")));
    // GOES one by one, for SSCWeb refuses a list with a craft in it that it does not know; asked once it has answered something
    const GOES_SINCE = { goes16: Date.UTC(2017, 0, 1), goes17: Date.UTC(2018, 2, 1), goes18: Date.UTC(2022, 2, 1), goes19: Date.UTC(2024, 5, 1) }, GOES_TASK = "Fleet: GOES-16 to 19";
    const goesOf = new Set();                               // those it has answered for, be it with a refusal (HTTP 4xx, but for "too many requests")
    const askGoes = (after) => {
      after.catch(() => {});
      const each = Object.keys(GOES_SINCE).filter(id => AT >= GOES_SINCE[id] && !goesOf.has(id)).map(id => after.then(() => opening((P) => ssc([id], AT - 13 * 3600e3, AT + 13 * 3600e3, P), "ssc"))
        .then((d) => { goesOf.add(id); return d; }, (e) => { if (!/HTTP 4(?!29)\d\d/.test(e && e.message)) throw e; goesOf.add(id); trackView(`${id.replace("goes", "GOES-")} position (SSCWeb)`, Promise.resolve({ empty: true })); return {}; }));
      if (each.length) trackView(GOES_TASK, Promise.allSettled(each).then((xs) => {
        const bad = xs.filter(x => x.status === "rejected");
        if (bad.length === xs.length) throw bad[0].reason;
        return bad.length ? { short: true } : {};
      })).catch(() => {});
      return each;
    };
    const craft = (p) => joins("craft", p, (d) => { Object.assign(have.craft, d); }), askCraft = () => { const fleetsP = askFleets(); return [...fleetsP, ...askGoes(Promise.any(fleetsP))].map(craft); };
    let craftDue = !GLOBE_FIRST;                            // whether the craft have been asked for
    const craftP = craftDue ? askCraft() : [];
    // STEREO-A on the Sun rung: CDAWeb's hourly heliocentric position (COHOWeb's HELIO1HR: distance and Solar Ecliptic
    // latitude and longitude, of date; predicted ahead of the archive, to 2027-01 as of 2026-11-17). JPL Horizons, which
    // Helios asks, sends no CORS header, so a page cannot read it.
    const sunTask = (name) => `${name} position (CDAWeb HELIO1HR)`;
    const near = (name, id, h) => trackView(sunTask(name), opening((P) => hapi(`${id}_HELIO1HR_POSITION`, ["RAD_AU", "SE_LAT", "SE_LON"], AT - h * 3600e3, AT + h * 3600e3, undefined, undefined, P), "cda", "later"));
    const SUN = { sta: () => near("STEREO-A", "STA", 2) };
    // STEREO-B the same way, while it flew (launch 2006-10-26; contact lost 2014-10-01): its COR1 and COR2 discs hang
    // on its own line of sight, so they need where it was.
    if (AT >= Date.UTC(2006, 9, 26) && AT <= Date.UTC(2014, 9, 1)) SUN.stb = () => near("STEREO-B", "STB", 2);
    // Parker Solar Probe the same way (PSP_HELIO1HR_POSITION, predicted to 2029-01 as of 2026-11-27): ±50 hours, for the
    // position at the moment and the velocity its osculating orbit needs (pspOrbit)
    // Solar Orbiter the same way (SOLO_HELIO1HR_POSITION), from its launch
    if (AT >= SOLO_LAUNCH) SUN.solo = () => near("Solar Orbiter", "SOLO", 50);
    if (AT >= PSP_LAUNCH) SUN.psp = () => near("Parker Solar Probe", "PSP", 50);
    const SUN_NAME = { sta: "STEREO-A", stb: "STEREO-B", solo: "Solar Orbiter", psp: "Parker Solar Probe" };
    const sunGone = (k) => failed(sunTask(SUN_NAME[k])) && !solar.fleet.some(f => f.name === (k === "psp" ? "Parker SP" : SUN_NAME[k]));   // (not drawn, and not for want of data)
    const sunCraft = (which = () => true) => Object.keys(SUN).filter(which).map(k => joins("sun", SUN[k](), (r) => { have.sun[k] = r; }));
    // ── what failed is asked for once more: by the page itself, one time for each, AGAIN after it failed; and whenever the visitor asks (S.askAgain, "Ask again" on
    // the view). What came is not asked for, nor what the archive said it has no data of. Not while the page is hidden: then when it is looked at again. ──
    const AGAIN = 60e3, second = new Set();                 // second: what has had its second round
    let round = 0, wish = false;                            // wish: asked again while MMS was still being asked for: once more, should it not come
    function lost() {
      const out = Object.keys(FLEETS).filter(failed), mms = have.mms || [];
      if (!NOW && !WAITS.wind && failed(WIND_TASK)) out.push("wind");
      if (!NOW && !WAITS.kp && ["k", "hro2", "hro"].some(k => !DRIVER[k] || DRIVER[k].short)) out.push("kp");
      if (!NOW && noaa.lost()) out.push(NOAA_KP);
      if (AT >= MMS_SINCE && !WAITS.mms && !WAITS.better && (mms.some(x => x && x.lost) || failed(MEC1) || failed(MEC234))) out.push("mms");
      if (failed(GOES_TASK)) out.push(GOES_TASK);
      out.push(...Object.keys(SUN).filter(k => failed(sunTask(SUN_NAME[k]))));
      if (sites === "failed") out.push("sites");
      return out;
    }
    function ask(which) {
      const has = (k) => which.includes(k), fleets = askFleets(has);
      which.forEach(k => second.add(k)); patience = STALLED; trust();
      if (has("wind")) askWind(true).then(() => look());
      if (has("mms")) { mecP = null; askMMS(have.mms && !have.mms.some(x => x && x.lost) ? "better" : "mms"); }   // ("better": SSCWeb's stand in for MEC's, and nothing is missing)
      if (has("kp")) { driverP = null; askKp(); }
      if (has(NOAA_KP)) askNOAA();
      fleets.forEach(craft);
      if (has(GOES_TASK)) askGoes(fleets.length ? Promise.any(fleets) : Promise.resolve()).forEach(craft);
      sunCraft(has);
      if (has("sites")) { sites = "loading"; tasks.delete(SITES_TASK); askSites(); }
      if (put) put();
    }
    function look() {                                       // (a moment later: the data list is brought up to date after the answer itself)
      setTimeout(() => { if (wish && !WAITS.mms && !WAITS.better) { wish = false; if (lost().includes("mms")) ask(["mms"]); } if (round) return; if (lost().some(k => !second.has(k))) round = setTimeout(again, AGAIN); else if (NOW && ofSSC().length) round = setTimeout(back, ASK_BACK); }, 0);
    }
    /** f now, or once the page is looked at again: true where it is hidden. */
    const hidden = (f) => { if (document.visibilityState !== "hidden") return false; document.addEventListener("visibilitychange", f, { once: true }); return true; };
    function again() { if (!hidden(again)) { round = 0; ask(lost().filter(k => !second.has(k))); } }
    // The present stays open for hours. Where SSCWeb sent nothing in both rounds it is asked one small thing every ASK_BACK, and once it answers, for the craft again.
    const ASK_BACK = 600e3, ofSSC = () => lost().filter(k => k === "mms" || k === GOES_TASK || k in FLEETS);
    function back() {
      if (hidden(back)) return;
      opening((P) => ssc(["moon"], AT, AT + 3600e3, P), "ssc").then(() => { round = 0; ask(ofSSC()); }, () => { round = 0; look(); });
    }
    const [stars] = await Promise.all([Promise.race([starsP, openBy.then(() => null)]), Promise.race([siteList, openBy]), GLOBE_FIRST ? null : byThen(Promise.all([windFirst, kpP, mmsP, ...craftP, ...sunCraft()]))]);
    if (GLOBE_FIRST) {
      craftWanted.then(() => { craftDue = true; askMMS(); askCraft(); sunCraft(); if (put) put(); });
      const other = (e) => { if (e.detail !== "leo") wantCraft(); };
      window.addEventListener("hso-rung", other); window.addEventListener("hso-pass", other); window.addEventListener("hso-craft", () => wantCraft());
      window.addEventListener("hso-ready", () => {
        const since = Date.now(), watch = () => {              // complete: NOAA's files have come or failed, and no camera's picture is on its way
          const sc = window.HSO_STAGE && window.HSO_STAGE.scene, st = window.HSO_NOW.state, sky = sc && sc.auroraInfo && sc.auroraInfo();
          const whole = Object.values(st).every(x => x.fetched || x.fails) && !(sky && sky.coming && (sky.coming.n || sky.coming.lists === "wait")) && Date.now() - since > 4e3;
          if (whole || Date.now() - since > 15e3) wantCraft(); else setTimeout(watch, 500);
        };
        watch();
      }, { once: true });
    } else if (!have.mms && (heard.cda || heard.ssc)) await inTime(mmsP, heard.cda ? FRAME_BY : 500);
    // MMS2–4's orbits beyond the hours of the formation: asked for once their orbits are drawn apart from MMS1's, the same request as for those hours. (Before a
    // part of an orbit is asked for, the view draws it as far as the positions go. SSCWeb's come whole.)
    const orbits = {}, ORBITS = "MMS2–4 orbits (MEC)";       // probe → [the rows before KEEP, those after it]
    let orbitsAsked = 0;
    function askOrbits() {
      const x = mmsHeld();
      if (NOW || orbitsAsked > 1 || tasks.get(ORBITS) === "loading" || WAITS.mms || !x || x[0].computed || x[0].noMMS) return;
      const which = [2, 3, 4].filter(n => !orbits[n] && x[n - 1] && x[n - 1].n);
      if (!which.length) return;
      orbitsAsked++;
      const k0 = T0 + KEEP[0] * 1000, k1 = T0 + KEEP[1] * 1000, piece = (n, a, b) => opening((P) => hapi(`MMS${n}_MEC_SRVY_L2_EPHT89D`, [`mms${n}_mec_r_gse`], a, b, undefined, undefined, { ...P, there: true })).then(r => (r.n ? placed(whole(r, 3), [0, 1, 2]) : r));
      const got = which.map(n => Promise.all([piece(n, AT - 43 * 3600e3, k0), piece(n, k1, AT + 43 * 3600e3)]).then((r) => { orbits[n] = r; if (put) put(); return r; }));
      trackView(ORBITS, Promise.all(got).then(rs => ({ empty: rs.every(r => r.every(x => !x.n)), short: rs.some(r => lacks(r)) }))).catch(() => { setTimeout(() => { if (put) put(); }, AGAIN); });
    }
    /** Rows of km in several pieces as one list in R_E, 59 s apart or more. */
    function rowsOf(pieces) {
      const t = [], p = [];
      for (const o of pieces) for (let i = 0; o && i < o.n; i++) if (!(t.length && o.t[i] - t[t.length - 1] < 59)) { t.push(o.t[i]); p.push(o.cols[0][i] / RE_KM, o.cols[1][i] / RE_KM, o.cols[2][i] / RE_KM); }
      return { t: Float64Array.from(t), p: Float64Array.from(p) };
    }
    // The craft of the scene from the positions in hand.
    const craftOf = (m1, others, fleetData) => {
    // MMS1's track every 4 minutes over ±43 h, one period of it drawn; MMS2–4 beside it in km
    const T = [], P = [];
    for (let i = 0; i < m1.n; i++) {
      if (m1.noMMS) break;
      if (T.length && m1.t[i] - T[T.length - 1] < 239) continue;
      T.push(+m1.t[i].toFixed(1)); P.push(r3([m1.cols[0][i], m1.cols[1][i], m1.cols[2][i]].map(x => x / RE_KM)));
    }
    const formT = [], rel = { 2: [], 3: [], 4: [] };
    const o1 = { t: Array.from(m1.t), p: Array.from({ length: m1.n }, (_, i) => [m1.cols[0][i], m1.cols[1][i], m1.cols[2][i]]) };
    const op = others.map(o => (o && o.n ? { t: Array.from(o.t), p: Array.from({ length: o.n }, (_, i) => [o.cols[0][i], o.cols[1][i], o.cols[2][i]]) } : null));
    const about = (o, t) => o && o.t.some(x => x <= t && x >= t - 90) && o.t.some(x => x >= t && x <= t + 90);   // a row within 90 s on either side
    for (const t of T) {
      if (t < KEEP[0] || t > KEEP[1] || ![o1, ...op].every(o => about(o, t))) continue;   // (all four at t itself, or no formation)
      const p1 = posAt(o1, t);
      formT.push(t);
      op.forEach((o, k) => { const p = posAt(o, t); rel[k + 2].push(r3([0, 1, 2].map(c => p[c] - p1[c]), 2)); });
    }
    // Each of the four's own rows, a minute apart and unrounded: the marks and the orbits are drawn from the one curve through them (hsoview.js). Until 2026-12-29
    // MMS's orbit was the rows every 4 minutes rounded to 0.001 R_E, and its mark was on others: 40 times zoomed in, the mark stood beside the line.
    const rows = {};
    if (!m1.noMMS) [m1, ...others].forEach((o, k) => { const r = rowsOf([orbits[k + 1] && orbits[k + 1][0], o, orbits[k + 1] && orbits[k + 1][1]]); if (r.t.length > 1) rows[k + 1] = r; });
    // THEMIS and the SSCWeb fleet as the demo's scene carries them
    const th = [], missing = [];                            // missing: asked of SSCWeb, but no position for the present
    for (const [id, L] of [["themisa", "A"], ["themisd", "D"], ["themise", "E"]]) {
      const o = fleetData[id];
      if (!stands(o)) { if (NOW) missing.push(`THEMIS-${L}`); continue; }
      th.push({ id: L, pos: r3(posAt(o, HALF)), track: thin(o, HALF - 12 * 3600, HALF + 12 * 3600, 150), path: pathOf(o, HALF - 12 * 3600, HALF + 12 * 3600), timeline: timeline(o), predicted: o.predicted });
    }
    const FLEET = [["moon", "Moon", "moon", 0], ["artemisp1", "ARTEMIS-P1", "artemis", 150], ["artemisp2", "ARTEMIS-P2", "artemis", 150],
                   ["ace", "ACE", "l1", 0], ["dscovr", "DSCOVR", "l1", 0], ["wind", "Wind", "l1", 0], ["sdo", "SDO", "sdo", 130],
                   ["cluster1", "Cluster-1", "cluster", 240], ["cluster2", "Cluster-2", "cluster", 240], ["cluster3", "Cluster-3", "cluster", 240],
                   ["cluster4", "Cluster-4", "cluster", 240], ["rbspa", "RBSP-A", "rbsp", 114], ["rbspb", "RBSP-B", "rbsp", 114], ["geotail", "Geotail", "geotail", 209],
                   ["goes16", "GOES-16", "goes", 97], ["goes17", "GOES-17", "goes", 97], ["goes18", "GOES-18", "goes", 97], ["goes19", "GOES-19", "goes", 97],
                   ["arase", "Arase", "arase", 114], ["tracers1", "TRACERS-1", "tracers", 30], ["tracers2", "TRACERS-2", "tracers", 30],
                   ...(AT >= SOLAR1_SINCE ? [["solar1", "SOLAR-1", "l1", 0]] : []), ...(AT >= IMAP_SINCE ? [["imap", "IMAP", "l1", 0]] : [])];
    const span_ = { artemis: 13, sdo: 12, cluster: 27, rbsp: 4.5, geotail: 62, arase: 4.8, tracers: 0.8 };
    // Helios's FleetClient `until`: craft that have stopped flying are not drawn past their last science, whatever
    // SSCWeb's ephemeris still holds. Cluster's FGM stops 2024-09 on all four as the quartet is deorbited; the Van Allen
    // Probes were switched off in October 2019; Geotail ended on 2022-11-28.
    // Cluster-2 (Salsa) reentered on 2024-09-08 at 18:47 UTC (ESA); SSCWeb's file for it runs on to 2024-09-30.
    const FLEET_UNTIL = { cluster1: Date.UTC(2024, 9, 1), cluster2: Date.UTC(2024, 8, 8, 18, 47), cluster3: Date.UTC(2024, 9, 1), cluster4: Date.UTC(2024, 9, 1),
                          rbspa: Date.UTC(2019, 10, 1), rbspb: Date.UTC(2019, 10, 1), geotail: Date.UTC(2022, 11, 1) };
    const fleet = [];
    for (const [id, name, cat, m] of FLEET) {
      if (FLEET_UNTIL[id] && AT >= FLEET_UNTIL[id]) continue;
      const o = fleetData[id];
      if (!stands(o)) {
        if (NOW && cat !== "moon") missing.push(name);           // (at the present every craft in the list is asked for)
        continue;
      }
      const pos = posAt(o, HALF);
      const ring = !!m && !(cat === "goes" && fleet.some(f => f.cat === "goes")), long = (span_[cat] || 12) * 3600, path = pathOf(o, HALF - (ring ? long : 0), HALF + (ring ? long : 0));
      let loop = null, orbit = ring ? thin(o, HALF - (span_[cat] || 12) * 3600, HALF + (span_[cat] || 12) * 3600, m) : [];
      if (cat === "moon") orbit = lunarRing(pos, posAt(o, HALF - 12 * 3600), posAt(o, HALF + 12 * 3600));
      let anchor = null;
      const mo = fleetData.moon;
      if (cat === "artemis" && mo && stands(mo)) {
        // FleetClient.deDrift: 30 h from the moment (slid back where the ephemeris ends), each sample taken about the
        // Moon at its own time and set on the Moon at the moment loaded, so ~30 h at 60 R_E reads as a lunar orbit. (Not at the loop's start: slid back,
        // that can lie before the Moon's own timeline, and the view moves the loop on with the Moon from there)
        const end = Math.min(HALF + 30 * 3600, o.t[o.t.length - 1]), st = Math.max(o.t[0], end - 30 * 3600);
        const known = support(mo), idx = []; for (let i = 0; i < o.t.length; i++) if (o.t[i] >= st && o.t[i] <= end && known(o.t[i])) idx.push(i);
        const k = Math.max(1, Math.ceil(idx.length / m)), use = idx.filter((_, j) => j % k === 0);
        if (use.length > 1) {
          anchor = HALF;
          const m0 = posAt(mo, anchor);
          loop = pathOf(o, st, end, mo);
          orbit = use.map(i => { const mi = posAt(mo, o.t[i]); return r3([0, 1, 2].map(c => o.p[i][c] - mi[c] + m0[c])); });
        }
      }
      fleet.push({ id: name, cat, pos: r3(pos), orbit, anchor, path, loop, timeline: timeline(o), predicted: o.predicted });
    }
    return { mms: { t: T, p: P, loop: P.length ? loopOf(P) : [0, 0], rows, formation: { t: formT, rel }, ...(m1.noMMS ? { none: true } : {}) }, themis: th, fleet, missing };
    };
    // the frames every 5 minutes from MEC's quaternions, turned the way that lands the Sun on GSE +X and the ecliptic
    // pole on +Z (transposed()), and worked out here where MEC has no row at that second: the Earth turns on without MMS (it
    // turns 0.25° in a minute, and MEC's rows are 30 s apart; the ones worked out are within 0.01° of its turn)
    const framesOf = (m1) => {
    const own = !m1.computed, i0 = nearest(m1.t, HALF), q = (c, i) => rot(m1.cols[c][i], m1.cols[c + 1][i], m1.cols[c + 2][i], m1.cols[c + 3][i]);
    const M0 = q(5, i0), flip = transposed(M0, AT);
    const eciTo = (c, i) => (flip ? T_(q(c, i)) : q(c, i));
    const J2G = !own || rowAt(m1.t, HALF, 60) < 0 ? framesAt(AT).gse : eciTo(5, i0), frames = { t: [], geo: [], sm: [] };
    const [f0, f1] = NOW ? [HALF - 27 * 3600, HALF + 76 * 3600] : KEEP;   // the present's strip of time runs from a day back to NOAA's three-day forecast (js/now-globe.js)
    for (let t = f0; t <= f1; t += 300) {
      const i = own ? rowAt(m1.t, t, 1) : -1, F = i < 0 ? framesAt(T0 + t * 1000) : null, G = F ? F.gse : eciTo(5, i);   // (computed ones for this very second, not for the row beside it)
      frames.t.push(t);
      frames.geo.push(mul(G, T_(F ? F.geo : eciTo(9, i))).map(x => +x.toFixed(6)));
      frames.sm.push(mul(G, T_(F ? F.sm : eciTo(13, i))).map(x => +x.toFixed(6)));
    }
    return { J2G, frames };
    };
    const [m1, ...others] = mmsHeld() || framesOnly(AT - 43 * 3600e3, AT + 43 * 3600e3);
    let framed = m1;                                        // whose frames the scene has, and whose orbit the marker
    if (!m1.noMMS) Object.assign(ORBIT, orbitOf(m1));       // (context() has done it only where it was in by then)
    const { J2G, frames } = framesOf(m1);                   // (the planets' directions and the stars stay in this J2G when MEC's comes later: they differ by hundredths of a degree)
    // the planets in the sky and the inner solar system, in GSE's axes at the moment
    const AU_KM = 149597870.7, RE_AU = AU_KM / RE_KM, earth = planet("earth", AT);
    const planets = [["Mercury", "☿", "#9AA6B8"], ["Venus", "♀", "#E8C97A"], ["Mars", "♂", "#E07A55"]].map(([name, glyph, tint]) => {
      const p = planet(name.toLowerCase(), AT), g = [0, 1, 2].map(i => p[i] - earth[i]), d = Math.hypot(...g);
      return { name, glyph, tint, dir: r3(app(J2G, g.map(x => x / d)), 5), au: +d.toFixed(3) };
    });
    const helio = (name, ms) => app(J2G, planet(name, ms).map(x => x * RE_AU));
    const solar = { au_RE: RE_AU, fleet: [], planets: [["mercury", 87.97], ["venus", 224.70], ["earth", 365.256], ["mars", 686.98], ["jupiter", 4332.6]].map(([name, per]) => ({
      name: name[0].toUpperCase() + name.slice(1), pos: r3(helio(name, AT), 0), au: +(Math.hypot(...planet(name, AT))).toFixed(3),
      orbit: Array.from({ length: 181 }, (_, k) => r3(helio(name, AT + per * k / 180 * 864e5), 0)),
    })) };
    // Helios's heliocentric fleet (HelioFleetClient), as far as a page can reach it. MAVEN rides Mars, as Helios draws it
    // when Horizons does not answer (its 4.5-hour orbit is under a pixel at this scale), from its 2014-09-22 orbit insertion
    // until its 2025-12-06 loss of signal.
    const maven = [];
    if (AT >= Date.UTC(2014, 8, 22, 2, 24) && AT <= MAVEN_DRAWN_UNTIL) maven.push({ name: "MAVEN", pos: r3(helio("mars", AT), 0), au: +(Math.hypot(...planet("mars", AT))).toFixed(3), loop: [] });
    const heliocentric = () => {
    const out = maven.slice();
    for (const [name, sta] of [["STEREO-A", have.sun.sta], ["STEREO-B", have.sun.stb]]) {
      if (!sta || !sta.n) continue;
      let k = -1;
      for (let i = 0; i < sta.n; i++) if ([0, 1, 2].every(c => isFinite(sta.cols[c][i])) && (k < 0 || Math.abs(sta.t[i] - HALF) < Math.abs(sta.t[k] - HALF))) k = i;
      if (k < 0 || Math.abs(sta.t[k] - HALF) > 5400) continue;
      // Solar Ecliptic of date → the J2000 ecliptic (less the general precession in longitude, 5029.0966″ a century;
      // checked against Horizons' J2000 vector on 2026-01-20: 171.151° of date, 170.784° J2000) → J2000 equatorial
      const r = sta.cols[0][k], lat = sta.cols[1][k] * DEG, Tc = (AT - Date.UTC(2000, 0, 1, 12)) / 864e5 / 36525;
      const lon = (sta.cols[2][k] - 5029.0966 * Tc / 3600) * DEG, eps = 23.43928 * DEG;
      const x = r * Math.cos(lat) * Math.cos(lon), y = r * Math.cos(lat) * Math.sin(lon), z = r * Math.sin(lat);
      const eq = [x, Math.cos(eps) * y - Math.sin(eps) * z, Math.sin(eps) * y + Math.cos(eps) * z];
      out.push({ name, pos: r3(app(J2G, eq.map(v => v * RE_AU)), 0), au: +r.toFixed(3), loop: [] });
    }
    // Parker Solar Probe, and Solar Orbiter the same way: position and osculating orbit (a Venus or Earth flyby bends the
    // real orbit away from the drawn one within days of it)
    for (const [name, rows] of [["Parker SP", have.sun.psp], ["Solar Orbiter", have.sun.solo]]) {
      const x = pspOrbit(rows);
      if (!x) continue;
      const view = (ecl) => r3(app(J2G, eclToEq(ecl).map(v => v * RE_AU)), 0);   // J2000 ecliptic AU → GSE axes, R_E
      out.push({ name, pos: view(x.pos), au: +Math.hypot(...x.pos).toFixed(3), loop: x.loop.map(view) });
    }
    return out;
    };
    solar.fleet = heliocentric();
    const mecKp = (ms) => { const i = kpRows ? rowAt(kpRows.t, (ms - T0) / 1000, 5400) : -1, v = i < 0 ? NaN : kpRows.cols[3][i]; return isFinite(v) && v >= 0 && v <= 9 ? +v.toFixed(2) : null; };   // Kp 0 is a value, not a gap
    // The present's Kp is the one S holds, which hso-now.js (handOn) changes as NOAA's files come and grow old.
    // (`present`: what it is as the scene opens. Until this one the oval kept that for as long as the page stood open.)
    const now = NOW && (DRIVER.now || window.HSO_NOW.kpNow()), present = NOW && { al: null, kp: now ? +now.kp.toFixed(2) : 2, kpFrom: now ? "NOAA" : "assumed" };
    // The oval has NOAA's Kp of the minute asked for, observed or forecast, read as it is known (hso-now.js, kpAt), with whose it is; an assumed 2 where there is none.
    const presentOval = (ms) => {
      const N = window.HSO_NOW, k = N.kpAt ? N.kpAt(ms) : S.kpSrc === "NOAA" ? { kp: S.kp } : null;
      return { al: null, kp: k ? +k.kp.toFixed(2) : 2, from: null, kpFrom: k ? "NOAA" : "assumed", ...(k ? { kpWhat: k.what, kpSaid: k.src } : N.kpMissing ? { kpSaid: N.kpMissing(ms) } : {}) };
    };
    let oval = NOW ? presentOval : ovalInput(DRIVER, mecKp, noaa.rows);
    const ovalAt = (ms) => oval(ms), loaded = present || ovalAt(AT), first = craftOf(m1, others, have.craft);
    const S = {
      epoch: HALF, mms: first.mms, themis: first.themis, fleet: first.fleet, frames, planets, solar,
      /** The LEO view's stations of a UTC day (stationDays, stationsOfDay); "hso-stations" is dispatched when they change. */
      stationsOn: (ms) => stations.on(ms),
      stationsHeld: (ms) => stations.held(ms),               // the same, as far as they are known: it asks for nothing (js/zoomview.js)
      // the day loaded's, for the keogram window (js/hso.js): its listings as they are when it opens
      asiDay: dayStart(AT), get asi() { return stations.held(AT).list; }, get keoLists() { return stations.held(AT).keoLists; },
      /** What sizes the oval at a minute (ovalInput). kp, al and kpSrc are the moment loaded's, at the present those of now; T89 is traced with that Kp. */
      ovalAt, kp: loaded.kp, al: loaded.al, kpSrc: loaded.kpFrom, ...(NOW ? { kpSrcNow: now ? now.src : null, nowMissing: WAITS.craft || !craftDue ? [] : first.missing, windLacks: window.HSO_NOW.assumed } : {}),
      /** What the view still waits for (how many answers, by what they bring), and what was asked for and did not come, for its own words (hsoview.js). mms: no
       *  positions of MMS at all; part: MMS2–4's; craft: some of the others'; kp: whose Kp or AL; sun: a craft near the Sun; cameras: "loading" or "failed" while there is no list of their sites. */
      waits: WAITS,
      askOrbits,
      lacks: () => ({ mms: !WAITS.mms && !!mmsHeld() && !!mmsHeld()[0].lost, part: !WAITS.mms && !!mmsHeld() && mmsHeld().some(x => x && x.lost && !x.noMMS), craft: !WAITS.craft && [...tasks].some(([k, v]) => /^Fleet:/.test(k) && (v === "error" || v === "short")),
        kp: !WAITS.kp && (failed(KP_TASK) ? "OMNI" : noaa.lost() && "NOAA SWPC"), sun: !WAITS.sun && Object.keys(SUN).some(sunGone), cameras: sites, ...(NOW ? {} : { wind: windVerdict() }) }),
      /** Why there is no Kp: "wait" while OMNI2 or MEC is still asked, "error" where OMNI2 did not come or broke off, "noaa" where it has none and NOAA's
       *  own of the last days did not come, "none" where there is none. */
      kpWhy: () => { const own = DRIVER.k && !DRIVER.k.short; return WAITS.mec || noaa.waits || (WAITS.kp && !own) ? "wait" : !own ? "error" : noaa.lost() ? "noaa" : "none"; },
      askAgain: () => { for (const drop of hanging) drop(); setTimeout(() => { wish = WAITS.mms + WAITS.better > 0; ask(lost()); }, 0); },
      sources: NOW ? "Now: SSCWeb (predicted orbits), NOAA SWPC, JPL approximate planetary elements, Yale BSC" : "Live: MMS MEC and the positions of STEREO-A and Parker Solar Probe via CDAWeb HAPI, SSCWeb, JPL approximate planetary elements, Yale BSC",
    };
    if (!stars) S.starsLate = starsP;                      // they join the open view (hsoview.js, setStars)
    put = redraw = () => {
      const [x, ...rest] = mmsHeld() || [m1], c = craftOf(x, rest, have.craft);
      if (framed !== x) { framed = x; if (!x.noMMS) Object.assign(ORBIT, orbitOf(x)); if (!x.computed) S.frames = framesOf(x).frames; }
      Object.assign(S, { mms: c.mms, themis: c.themis, fleet: c.fleet }, NOW ? { nowMissing: WAITS.craft || !craftDue ? [] : c.missing } : {});
      solar.fleet = heliocentric();
      if (!NOW) {                                           // (the present's Kp is hso-now.js's, handOn)
        oval = ovalInput(DRIVER, mecKp, noaa.rows);
        const was = [S.kp, S.kpSrc].join(), at = oval(AT);
        Object.assign(S, { kp: at.kp, al: at.al, kpSrc: at.kpFrom });
        if ([S.kp, S.kpSrc].join() !== was) window.dispatchEvent(new Event("hso-kp"));
      }
      window.dispatchEvent(new Event("hso-fleet"));
    };
    return [S, stars];
  }

  // ───────────────────────── FPI burst distributions (DES and DIS), on demand ─────────────────────────
  // log10 s³/cm⁶ the 8-bit phase-space densities are stored over, per species; each record's accumulation; the span fetched
  const DIST = { des: { lo: -35, hi: -23, dt: 0.03, pad: 1 }, dis: { lo: -31, hi: -17, dt: 0.15, pad: 3 } };
  /** HAPI's binary format: each record an ASCII time (its length found from the first 'Z'), then little-endian doubles. */
  async function hapiBinary(id, params, a, b, nd) {
    await relay;
    const from = (t) => `${HAPI}/data?id=${encodeURIComponent(id)}&parameters=${params.join(",")}&time.min=${t}&time.max=${iso(b)}&format=binary`;
    const { u8 } = await allOf(records({ id, host: "CDAWeb", url: from(iso(a)), key: `${id}|${params}`, a, b, format: binary(8 * nd), follow: (ms) => from(isoMs(ms)),
                                         wait: 90000, first: true }));   // CDAWeb can take a minute to cut a fresh distribution file
    if (!u8) return [];
    const buf = u8.buffer.byteLength === u8.length ? u8.buffer : u8.slice().buffer;
    if (!u8.length || u8[0] === 123 || u8[0] === 44) return [];            // "{" or ",": a status, no records
    let tl = 0; while (tl < 40 && u8[tl] !== 90) tl++; tl++;                // through the "Z"
    const rec = tl + 8 * nd, out = [], dec = new TextDecoder();
    for (let o = 0; o + rec <= buf.byteLength; o += rec) {
      const ms = hapiTime(dec.decode(u8.subarray(o, o + tl)));
      if (ms < a || ms > b) continue;
      out.push({ t: sec(ms), v: new Float64Array(buf.slice(o + tl, o + rec)) });
    }
    return out;
  }
  const vdfStores = {};
  /** A probe's distributions as hso.js reads them (the demo's vdf-mmsN.bin layout), growing a block at a time:
   *  ensure(t) fetches the records within a second of t, with B (FGM, DMPA) and the electron bulk velocity (DBCS) at
   *  each, and the DBCS → GSE rotation from the probe's own MEC attitude, as Helios takes it. */
  function vdfStore(n, sp = "des") {
    if (vdfStores[`${n}${sp}`]) return vdfStores[`${n}${sp}`];
    const sc = `mms${n}`, P = DIST[sp], S = vdfStores[`${n}${sp}`] = {
      n, t: [], E: new Float32Array(0), PHI: new Float32Array(0), B: new Float32Array(0), V: new Float32Array(0), Q: new Float32Array(0),
      D: new Uint8Array(0), lo: P.lo, hi: P.hi, dt: P.dt, sp, dbcsToGSE: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], mecOK: false, spans: [], pending: null, live: true, enc2: true,
      covers(t) { return this.spans.some(([a, b]) => t >= a && t <= b); },
      ensure(t) {
        if (this.covers(t)) return Promise.resolve(true);
        if (this.pending) return this.pending.then(() => this.ensure(t));
        const a = T0 + (t - P.pad) * 1000, b = T0 + (t + P.pad) * 1000;
        this.pending = track(`MMS${n} ${sp === "dis" ? "ion" : "electron"} distributions ${new Date(T0 + t * 1000).toISOString().slice(11, 19)}`, Promise.all([
          hapiBinary(`MMS${n}_FPI_BRST_L2_${sp.toUpperCase()}-DIST`, [`${sc}_${sp}_dist_brst`, `${sc}_${sp}_phi_brst`, `${sc}_${sp}_energy_brst`], a, b, 16384 + 64),
          allOf(hapi(`MMS${n}_FPI_BRST_L2_${sp.toUpperCase()}-MOMS`, [`${sc}_${sp}_bulkv_dbcs_brst`], a - 100, b + 100, true)),
          allOf(hapi(`MMS${n}_FGM_BRST_L2@0`, [`${sc}_fgm_b_dmpa_brst_l2`], a - 100, b + 100, true)),
          this.mecOK ? null : allOf(hapi(`MMS${n}_MEC_SRVY_L2_EPHT89D`, [`${sc}_mec_quat_eci_to_dbcs`, `${sc}_mec_quat_eci_to_gse`], a - 60e3, b + 60e3, true)).catch(() => null),
        ])).then(([dist, mom, fgm, mecq]) => {
          if (mecq && mecq.n) {                              // DBCS → GSE = (ECI → GSE)(ECI → DBCS)ᵀ, turned as transposed() says
            const i = nearest(mecq.t, t), q = (c) => rot(mecq.cols[c][i], mecq.cols[c + 1][i], mecq.cols[c + 2][i], mecq.cols[c + 3][i]);
            const G0 = q(4), flip = transposed(G0, T0 + t * 1000);
            const G = flip ? T_(G0) : G0, Dm = flip ? T_(q(0)) : q(0), M = mul(G, T_(Dm));
            if (M.every(isFinite)) { this.dbcsToGSE = [M.slice(0, 3), M.slice(3, 6), M.slice(6, 9)]; this.mecOK = true; }
          }
          this.spans.push([t - P.pad, t + P.pad]);
          const have = new Set(this.t.map(x => x.toFixed(4))), add = dist.filter(d => !have.has(d.t.toFixed(4)));
          if (!add.length) return this.covers(t);
          const all = this.t.map((x, i) => ({ t: x, i, old: true })).concat(add.map((d, i) => ({ t: d.t, i, old: false }))).sort((p, q_) => p.t - q_.t);
          for (let i = 0; i < mom.n; i++) if ([0, 1, 2].every(c => mom.cols[c][i] === 0)) for (let c = 0; c < 3; c++) mom.cols[c][i] = NaN;   // a record without a moment (noMoment)
          const N = all.length, E = new Float32Array(N * 32), PHI = new Float32Array(N * 32), B = new Float32Array(N * 3), V = new Float32Array(N * 3), D = new Uint8Array(N * 16384);
          const span = P.hi - P.lo;
          all.forEach((r, k) => {
            if (r.old) {
              E.set(this.E.subarray(r.i * 32, r.i * 32 + 32), k * 32); PHI.set(this.PHI.subarray(r.i * 32, r.i * 32 + 32), k * 32);
              B.set(this.B.subarray(r.i * 3, r.i * 3 + 3), k * 3); V.set(this.V.subarray(r.i * 3, r.i * 3 + 3), k * 3);
              D.set(this.D.subarray(r.i * 16384, r.i * 16384 + 16384), k * 16384);
              return;
            }
            const d = add[r.i].v;
            for (let j = 0; j < 16384; j++) {
              const f = d[j];
              if (f === 0) D[k * 16384 + j] = 1;
              else if (f > 0 && f < 1e-10) D[k * 16384 + j] = Math.max(2, Math.min(255, Math.round(2 + (Math.log10(f) - P.lo) / span * 253)));
            }
            PHI.set(d.subarray(16384, 16416), k * 32); E.set(d.subarray(16416, 16448), k * 32);
            const vi = nearest(mom.t, r.t);                   // the moments share the distributions' records
            for (let c = 0; c < 3; c++) V[k * 3 + c] = mom.n && Math.abs(mom.t[vi] - r.t) < P.dt / 2 ? mom.cols[c][vi] : NaN;
            const s3 = [0, 0, 0]; let m = 0;                    // B over the record's accumulation
            for (let j = 0; j < fgm.n; j++) if (fgm.t[j] >= r.t && fgm.t[j] < r.t + P.dt) { for (let c = 0; c < 3; c++) s3[c] += fgm.cols[c][j]; m++; }
            for (let c = 0; c < 3; c++) B[k * 3 + c] = m ? s3[c] / m : NaN;
          });
          Object.assign(this, { t: all.map(r => r.t), E, PHI, B, V, Q: new Float32Array(N), D });
          return this.covers(t) && add.length > 0;
        }).finally(() => { this.pending = null; });
        return this.pending;
      },
    };
    return S;
  }

  // ───────────────────────── HPCA (Helios's HPCAFullSpan / HPCASpinAccumulator) ─────────────────────────
  const HPCA_E = [1.355, 1.5718, 1.8428, 2.2222, 2.6016, 3.0894, 3.6314, 4.2818, 5.0406, 5.962, 6.9918, 8.2384, 9.756, 11.49, 13.55, 15.989,
    18.862, 22.276, 26.233, 30.948, 36.531, 43.089, 50.785, 59.945, 70.677, 83.414, 98.373, 116.04, 136.85, 161.46, 190.46, 224.66, 264.98,
    312.57, 368.72, 434.95, 513.06, 605.2, 713.87, 842.05, 993.32, 1171.7, 1382.1, 1630.3, 1923.1, 2268.4, 2675.8, 3156.3, 3723.1, 4391.7,
    5180.4, 6110.7, 7208.1, 8502.6, 10030.0, 11831.0, 13955.0, 16461.0, 19418.0, 22905.0, 27018.0, 31870.0, 37593.0];   // eV/q (HAPI bins)
  const HPCA_SP = [["hpH", "hplus"], ["hpHepp", "heplusplus"], ["hpHep", "heplus"], ["hpO", "oplus"]];
  const HPCA_HALF = 4500;                                    // the spectra span ±75 min about the moment (Helios's 2.5 h cap)
  const CDAS = "https://cdaweb.gsfc.nasa.gov/WS/cdasr/1/dataviews/sp_phys/datasets";
  const cdasStamp = (ms) => iso(ms).replace(/[-:]/g, "").replace(/\.\d+/, "");
  /** One CDAS subset as a CDF (its variables gzip-compressed), read whole: the survey ION product is full resolution
   *  ([16 anodes × 63 energies] per 0.625-s sweep), 64 MB per species-hour as HAPI CSV, a few MB this way. */
  // the subset service answers 429 to a sixth request at once: four at a time, the rest in line
  const cdasGate = { n: 0, q: [] };
  async function gated(fn) {
    if (cdasGate.n >= 4) await new Promise(r => cdasGate.q.push(r));
    cdasGate.n++;
    try { return await fn(); } finally { cdasGate.n--; const next = cdasGate.q.shift(); if (next) next(); }
  }
  /** Whether a CDF (version 3, not compressed as a whole) is as long as its own header says; true of what has no such header. */
  function cdfEnds(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (u8.length < 28 || dv.getUint32(0) !== 0xcdf30001 || dv.getUint32(4) !== 0x0000ffff) return u8.length >= 28;
    const gdr = Number(dv.getBigUint64(20));                   // the global record; its end-of-file field is 36 bytes in
    return gdr + 44 <= u8.length && u8.length >= Number(dv.getBigUint64(gdr + 36));
  }
  /** (on: { start, answer } — told when the request leaves and when the service has answered it, for viaCDF's hedge) */
  async function cdas(id, vars, a, b, P = null, signal = undefined, on = null) {
    const url = `${CDAS}/${id}/data/${cdasStamp(a)},${cdasStamp(b)}/${vars.join(",")}?format=cdf`;
    // (the service says each file's length, and so does the file itself: one that is not that long is cut anew)
    let len = 0;
    if (noFiles.has(url)) return null;
    const u8 = await kept(url, () => wholeOf(id, () => slot(async () => {
      // no-store: the answer names a temporary file, so a copy of it in the browser's HTTP cache would point at nothing later
      const r = await gated(() => get(url, { headers: { Accept: "application/json" }, cache: "no-store", signal }, 120000, null, 4, on && on.start));
      if (on) on.answer();
      if (r.status === 404) return new Uint8Array(0);        // CDAS's "no data in the interval"
      if (!r.ok) throw new Error(`${id}: HTTP ${r.status}`);
      const j = await r.json(), f = j.FileDescription && j.FileDescription[0];
      if (!f) return new Uint8Array(0);                      // no data in the interval
      if (!/^https:\/\/cdaweb\.gsfc\.nasa\.gov\//.test(f.Name)) throw new Error(`${id}: a file outside CDAWeb`);
      len = +f.Length || 0;
      if (P) P.expect(len);                                    // CDAWeb says each subset's size: the bar knows its end
      const fr = await get(f.Name, { signal }, 120000, P && P.add);
      if (!fr.ok) throw new Error(`CDF ${fr.status}`);
      const body = await bodyOf(fr); bytes += body.length; emit();
      return body;
    }, true, false, url), (b2) => !b2.length || (b2.length >= len && cdfEnds(b2))), (b2) => b2.length > 8 && cdfEnds(b2));
    if (!u8.length && !NOW) noFiles.add(url);                // (asked again, it is not asked twice: a refusal then would unsay it)
    return u8 && u8.length > 8 ? cdfFile(null, true, P, u8) : null;
  }
  const noFiles = new Set();
  /** A CDAS subset in hapi()'s shape — { t (s after T0), cols, n }: the variables' elements as columns in the order
   *  asked, fill as NaN, the rows inside [a, b] — with `extra` support variables (FPI's energy table per record, which
   *  come in the same file) as { name: Float64Array[n × elems] }. Full float32 values, where HAPI's CSV prints six digits. */
  async function cdasRows(id, vars, a, b, extra = [], signal = undefined, on = null) {
    const cdf = await cdas(id, vars, a, b, null, signal, on), none = { t: new Float64Array(0), cols: [], n: 0, extra: {} };
    if (!cdf) return none;
    const epName = await cdf.epochOf(vars[0]);
    if (!epName) throw new Error(`${id}: no epoch`);
    const [ep, ...V] = await Promise.all([cdf.variable(epName), ...vars.map(v => cdf.variable(v))]);
    if (V.some(v => v.n !== ep.n)) throw new Error(`${id}: ragged variables`);
    const keepI = []; for (let i = 0; i < ep.n; i++) if (ep.data[i] >= a && ep.data[i] <= b) keepI.push(i);
    const n = keepI.length, cols = [];
    for (const v of V) for (let e = 0; e < v.elems; e++) {
      const c = new Float64Array(n), d = v.data, m = v.elems;
      for (let k = 0; k < n; k++) { const x = d[keepI[k] * m + e]; c[k] = Math.abs(x) >= 1e30 || !isFinite(x) ? NaN : x; }
      cols.push(c);
    }
    const ex = {};
    for (const name of extra) { const v = await cdf.variable(name).catch(() => null); if (v && v.n === ep.n) { const o = new Float64Array(n * v.elems); keepI.forEach((i, k) => o.set(v.data.subarray(i * v.elems, (i + 1) * v.elems), k * v.elems)); ex[name] = o; } }
    return { t: Float64Array.from(keepI, i => sec(ep.data[i])), cols, n, extra: ex };
  }
  /** The CDF subset where CDAWeb cuts one, HAPI's CSV where it does not. The subset service is quick for most years and
   *  slow for some (2024's burst products took it 15 s, and it can take many seconds to say "no data"): where it has
   *  not ANSWERED within HEDGE of the request leaving (the download and the reading after that are not its slowness),
   *  HAPI is asked as well and the first to settle the matter is used, the other cancelled. HAPI's values are its
   *  CSV's (FPI to three digits). `hapiFirst`: a moment the archive has barely reached — HAPI alone, which says "no
   *  data" in a tenth of a second. */
  async function viaCDF(id, vars, a, b, viaHAPI, extra, hapiFirst = false) {
    if (hapiFirst) return viaHAPI();
    const ac = new AbortController(), hc = new AbortController();
    let timer, begun, heard;
    const started = new Promise(res => { begun = res; }), answered = new Promise(res => { heard = res; });
    // { r } when the subset came (r.n = 0: its "no data"), null when it failed
    const cd = cdasRows(id, vars, a, b, extra, ac.signal, { start: begun, answer: heard }).then(r => ({ r }), (e) => { if (!ac.signal.aborted) console.warn("CDAS", id, e.message || e); return null; });
    const inTime = await Promise.race([answered.then(() => true), cd.then(() => true), started.then(() => new Promise(res => { timer = setTimeout(res, HEDGE, false); }))]);
    clearTimeout(timer);
    if (inTime) { const x = await cd; return x ? x.r : viaHAPI(); }
    let no = null, whole = false;                           // HAPI's refusal; whether the file has come, which lacks nothing
    const its = [], cut = (c) => { if (whole) letGo([c]); else its.push(c); };   // what is missing of HAPI's answer so far, piece by piece
    const hp = Promise.resolve().then(() => viaHAPI({ signal: hc.signal, cut })).then(r => ({ r }), (e) => { no = e; return null; });
    const win = await Promise.race([cd.then(x => x && { r: x.r, cdf: true }), hp]) || await Promise.all([cd, hp]).then(([x, y]) => (x ? { r: x.r, cdf: true } : y));
    if (!win) throw no;
    // HAPI's answer stayed short: the file, however slow, is waited for a while longer
    if (!win.cdf && win.r.short) { const x = await Promise.race([cd, sleep(SHORT_WAIT).then(() => null)]); if (x && x.r.n) { letGo(its); return x.r; } }
    if (win.cdf) { whole = true; hc.abort(); letGo(its); } else { ac.abort(); if (win.r.n) console.info(`${id}: from HAPI (the CDF subset was slow)`); }   // the loser is dropped
    return win.r;
  }
  const HEDGE = 3000, SHORT_WAIT = 30e3;
  /** The sky-mean differential energy flux per half-spin, eV/(cm² s sr eV): per sweep the mean over the anodes with a
   *  value (negatives as 0), × E; the mean of those over the sweeps of a half-spin, which closes where start_azimuth = 0.
   *  A column is stamped with its half-spin's first sweep; only half-spins starting in [a, b) are kept (chunks never
   *  overlap or leave a seam). */
  function hpcaSpin(ep, az, flux, a, b, rowMajor = false) {
    const nE = 63, out = { t: [], f: [] };
    let t0 = null, acc = new Float64Array(nE), accN = new Int32Array(nE), rows = 0;
    const close = () => {
      if (t0 !== null && rows > 0 && t0 >= a && t0 < b) out.f.push(Array.from(acc, (x, e) => (accN[e] ? x / accN[e] : NaN))), out.t.push(t0);
      acc = new Float64Array(nE); accN = new Int32Array(nE); rows = 0; t0 = null;
    };
    for (let r = 0; r < ep.n; r++) {
      const t = ep.data[r];
      if (!isFinite(t)) continue;
      if (az.data[r] === 0 || t0 === null) { close(); t0 = t; }
      for (let e = 0; e < nE; e++) {                    // the CDF's record is [63 E][16 anodes], energy-major (HAPI serves it anode-major)
        let sum = 0, cnt = 0;
        for (let an = 0; an < 16; an++) { const v = flux.data[rowMajor ? (r * 16 + an) * nE + e : (r * nE + e) * 16 + an]; if (isFinite(v) && Math.abs(v) < 1e20) { sum += Math.max(v, 0); cnt++; } }
        if (cnt) { acc[e] += sum / cnt * HPCA_E[e]; accN[e]++; }
      }
      rows++;
    }
    close();
    return out;
  }
  /** How long each of these records of HPCA's lasts [s]: half a spin, 10 s (CMAD §5.2.1), and in slow survey 70 s (§5.6.3, Table 5-14; CDAWeb has none after 2016-01-20). It is the spacing after it, or else before it, where that
   *  is one of them, for a spin is not 20 s to the millisecond. Six missing records of 10 s leave 70 s too. So a spacing is slow survey's where another one is beside it (70 or 80 s in its files), or where it is the last one: the window can end there
   *  (the Mac app's SpectrogramRecords). A record that stands alone is of the mode before it, or else of the one after it.
   *  From 2016-01-21 to April 2019 slow survey sent one every 30 and 40 s in turn, now and then after 10 or 50 s (the times of 1,096 L2 files of MMS2, read 2027-01-01; no document says so). The length is then 35 s: 50 s are no gap, 60 s are one.
   *  Two such spacings beside each other, also with one of 10 s between them, are that mode. One alone is two or three missing records of 10 s. */
  function halfSpins(t) {
    const turns = AT >= Date.UTC(2016, 0, 21) && AT < Date.UTC(2019, 4, 1), turn = (k) => t[k + 1] - t[k] > 28 && t[k + 1] - t[k] < 52, ten = (k) => is(k, 10, 0.2);
    const alternate = (i) => (turn(i) && (turn(i + 1) || turn(i - 1) || (ten(i + 1) && turn(i + 2)) || (ten(i - 1) && turn(i - 2)) || i === t.length - 2))
      || (turn(i - 1) && !ten(i) && (turn(i - 2) || (ten(i - 2) && turn(i - 3))));
    const is = (k, l, by = 0.05) => Math.abs(t[k + 1] - t[k] - l) <= by * l, long = (k) => is(k, 70, 0.2), slow = (k) => AT < Date.UTC(2016, 0, 21) && long(k) && (long(k - 1) || long(k + 1) || (k === t.length - 2 && is(k, 70)));
    const step = (k) => (is(k, 10) || (slow(k) && is(k, 70)) ? t[k + 1] - t[k] : slow(k) ? 70 : 0), own = Array.from(t, (_, i) => (turns && alternate(i) ? 35 : step(i) || step(i - 1)));
    let last = own.find(Boolean) || 10; return own.map(d => (last = d || last));
  }
  /** H⁺, He⁺⁺, He⁺ and O⁺ spectrograms over ±1 h of the moment: one CDAS request per UTC hour, padded 80 s each side
   *  so every half-spin is whole. */
  /** One species' spectrogram (key "hpH", "hpHepp", "hpHep" or "hpO") over ±1 h of the moment, in two hour-long
   *  requests from the moment's own edges, each padded 80 s so every half-spin is whole. */
  async function hpcaSpectra(n, P, only) {
    const sc = `mms${n}`, SP = HPCA_SP.filter(([k]) => k === only), parts = [];
    for (let h = AT - HPCA_HALF * 1000; h < AT + HPCA_HALF * 1000; h += 3600e3) parts.push(h);
    let gone = false;                                        // a part was refused: then what is empty is not the archive's word
    const vars = [`${sc}_hpca_start_azimuth`, ...SP.map(([, v]) => `${sc}_hpca_${v}_flux`)];
    const got = await Promise.all(parts.map(async (h) => {
      const end = Math.min(h + 3600e3, AT + HPCA_HALF * 1000);
      const cdf = await cdas(`MMS${n}_HPCA_SRVY_L2_ION`, vars, h - 80e3, end + 80e3, P).catch((e) => { gone = true; return lost(`MMS${n}_HPCA_SRVY_L2_ION`, h, end, e); });
      if (!cdf) return null;
      const [ep, az, rm, ...fl] = await Promise.all([cdf.variable("Epoch"), cdf.variable(vars[0]), cdf.rowMajor(), ...vars.slice(1).map(v => cdf.variable(v))]);
      return fl.map(f => hpcaSpin(ep, az, f, h, end, rm));
    }));
    const sets = {};
    SP.forEach(([key], k) => {
      const t = [], f = [];
      for (const g of got) if (g) { t.push(...g[k].t); f.push(...g[k].f); }
      const m = t.length, flux = new Float32Array(m * 63);
      f.forEach((row, i) => row.forEach((v, e) => { flux[i * 63 + e] = v >= 0 ? v : NaN; }));   // no counts, 0, is drawn white as before
      sets[key] = set({ t: [Float64Array.from(t, sec), 1], spec: [spec8(flux, m, 63, "hpca", true), 63], etab: [Float32Array.from(HPCA_E), 63], eidx: [new Uint8Array(m), 1] });
      sets[key].lasts = halfSpins(sets[key].t);
    });
    return { sets, empty: !got.some(Boolean), short: gone, note: gone ? "no answer" : "" };
  }
  /** HPCA's survey moments (MOMENTS): each species' density, bulk velocity (GSE) and scalar temperature. */
  async function hpcaMoments(n, P) {
    const sc = `mms${n}`, [a, b] = window_, order = ["hplus", "heplus", "heplusplus", "oplus"], P_ = [];
    for (const v of order) P_.push(`${sc}_hpca_${v}_number_density`, `${sc}_hpca_${v}_ion_bulk_velocity`, `${sc}_hpca_${v}_scalar_temperature`);
    const [r, mec] = await Promise.all([hapi(`MMS${n}_HPCA_SRVY_L2_MOMENTS`, P_, a, b, true, false, P),
      hapi(`MMS${n}_MEC_SRVY_L2_EPHT89D`, [`${sc}_mec_quat_eci_to_dbcs`, `${sc}_mec_quat_eci_to_gse`], AT - 90e3, AT + 90e3, true).catch(() => null)]);
    let M = null;                                            // DBCS → GSE = R_gse · R_dbcsᵀ, from the row nearest the moment
    if (mec && mec.n) {
      const i = nearest(mec.t, HALF), q = mec.cols.map(c => c[i]);
      if (q.length >= 8 && q.every(v => isFinite(v) && Math.abs(v) <= 1.5)) M = mul(rot(...q.slice(4, 8)), T_(rot(...q.slice(0, 4))));
    }
    const dts = []; for (let i = 1; i < r.n; i++) dts.push(r.t[i] - r.t[i - 1]); dts.sort((p, q) => p - q);
    const half = dts.length ? dts[dts.length >> 1] / 2 : 5;
    const pick = (j) => fillNaN(r.cols[j], 1e30), N = new Float32Array(r.n * 4), T = new Float32Array(r.n * 4), out = { t: [f64(Array.from(r.t, x => x + half)), 1] };
    HPCA_SP.forEach(([key, v], k) => {
      const j = order.indexOf(v) * 5, nn = pick(j), tt = pick(j + 4);          // n, V[3], T per species, in HAPI's order
      for (let i = 0; i < r.n; i++) { N[i * 4 + k] = nn[i] >= 0 ? nn[i] : NaN; T[i * 4 + k] = tt[i] >= 0 ? tt[i] : NaN; }
      const w = stack(r.cols, j + 1, 3).map(x => (Math.abs(x) < 1e30 ? x : NaN));
      if (M) for (let i = 0; i < r.n; i++) { const g = app(M, [w[i * 3], w[i * 3 + 1], w[i * 3 + 2]]); w[i * 3] = g[0]; w[i * 3 + 1] = g[1]; w[i * 3 + 2] = g[2]; }
      out[`v${key.slice(2)}`] = [w, 3];
    });
    out.n = [N, 4]; out.T = [T, 4];
    const sp = new Float32Array(r.n * 4);                    // |V| per species, Helios's bulk-speed panel
    HPCA_SP.forEach(([key], k) => { const v = out[`v${key.slice(2)}`][0]; for (let i = 0; i < r.n; i++) sp[i * 4 + k] = Math.hypot(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]); });
    out.speed = [sp, 4];
    return { sets: { hpm: set(out) }, empty: !r.n, short: r.short, frame: M ? "GSE" : "DBCS" };
  }

  // ───────────────────────── HPCA distributions (Helios's assembleHPCAFromHAPI + HPCAPitchAngle) ─────────────────────────
  // One half-spin of survey phase-space density from CDAWeb (16 sweeps = the 16 azimuth sectors, each 16 anodes × 63
  // energies), its azimuth table rebuilt from MEC's spin phase — φ = μ + ψ(t) + c₀ + s(sector) + h(anode) + o(energy),
  // the structure Helios measured on the SDC's ancillary to 0.02° — so nothing is asked of the rate-limited SDC.
  const HPCA_AZ = {
    sector: [0.0, 11.4445, 22.889, 34.3336, 45.7781, 57.2226, 68.6671, 80.1117, 91.5562, 103.0007, 114.4452, 125.8897, 137.3343, 148.7788, 160.2233, 171.6678],
    anodeHalf: [180, 180, 180, 180, 180, 180, 0, 0, 0, 0, 0, 0, 0, 0, 180, 180],
    energy: [0.0, 0.173, 0.3461, 0.5191, 0.6922, 0.8652, 1.0382, 1.2113, 1.3843, 1.5574, 1.7304, 1.9035, 2.0765, 2.2495, 2.4226, 2.5956,
      2.7687, 2.9417, 3.1147, 3.2878, 3.4608, 3.6339, 3.8069, 3.9799, 4.153, 4.326, 4.4991, 4.6721, 4.8452, 5.0182, 5.1912, 5.3643, 5.5373,
      5.7104, 5.8834, 6.0564, 6.2295, 6.4025, 6.5756, 6.7486, 6.9216, 7.0947, 7.2677, 7.4408, 7.6138, 7.7869, 7.9599, 8.1329, 8.306, 8.479,
      8.6521, 8.8251, 8.9981, 9.1712, 9.3453, 9.5215, 9.6998, 9.8809, 10.0651, 10.2532, 10.446, 10.6445, 10.8498],
    base: 354.56, rate: 18.3112, nominal: 18.31, mount: { 1: 140.63, 2: 140.63, 3: 140.69, 4: 140.52 },
    colat: [123.75, 101.25, 78.75, 56.25, 33.75, 11.25, 11.25, 33.75, 56.25, 78.75, 101.25, 123.75, 146.25, 168.75, 168.75, 146.25],
  };
  const HPCA_VAR = { H: "hplus", He: "heplus", O: "oplus" };
  /** The despun spin-plane frame's axes as GSE rows: x the Sun projected on the spin plane, z the spin axis. */
  function despunAxes(qb, qg) {
    const M = mul(rot(...qb), T_(rot(...qg))), z = [M[6], M[7], M[8]];
    let rx = [1 - z[0] * z[0], -z[0] * z[1], -z[0] * z[2]];
    const rm = Math.hypot(...rx);
    if (!(rm > 1e-6)) return null;
    rx = rx.map(v => v / rm);
    return [rx, [z[1] * rx[2] - z[2] * rx[1], z[2] * rx[0] - z[0] * rx[2], z[0] * rx[1] - z[1] * rx[0]], z];
  }
  /** ψ: the BCS x-axis' azimuth in the spin plane from the projected Sun (GSE x), degrees. */
  function sunPhase(qb, qg) {
    const Rb = rot(...qb), Rg = rot(...qg), M = mul(Rb, T_(Rg));          // GSE → BCS
    const z = [M[6], M[7], M[8]], xb = [M[0], M[1], M[2]];
    let rx = [1 - z[0] * z[0], -z[0] * z[1], -z[0] * z[2]];
    const rm = Math.hypot(...rx);
    if (!(rm > 1e-6)) return NaN;
    rx = rx.map(v => v / rm);
    const ry = [z[1] * rx[2] - z[2] * rx[1], z[2] * rx[0] - z[0] * rx[2], z[0] * rx[1] - z[1] * rx[0]];
    return Math.atan2(xb[0] * ry[0] + xb[1] * ry[1] + xb[2] * ry[2], xb[0] * rx[0] + xb[1] * rx[1] + xb[2] * rx[2]) / DEG;
  }
  const hpcaMemo = new Map();
  /** The half-spin nearest t (s after T0) for species "H", "He" or "O": { t0, psd, phi, bulk (DBCS ≈ the despun
   *  frame), b (GSE) } — or { error }. */
  function hpcaDist(n, sp, t) {
    const key = `${n}|${sp}|${Math.round(t * 10)}`;
    if (hpcaMemo.has(key)) return hpcaMemo.get(key);
    const sc = `mms${n}`, at = T0 + t * 1000;
    const p = track(`MMS${n} HPCA ${{ H: "H⁺", He: "He⁺", O: "O⁺" }[sp]} distribution ${new Date(at).toISOString().slice(11, 19)}`, (async () => {
      const r = await allOf(hapi(`MMS${n}_HPCA_SRVY_L2_ION`, [`${sc}_hpca_start_azimuth`, `${sc}_hpca_${HPCA_VAR[sp]}_phase_space_density`], at - 30e3, at + 30e3, true));
      if (!r.n) return { error: "No HPCA survey distribution within 30 s of this time." };
      // pyspedas's pick: the half-spin whose center (sector-0 sweep + 9.375 s) is nearest
      let i0 = -1, best = Infinity;
      for (let i = 0; i < r.n; i++) if (r.cols[0][i] === 0) { const d = Math.abs(r.t[i] + 9.375 - t); if (d < best) { best = d; i0 = i; } }
      if (i0 < 0 || best > 60 || i0 + 15 >= r.n) return { error: "No whole HPCA half-spin near this time." };
      const psd = new Float64Array(16 * 16 * 63).fill(NaN);
      for (let a = 0; a < 16; a++) {
        const i = i0 + a;
        if (r.cols[0][i] !== a || r.t[i] - r.t[i0] >= 12) return { error: "The half-spin's 16 sectors are not all there." };
        for (let k = 0; k < 16; k++) for (let e = 0; e < 63; e++) { const v = r.cols[1 + k * 63 + e][i]; if (isFinite(v) && v >= 0 && v < 1e20) psd[(a * 16 + k) * 63 + e] = v; }
      }
      const t0 = r.t[i0], ms0 = T0 + t0 * 1000;
      const [mec, mom, fg] = await Promise.all([
        allOf(hapi(`MMS${n}_MEC_SRVY_L2_EPHT89D`, [`${sc}_mec_quat_eci_to_bcs`, `${sc}_mec_quat_eci_to_gse`], ms0 - 210e3, ms0 + 210e3, true)),
        allOf(hapi(`MMS${n}_HPCA_SRVY_L2_MOMENTS`, [`${sc}_hpca_${HPCA_VAR[sp]}_ion_bulk_velocity`], ms0 - 30e3, ms0 + 40e3, true)).catch(() => null),
        allOf(hapi(`MMS${n}_FGM_SRVY_L2@0`, [`${sc}_fgm_b_gse_srvy_l2_clean`], ms0 - 2e3, ms0 + 12e3, true)).catch(() => null),
      ]);
      // the spin phase: MEC's 30-s samples unwrapped with the nominal rate, interpolated to the sector-0 sweep
      const ts = [], ps = [];
      let axes = null, best_ = Infinity;
      for (let i = 0; i < mec.n; i++) {
        const q = mec.cols.slice(0, 8).map(c => c[i]);
        if (!q.every(v => isFinite(v) && Math.abs(v) <= 1.5)) continue;
        const ph = sunPhase(q.slice(0, 4), q.slice(4, 8));
        if (isFinite(ph)) { ts.push(mec.t[i]); ps.push(ph); }
        if (Math.abs(mec.t[i] - t0) < best_) { best_ = Math.abs(mec.t[i] - t0); axes = despunAxes(q.slice(0, 4), q.slice(4, 8)); }
      }
      if (ts.length < 2) return { error: "No MEC attitude near this time for HPCA's spin phase." };
      const un = [ps[0]];
      for (let i = 1; i < ts.length; i++) {
        let d = (ps[i] - ps[i - 1]) % 360; if (d < 0) d += 360;
        un.push(un[i - 1] + d + 360 * Math.round((HPCA_AZ.nominal * (ts[i] - ts[i - 1]) - d) / 360));
      }
      let j = 1; while (j < ts.length - 1 && ts[j] < t0) j++;
      const psi = un[j - 1] + (un[j] - un[j - 1]) * (t0 - ts[j - 1]) / (ts[j] - ts[j - 1]);
      const rate = (un[un.length - 1] - un[0]) / (ts[ts.length - 1] - ts[0]), scale = rate > 5 && rate < 60 ? rate / HPCA_AZ.rate : 1;
      const phi = new Float64Array(16 * 16 * 63), base = (HPCA_AZ.mount[n] ?? 140.63) + psi;
      for (let a = 0; a < 16; a++) for (let k = 0; k < 16; k++) {
        const c = base + HPCA_AZ.base + HPCA_AZ.sector[a] * scale + HPCA_AZ.anodeHalf[k];
        for (let e = 0; e < 63; e++) { let v = (c + HPCA_AZ.energy[e] * scale) % 360; if (v < 0) v += 360; phi[(a * 16 + k) * 63 + e] = v; }
      }
      let bulk = [0, 0, 0];
      if (mom && mom.n) { const i = nearest(mom.t, t); const v = [0, 1, 2].map(c => mom.cols[c][i]); if (v.every(x => isFinite(x) && Math.abs(x) < 1e4)) bulk = v; }   // the moment at the cut's time
      let b = null;
      if (fg && fg.n) { const s = [0, 0, 0]; let m = 0; for (let i = 0; i < fg.n; i++) if (fg.t[i] >= t0 && fg.t[i] <= t0 + 10 && [0, 1, 2].every(c => isFinite(fg.cols[c][i]))) { for (let c = 0; c < 3; c++) s[c] += fg.cols[c][i]; m++; } if (m) b = s.map(x => x / m); }
      return { t0, psd, phi, colat: HPCA_AZ.colat, energy: HPCA_E, bulk, b, sp, axes };
    })().catch((e) => {
      if (e instanceof BrokenOff) { hpcaMemo.delete(key); return { error: `${e.message}.` }; }   // (asked for again at the next cut here)
      return { error: `CDAWeb did not answer: ${e.message || e}` };
    }));
    hpcaMemo.set(key, p);
    return p;
  }

  // ───────────────────────── EDP: the electric field and the spacecraft potential; DSP: E-field spectra ─────────────────────────
  async function edp(n, P) {
    const sc = `mms${n}`, [a, b] = window_, ba = AT - 60e3, bb = AT + 60e3;
    // CDAWeb's REST subsets as CDF: the fast survey's 32 S/s over the four hours is ~9 MB this way, ~40 MB as HAPI CSV
    let gone = false;
    const read = async (id, ep, vars, a_, b_) => {
      const cdf = await cdas(id, vars, a_, b_, P).catch((e) => { gone = true; return lost(id, a_, b_, e); });
      if (!cdf) return null;
      const got = await Promise.all([ep, ...vars].map(v => cdf.variable(v).catch(() => null)));
      return got[0] && got[1] ? got : null;
    };
    const [fast, pot] = await Promise.all([
      read(`MMS${n}_EDP_FAST_L2_DCE`, `${sc}_edp_epoch_fast_l2`, [`${sc}_edp_dce_gse_fast_l2`, `${sc}_edp_quality_fast_l2`], a, b),
      read(`MMS${n}_EDP_FAST_L2_SCPOT`, `${sc}_edp_epoch_fast_l2`, [`${sc}_edp_scpot_fast_l2`], a, b),
    ]);
    const secs = (ep) => Float64Array.from(ep.data, ms => sec(ms));
    const comp = (v, c, q) => Float64Array.from({ length: v.n }, (_, i) => { const x = v.data[i * v.elems + c]; return Math.abs(x) < 1e30 && !(q && q.data[i] === 0) ? x : NaN; });
    const sets = {};
    if (fast) {                                              // Helios's tiers: native 32 Hz, 0.15 s and 4.5 s box means
      // quality 0 (very bad: a saturated or disabled probe, an eclipse) is dropped; 1–3 and the fill are kept, as Helios
      const [ep, e, q] = fast, qOK = q && q.n === e.n ? q : null, t = secs(ep), C3 = [0, 1, 2].map(c => comp(e, c, qOK));
      sets.efiN = set({ t: [f64(t), 1], e: [stack(C3.map(f32), 0, 3), 3] });
      for (const [k, w] of [["efi15", 0.15], ["efi45", 4.5]]) { const F = boxcar(t, C3, w); sets[k] = set({ t: [f64(F.t), 1], e: [stack(F.cols.map(f32), 0, 3), 3] }); }
      sets.efi = sets.efi15;
    }
    if (pot) { const [ep, v] = pot; sets.pot = set({ t: [f64(secs(ep)), 1], v: [f32(comp(v, 0)), 1] }); }
    return { sets, burst: null, empty: !fast, short: gone, note: gone ? "no answer" : "" };
  }
  /** DSP's fast-survey E-field power spectral density (omni) over frequency. */
  async function dsp(n, P) {
    const sc = `mms${n}`, [a, b] = window_;
    const [r, f] = await Promise.all([hapi(`MMS${n}_DSP_FAST_L2_EPSD`, [`${sc}_dsp_epsd_omni`], a, b, true, false, P), hapiBins(`MMS${n}_DSP_FAST_L2_EPSD`, `${sc}_dsp_epsd_omni`, true)]);
    const nf = r.cols.length, flux = stack(r.cols, 0, nf);
    if (r.n && !f) { lost(`MMS${n}_DSP_FAST_L2_EPSD`, a, b, new Error("its frequencies did not come")); throw new Error("DSP: no frequencies"); }
    const freq = (f || []).slice(0, nf).map(x => Math.max(x, 1));
    const epsd = Object.assign(set({ t: [f64(r.t), 1], spec: [spec8(flux, r.n, nf, "epsd", true), nf], etab: [Float32Array.from(freq), nf], eidx: [new Uint8Array(r.n), 1] }), { lasts: 2, slow: true });   // (a spectrum of fast survey is 2 s, CMAD §9.3.1)
    return { sets: { epsd }, empty: !r.n, short: r.short };
  }
  const LAZY = { hpH: ["HPCA H⁺ spectra (±1 h)", (n, P) => hpcaSpectra(n, P, "hpH")], hpHepp: ["HPCA He⁺⁺ spectra (±1 h)", (n, P) => hpcaSpectra(n, P, "hpHepp")],
                 hpHep: ["HPCA He⁺ spectra (±1 h)", (n, P) => hpcaSpectra(n, P, "hpHep")], hpO: ["HPCA O⁺ spectra (±1 h)", (n, P) => hpcaSpectra(n, P, "hpO")], hpcaMom: ["HPCA moments", hpcaMoments], edp: ["EDP electric field", edp], dsp: ["DSP E-field spectra", dsp] };
  const lazyMemo = {}, progress = {};
  /** A group's download so far: bytes in, and the bytes expected where the archive said (CDAS subsets). */
  function progressOf(n, g) {
    const k = `${n}|${g}`;
    if (progress[k]) return progress[k];
    let queued = false;
    const P = progress[k] = { loaded: 0, total: 0, done: false,
      add: (b) => { P.loaded += b; ping(); }, expect: (b) => { P.total += b; ping(); } };
    const ping = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; window.dispatchEvent(new CustomEvent("hso-progress", { detail: { n, g } })); }); };
    return P;
  }

  // ───────────────────────── the source hso.js reads ─────────────────────────
  const craftCache = {};
  /** A window that stayed empty where some of its data did not come: that is not the archive's word that it has none. */
  function blameless(key, r) {
    if (r.empty && !r.ended && /^(No |CDAWeb has no |TRACERS-\d recorded nothing )/.test(r.banner || "") && shortNote(key)) r.banner = `No ${r.label} data came for this window.`;
    return r;
  }
  window.HSO_SOURCE = {
    live: true, at: AT, t0: T0, half: HALF,
    /** ?t=now: the present; nowT() is the clock's time on the view's axis (s after T0). */
    now: NOW, nowT: () => (Date.now() - T0) / 1000,
    get bytes() { return bytes; },
    /** How many fetches have begun, and the list of them: a data window's loading card shows those begun after it opened. */
    get taskSeq() { return taskN; }, tasks: taskList,
    /** hso-now.js: what the data list says of NOAA's wind and Kp as later answers come or old values are let go. */
    report: (label, status, note = "") => {
      if (!tasks.has(label) || (tasks.get(label) === status && (taskNote.get(label) || "") === note)) return;
      tasks.set(label, status); taskNote.set(label, note); emit();
    },
    load: () => context(),
    craft: (n) => (craftCache[n] = craftCache[n] || mms(n).catch((e) => { delete craftCache[n]; throw e; })),
    /** Whether an MMS probe's data began before its window opened (an address that opens it: see below). */
    early: (n) => !!early[n],
    /** Drops a window's fetched data, so the next ask fetches again (the present's GOES windows, every few minutes; a window
     *  whose data stayed short, opened again). Returns what puts back the word of what is missing, for data that stay on screen because none came. */
    forget: (key) => {
      delete craftCache[key]; trust();
      if (/^g\d\d$/.test(key)) for (const k of [...tasks.keys()]) if (/ feed magnetometer$/.test(k)) tasks.delete(k);   // (a stand-in: this time it may not be needed)
      for (const k of Object.keys(lazyMemo)) if (k.startsWith(`${key}|`)) { delete lazyMemo[k]; delete progress[k]; }
      const gone = cutsOf(key);
      for (const [k] of gone) cuts.delete(k);
      emit();
      return () => { for (const [k] of cutsOf(key)) cuts.delete(k); for (const [k, c] of gone) cuts.set(k, c); emit(); };
    },
    /** What did not come of a window's data, of the view's ("view") or of all: a sentence, or "" (shortNote). */
    short: shortNote,
    /** The archives that something was asked of since `from` (ms), and that have sent nothing for `ms`: a loading card's line. */
    unheard: silentOnes,
    mission: (key) => (craftCache[key] = craftCache[key] || (/^th/.test(key) ? themis(key) : key === "omni" ? omniWindow() : key === "idx" ? indicesWindow() : /^(ace|wind|dscovr)$/.test(key) ? l1Window(key) : key === "solar1" ? solar1Window() : key === "imap" ? imapWindow() : key === "maven" ? mavenWindow() : key === "sta" ? stereoWindow() : /^g\d\d$/.test(key) ? goesWindow(key)
      : /^rbsp[ab]$/.test(key) ? rbspWindow(key) : key === "arase" ? araseWindow() : key === "geotail" ? geotailWindow() : /^ts[12]$/.test(key) ? tracersWindow(key) : key === "psp" ? pspWindow() : key === "solo" ? soloWindow() : key === "messenger" ? messengerWindow() : cluster(key)).then(r => blameless(key, r))
      .catch((e) => { delete craftCache[key]; throw e; })),
    scene,
    vdf: (n, sp) => vdfStore(n, sp),
    hpcaDist: (n, sp, t) => hpcaDist(n, sp, t),
    /** An MMS probe's on-demand group (HPCA, EDP, DSP): { sets, burst?, empty }. */
    lazy: (n, g) => (lazyMemo[`${n}|${g}`] = lazyMemo[`${n}|${g}`] || track(`MMS${n} ${LAZY[g][0]}`, LAZY[g][1](n, progressOf(n, g))).catch((e) => { console.warn(e); return { sets: {}, empty: true }; }).finally(() => { progressOf(n, g).done = true; })),
    progress: (n, g) => progressOf(n, g),
    sky: true,                                        // the sky mosaic (js/leo-sky*.js) is drawn on this page
    burstHalf: BURST_HALF,
    cdasTurn: gated,                                        // the line for CDAWeb's subset service: the magnetometers' requests (js/ground.js) stand in it too
    cdaTurn: () => turn(null, { low: true }),               // when one of them may leave
    /** For the LMN workbench and the Formation view (lmn-panel.js, formation.js): one HAPI request through this page's
     *  queue, relay and cache — times in ms, rows back in s after T0 — and MMS1–4's MEC positions as the page holds
     *  them ({ n: { t, r: [[x, y, z] km GSE] } }; SSCWeb's where MEC has not reached the moment). */
    hapi: (id, params, a, b, label) => track(label || id, allOf(hapi(id, params, a, b, true))),
    fgmClean,                                               // the LMN and formation tools read the other probes' FGM the same way
    /** The same through CDPP/AMDA's HAPI server: one parameter, or "" for every column (the Mercury rung's MESSENGER). */
    amda: (id, param, a, b, label) => track(label || id, allOf(amda(id, param, a, b))),
    /** The Mars rung's rovers and HiRISE (js/mars.js and hso.js's Mars windows): one JSON answer from mars.nasa.gov or
     *  the PDS Orbital Data Explorer through this page's queue, kept between visits for a settled moment as the archives'
     *  answers are, where `worth(answer)` says it holds something (a list that is still empty is asked for next time).
     *  `again`: past the kept copy (a window's ↻). Those two hosts only.
     *  For a rover's route also: `cache`, fetch's own word for the browser's HTTP cache; `tries`, how often one call asks a
     *  busy server; heard({ from: "net" | "copy", at (ms), status }), told where the answer came from and when it was
     *  fetched before worth(answer) is asked. */
    json: (url, label, { again = false, worth = () => true, cache = "default", tries = 4, heard = null } = {}) => {
      if (!/^https:\/\/(mars\.nasa\.gov|oderest\.rsl\.wustl\.edu)\//.test(url)) return Promise.reject(new Error("not a Mars feed"));
      let data, read = null;
      const parsed = (b) => { if (read !== b) { data = JSON.parse(textOf(b)); read = b; } return data; };
      return track(label || url, kept(url, () => slot(async () => {
        const r = await get(url, { credentials: "omit", cache }, 60000, null, tries);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const body = await bodyOf(r); bytes += body.length; emit();
        if (heard) heard({ from: "net", at: Date.now(), status: r.status });
        return body;
      }, false), (b) => { try { return worth(parsed(b)); } catch (e) { return false; } }, again, (at) => { if (heard) heard({ from: "copy", at, status: 200 }); }).then(parsed));
    },
    positions: () => mec().then((got) => Object.fromEntries(got.map((g, k) => [k + 1, g && g.n ? { t: g.t, r: Array.from({ length: g.n }, (_, i) => [g.cols[0][i], g.cols[1][i], g.cols[2][i]]), computed: !!got[0].computed } : null]))),
  };
  // An MMS window the address opens (app.html?open=1,3, or ?solo=2) asks for its data now, beside the view's own (MEC,
  // OMNI, the fleet's positions), where it used to wait for all of them: the window opens only once the view has its
  // scene. The same requests, asked earlier; its loading card lists them (hso.js fetchCard).
  const early = {};
  if (!NOW && AT >= MMS_SINCE) {
    const app = document.body && document.body.classList.contains("helios-app");
    const keys = [...(app ? (q.get("open") || "").split(",").slice(0, 6) : []), q.get("solo") || ""].filter(k => /^[1-4]$/.test(k));
    if (app && keys.length) { askWind(); askDriver().catch(() => {}); }   // (and the view's wind, Kp and AL before them)
    for (const k of new Set(keys)) { early[k] = true; window.HSO_SOURCE.craft(+k).catch(() => {}); }
  }
})();

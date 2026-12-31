/* The orbital elements of satellites in low orbit, from CelesTrak (2026-12-31): what is asked for and how it is kept, and which satellites have a name on the globe.
 *
 *   SatellitesData.load(group, { signal })   "stations", "weather", "science" or "starlink" → { csv, at }: the table, and when it came [ms]
 *   SatellitesData.named([csv, …])           the ones drawn with a name: { list: [{ id, name, full, says, kind, start, with }], out: { high, small } }
 *
 * CelesTrak is one person's service (T. S. Kelso), and its usage policy (celestrak.org/usage-policy.php, read on 2026-12-31) says how it can stay one. The page keeps to it:
 *   - the CSV form, which is a third of the JSON; compressed, as every browser asks for it;
 *   - only what is drawn: a group is asked for when it is switched on, never before, and never while the layer is off;
 *   - at most once in two hours for a group: the answer stays in this browser (Cache API, "helios-satellites-v1") and is used for SIX hours, also by another tab;
 *   - one request at a time;
 *   - an answer other than 200 ends all requests, of every group, for two hours, also after the page is opened again, and for longer where it names a later time (Retry-After,
 *     js/now-rules.js). Where nothing comes at all, for half an hour.
 * It leaves nothing of the reader there but the request itself.
 */
(function (root) {
  "use strict";
  const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
  const GROUPS = ["stations", "weather", "science", "starlink"], KEEP = 6 * HOUR, REFUSED = 2 * HOUR, SILENT = 30 * MIN, WAIT = 45e3;
  const NAME = "helios-satellites-v1", REST = "helios-satellites-rest";
  const url = (g) => `https://celestrak.org/NORAD/elements/gp.php?GROUP=${g}&FORMAT=csv`;
  const miss = (why, words) => Object.assign(new Error(words || why), { why });
  const good = (csv) => /^OBJECT_NAME,OBJECT_ID,EPOCH,/.test(csv) && csv.indexOf("\n") > 0 && csv.length > 200;

  // ───────────────────────── asking, and keeping ─────────────────────────
  /** `o` is for the checks: a fetch, a clock, a store of answers ({ get, put }), and one of the pause. */
  function create(o = {}) {
    const now = o.now || Date.now, ask = o.fetch || ((...a) => root.fetch(...a)), mem = new Map(), flying = new Map();
    const box = () => (root.caches && root.caches.open ? root.caches.open(NAME).catch(() => null) : Promise.resolve(null));
    const store = o.store || {
      async get(g) { try { const c = await box(), r = c && await c.match(url(g)); if (!r) return null; return { csv: await r.text(), at: +r.headers.get("x-helios-at") }; } catch (e) { return null; } },
      async put(g, csv, at) { try { const c = await box(); if (c) await c.put(url(g), new Response(csv, { headers: { "content-type": "text/csv", "x-helios-at": String(at) } })); } catch (e) { /* this visit only */ } },
    };
    const rest = o.rest || {
      get() { try { return JSON.parse(localStorage.getItem(REST) || "null"); } catch (e) { return null; } },
      set(v) { try { if (v) localStorage.setItem(REST, JSON.stringify(v)); else localStorage.removeItem(REST); } catch (e) { /* this visit only */ } },
    };
    const { retryAfter, restLeft } = root.NowRules || require("./now-rules.js");
    let resting = null;
    const pause = () => { const t = now(), r = [resting, rest.get()].filter(r => r && restLeft(r.until, t)).sort((a, b) => b.until - a.until)[0]; return r || null; };
    const stop = (why, ms) => { const r = pause(); if (r && r.until >= now() + ms) return; resting = { until: now() + ms, why }; rest.set(resting); };   // (a longer rest stays)
    const fresh = (x) => !!x && x.at <= now() + MIN && now() - x.at < KEEP;
    const kept = async (g) => { const m = mem.get(g); if (fresh(m)) return m; const k = await store.get(g); if (k && good(k.csv) && k.at > 0 && !(m && m.at >= k.at)) mem.set(g, k); return mem.get(g) || null; };

    async function fetched(g, signal) {
      const had = await kept(g); if (fresh(had)) return had;                                      // (another tab may have asked while this one waited)
      const r = pause(); if (r) { if (had && now() - had.at < 3 * DAY) return had; throw miss(r.why); }
      if (root.navigator && root.navigator.onLine === false && !o.fetch) throw miss("offline");
      if (signal && signal.aborted) throw miss("away");
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), WAIT), off = () => ac.abort(); if (signal) signal.addEventListener("abort", off);
      let answer = null, csv = "";
      try { answer = await ask(url(g), { signal: ac.signal, credentials: "omit", referrerPolicy: "strict-origin-when-cross-origin" }); if (answer.status === 200) csv = await answer.text(); }
      catch (e) {
        if (signal && signal.aborted) throw miss("away");
        stop("silent", SILENT); if (had) return had; throw miss("silent", e.message);
      } finally { clearTimeout(t); if (signal) signal.removeEventListener("abort", off); }
      if (answer.status !== 200) { stop(answer.status >= 500 ? "busy" : "refused", Math.max(REFUSED, retryAfter(answer.headers, now()))); if (had) return had; throw miss(answer.status >= 500 ? "busy" : "refused", `HTTP ${answer.status}`); }
      if (!good(csv)) { stop("bad", REFUSED); if (had) return had; throw miss("bad", csv.slice(0, 80)); }
      const got = { csv, at: now() }; mem.set(g, got); await store.put(g, csv, got.at);
      return got;
    }
    let line = Promise.resolve();
    const locked = (fn) => (root.navigator && root.navigator.locks && !o.fetch ? root.navigator.locks.request(NAME, fn) : fn());
    /** One after another, of all tabs. */
    function load(g, { signal } = {}) {
      if (!GROUPS.includes(g)) return Promise.reject(miss("bad", g));
      if (flying.has(g)) return flying.get(g);
      const p = line.then(async () => { const had = await kept(g); return fresh(had) ? had : locked(() => fetched(g, signal)); });
      line = p.then(() => {}, () => {}); flying.set(g, p); p.then(() => flying.delete(g), () => flying.delete(g));
      return p;
    }
    return { load, pause, get asked() { return [...mem.keys()]; } };
  }
  const shared = create();

  // ───────────────────────── who they are ─────────────────────────
  /** By catalog number: [the name on the globe, the whole name, what it is]. A satellite that is not here goes by CelesTrak's name for it. */
  const KNOWN = {
    25544: ["ISS", "International Space Station", "Home to its crews since November 2000."],
    48274: ["Tiangong", "Tiangong space station", "China's space station, begun in 2021."],
    20580: ["Hubble", "Hubble Space Telescope", "NASA and ESA's telescope."],
    39452: ["Swarm A", "Swarm A", "One of ESA's three Swarm satellites, which measure the Earth's magnetic field."],
    39451: ["Swarm B", "Swarm B", "One of ESA's three Swarm satellites, which measure the Earth's magnetic field."],
    39453: ["Swarm C", "Swarm C", "One of ESA's three Swarm satellites, which measure the Earth's magnetic field. It flies beside Swarm A."],
    35951: ["DMSP F18", "DMSP F18", "A U.S. weather satellite. It carries a detector for the aurora's particles."],
    29522: ["DMSP F17", "DMSP F17", "A U.S. weather satellite. It carries a detector for the aurora's particles."],
    28054: ["DMSP F16", "DMSP F16", "A U.S. weather satellite. It carries a detector for the aurora's particles."],
    38771: ["MetOp-B", "MetOp-B", "EUMETSAT's weather satellite. It carries a counter for particles from the radiation belts and the aurora."],
    43689: ["MetOp-C", "MetOp-C", "EUMETSAT's weather satellite. It carries a counter for particles from the radiation belts and the aurora."],
    65159: ["MetOp-SG A1", "MetOp Second Generation A1", "EUMETSAT's weather satellite."],
    43013: ["NOAA-20", "NOAA-20 (JPSS-1)", "NOAA's weather satellite."],
    54234: ["NOAA-21", "NOAA-21 (JPSS-2)", "NOAA's weather satellite."],
    59481: ["WSF-M", "Weather System Follow-on – Microwave", "A U.S. weather satellite."],
    26998: ["TIMED", "TIMED", "NASA's mission to the upper atmosphere, from 60 to 180 km."],
    39265: ["CASSIOPE", "CASSIOPE, with e-POP", "A Canadian satellite. Its instruments e-POP measure how the ionosphere loses plasma."],
    43194: ["CSES-1", "Zhangheng-1 (CSES-1)", "A Chinese and Italian mission to the ionosphere and the magnetic field."],
    29479: ["Hinode", "Hinode", "JAXA's telescope for the Sun."],
    39197: ["IRIS", "IRIS", "NASA's telescope for the Sun's lower atmosphere."],
    33053: ["Fermi", "Fermi Gamma-ray Space Telescope", "NASA's telescope for gamma rays."],
    38358: ["NuSTAR", "NuSTAR", "NASA's telescope for hard X-rays."],
    49954: ["IXPE", "IXPE", "NASA and ASI's telescope for polarized X-rays."],
    40930: ["AstroSat", "AstroSat", "India's space telescope."],
    42758: ["Insight-HXMT", "Insight-HXMT (Huiyan)", "China's X-ray telescope."],
    41173: ["DAMPE", "DAMPE", "A Chinese detector for cosmic rays."],
    39253: ["Hisaki", "Hisaki (SPRINT-A)", "JAXA's telescope for the planets in extreme ultraviolet light. It worked until 2023."],
    36508: ["CryoSat-2", "CryoSat-2", "ESA's satellite that measures the height of the ice."],
    40059: ["OCO-2", "Orbiting Carbon Observatory-2", "NASA's satellite that measures carbon dioxide."],
    38337: ["GCOM-W", "GCOM-W (Shizuku)", "JAXA's satellite for the water cycle."],
    27858: ["SCISAT", "SCISAT", "Canada's satellite for ozone in the upper atmosphere."],
    27640: ["Coriolis", "Coriolis", "A U.S. satellite that measures the wind over the sea."],
    27651: ["SORCE", "SORCE", "NASA's mission that measured the Sun's light from 2003 to 2020."],
    27843: ["MOST", "MOST", "A small Canadian space telescope. It worked until 2019."],
    39089: ["NEOSSat", "NEOSSat", "A small Canadian telescope for asteroids and satellites."],
    25560: ["SWAS", "Submillimeter Wave Astronomy Satellite", "A NASA telescope of 1998."],
    41335: ["Sentinel-3A", "Sentinel-3A", "A Copernicus satellite for the sea and the land."],
    43437: ["Sentinel-3B", "Sentinel-3B", "A Copernicus satellite for the sea and the land."],
    49008: ["Fengyun-3E", "Fengyun-3E", "China's weather satellite, over the line of dawn and dusk."],
    56232: ["Fengyun-3G", "Fengyun-3G", "China's satellite for rain."],
  };
  /** What the others are, by their names there. */
  const KINDS = [[/^CYGFM/, "One of NASA's CYGNSS satellites, which measure the wind over the sea in storms."], [/^FENGYUN/, "China's weather satellite."], [/^METEOR-M/, "Russia's weather satellite."], [/^TIANMU/, "A Chinese commercial weather satellite."], [/^METOP/, "EUMETSAT's weather satellite."],
    [/^NOAA|JPSS/, "NOAA's weather satellite."], [/^SENTINEL/, "A Copernicus satellite."], [/^DMSP|^WSF/, "A U.S. weather satellite."], [/^BRITE/, "A very small telescope for bright stars."]];
  const STATIONS = [25544, 48274];
  /** A crew or cargo ship by its name in the group of the stations: drawn also while it flies by itself. Everything else in that group (small satellites let go from a station, modules
   *  thrown off) is not. */
  const SHIP = /^(SOYUZ|PROGRESS|CREW DRAGON|CARGO DRAGON|DRAGON|CYGNUS|STARLINER|HTV|SHENZHOU|TIANZHOU|DREAM CHASER|GAGANYAAN)/, MODULE = /\(|^POISK|^PRICHAL|^NAUKA|MODULE/;
  const SMALL = new Set(["NOAA", "GOES", "ISS", "CSS", "DMSP", "USA", "II", "III", "IV", "TIANMU", "CSES", "SDO", "MMS", "OCO"]);
  /** "FENGYUN 3F" → "Fengyun 3F", "CYGFM05" → "CYGNSS 5": what is not in the table above, a little easier to read. */
  function plain(name) {
    const c = /^CYGFM0?(\d+)$/.exec(name); if (c) return `CYGNSS ${c[1]}`;
    const s = name.replace(/\s*\([^)]*\)\s*$/, "").replace(/^(PROGRESS|SOYUZ)-MS (\d+)/, "$1 MS-$2").replace(/^FENGYUN /, "FENGYUN-");
    return s.replace(/[A-Z]{4,}/g, (w) => (SMALL.has(w) ? w : w[0] + w.slice(1).toLowerCase())).replace(/^Tianmu-1 0?/i, "Tianmu-1 ").replace(/(-)([A-Z])([A-Z]{3,})/g, (m, a, b, d) => a + b + d.toLowerCase());
  }
  /** Whether two sets of elements are of one body: a ship at a station has the station's. */
  const same = (a, b) => Math.abs(a.epoch - b.epoch) < 5000 && Math.abs(a.n - b.n) < 2e-6 && Math.abs(a.i - b.i) < 1e-3 && Math.abs(a.node - b.node) < 0.01 && Math.abs(((a.peri + a.M - b.peri - b.M) % 360 + 540) % 360 - 180) < 0.05;
  /** tables: { stations, weather, science } of csv, those that are here. low: the highest point an orbit may have [km]. */
  function named(tables, low = 2000) {
    const M = root.SGP4, list = [], out = { high: 0, small: 0 }, had = new Set();
    const add = (el, kind, more = {}) => {
      const start = M.start(el); if (!start || start.apogee >= low) { out.high++; return null; }
      if (had.has(el.id)) return null; had.add(el.id);
      const k = KNOWN[el.id], one = { id: el.id, name: k ? k[0] : plain(el.name), full: k ? k[1] : plain(el.name), says: k ? k[2] : (KINDS.find(([re]) => re.test(el.name)) || [0, ""])[1], kind, start, launched: +el.launch.slice(0, 4) || null, rank: RANK.includes(el.id) ? RANK.indexOf(el.id) : 900 + list.length, with: [], ...more };
      list.push(one); return one;
    };
    if (tables.stations) {
      const all = M.parse(tables.stations), homes = STATIONS.map(id => all.find(e => e.id === id)).filter(Boolean).map(e => [e, add(e, "station")]).filter(([, s]) => s);
      for (const e of all) {
        if (STATIONS.includes(e.id)) continue;
        const home = homes.find(([h]) => same(h, e));
        if (home) { if (!MODULE.test(e.name) || SHIP.test(e.name)) home[1].with.push(plain(e.name)); }
        else if (SHIP.test(e.name)) add(e, "station", { says: "A crew or cargo ship, flying by itself." }); else out.small++;
      }
    }
    for (const k of ["weather", "science"]) if (tables[k]) for (const e of M.parse(tables[k])) add(e, k);
    list.sort((a, b) => a.rank - b.rank);
    return { list, out };
  }
  /** Whose name is written first, where there is not room for all. */
  const RANK = [25544, 48274, 20580, 39452, 39451, 39453, 35951, 29522, 28054, 38771, 43689, 43013, 54234, 26998, 39265, 43194, 29479, 39197, 33053, 65159, 59481, 38358, 49954, 40930, 42758, 41173, 39253, 36508, 40059, 38337, 27858, 27640, 41335, 43437, 49008, 56232, 27651, 27843, 39089, 25560];

  const API = { GROUPS, KEEP, REFUSED, SILENT, url, create, load: shared.load, pause: shared.pause, named, plain, KNOWN, RANK };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  root.SatellitesData = API;
})(typeof window === "undefined" ? globalThis : window);

/* The upper atmosphere for the LEO view (2026-12-31): NOAA SWPC's maps of the ionosphere, GloTEC, and of the radio waves that it absorbs, D-RAP. This file finds the maps, asks for them
 * and turns them into plain grids. It draws nothing. The Mac app reads the same two products (MMSTrackerCore, ITMFormats.swift), and the numbers here are the same as there.
 *
 * GloTEC (products/glotec/geojson_2d_urt.json lists the maps)
 *   - A model with data taken in: the delays of GPS and other navigation satellites' signals, on the ground and across the limb. One map every 10 minutes, at five past, 72 × 72 cells of
 *     5° by 2.5°. Each cell has the electrons above it (TEC), how much that is above the median of the 30 days before (anomaly), the height (hmF2) and the density (NmF2) of the layer's
 *     peak, and a flag for how much data went into it, 0 for none to 5. On 2026-12-31 at 07:55 UTC 3,602 of the 5,184 cells had none: there the number is the model's own.
 *   - The list holds the last 31 days, 4,465 maps. A map is in it about 20 minutes after its time.
 *   - A map is 2.5 MB, and the server does not compress it. So only the one map nearest to a moment is asked for, never two to draw a line between.
 * D-RAP (text/drap_global_frequencies.txt)
 *   - A model driven by the X-rays and the protons that GOES measures: the highest radio frequency that loses 1 dB on its way through the lower ionosphere, on 90 × 90 cells of 4° by 2°.
 *     A new map every minute or so, and only the newest is kept.
 * Both are open to every page (access-control-allow-origin: *), looked at on 2026-12-31. Terms: the National Weather Service's disclaimer, which SWPC links to (weather.gov/disclaimer):
 * public domain, no endorsement may be implied, and changed content may not be called official.
 *
 * Read from outside, so nothing in it is trusted: an address is taken only if it is one of the list's own kind, a file only up to a length, a grid only if it is even and goes round
 * the Earth. A cell without a number stays without one.
 *
 * Exported for tools/iono_check.js.
 */
(function (root) {
  "use strict";
  const MIN = 60e3, HOUR = 3600e3, DAY = 864e5, HOST = "https://services.swpc.noaa.gov", LIST = `${HOST}/products/glotec/geojson_2d_urt.json`, DRAP = `${HOST}/text/drap_global_frequencies.txt`;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  /** Why something is not there. why: "before" | "future" (outside the list), "gap" (the list has no map near), "none" (no such file), "refused", "rest" (it refused, and named a time that has not come), "slow", "offline", "bad". */
  const miss = (why, message, more) => Object.assign(new Error(message), { why }, more);
  const stopped = () => Object.assign(new Error("no longer wanted"), { name: "AbortError" });

  // ───────────────────────── a map ─────────────────────────
  /** The step of a list of numbers that are evenly spaced, to a hundredth of it, or null. */
  function even(x) {
    const d = x[1] - x[0];
    return x.length >= 2 && Number.isFinite(d) && d !== 0 && x.every((v, i) => !i || Math.abs(v - x[i - 1] - d) <= 0.01 * Math.abs(d)) ? d : null;
  }
  let made = 0;
  /** lats, lons: the middles of the cells [°]. values: by quantity, rows of longitudes, one row a latitude; NaN where there is no number. flag: how much data went in, or null.
   *  id: no two grids have the same one, for a map can come again with the same time and other numbers. */
  function gridOf(source, time, lats, lons, values, flag = null) {
    const dlat = even(lats), dlon = even(lons), nx = lons.length, ny = lats.length;
    if (!Number.isFinite(time)) throw miss("bad", `${source}: no time`);
    if (!dlat || !(dlon > 0) || Math.abs(nx * dlon - 360) > 0.01 * dlon || lats.some(v => Math.abs(v) > 90) || [lats[0], lats[ny - 1]].some(v => Math.abs(v) + Math.abs(dlat) < 90)) throw miss("bad", `${source}: not an even map of the whole Earth`);
    for (const k in values) if (values[k].length !== nx * ny) throw miss("bad", `${source}: ${values[k].length} numbers on ${nx} × ${ny} cells`);
    return { id: ++made, source, time, lat0: lats[0], dlat, lon0: lons[0], dlon, nx, ny, values, flag };
  }
  /** The row and the column of a place, with their fractions: the row kept between the first and the last, the column all the way round. */
  const cellOf = (g, lat, lon) => { const x = (lon - g.lon0) / g.dlon; return [x - Math.floor(x / g.nx) * g.nx, clamp((lat - g.lat0) / g.dlat, 0, g.ny - 1)]; };
  /** The value at a place, from the four cells around it; one without a number drops out. NaN where none has one. */
  function at(g, quantity, lat, lon) {
    const v = g.values[quantity], [x, y] = cellOf(g, lat, lon), i = Math.min(g.nx - 1, Math.floor(x)), j = Math.floor(y), fx = x - i, fy = y - j, i1 = (i + 1) % g.nx, j1 = Math.min(g.ny - 1, j + 1);
    let sum = 0, of = 0;
    for (const [q, p, w] of [[i, j, (1 - fx) * (1 - fy)], [i1, j, fx * (1 - fy)], [i, j1, (1 - fx) * fy], [i1, j1, fx * fy]]) { const n = v[p * g.nx + q]; if (w > 0 && Number.isFinite(n)) { sum += n * w; of += w; } }
    return of > 1e-9 ? sum / of : NaN;
  }
  /** Whether there is a number at a place: its own cell has one, and so has at least half of what at() weighs there. (Where less has one, js/iono-gl.js draws nothing.) */
  function known(g, quantity, lat, lon) {
    const v = g.values[quantity], [x, y] = cellOf(g, lat, lon), i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, is = (q, p) => Number.isFinite(v[Math.min(g.ny - 1, p) * g.nx + q % g.nx]);
    return is(Math.round(x), Math.round(y)) && (is(i, j) * (1 - fx) + is(i + 1, j) * fx) * (1 - fy) + (is(i, j + 1) * (1 - fx) + is(i + 1, j + 1) * fx) * fy > 0.5 - 1e-9;
  }
  /** How much data went into the cell of a place, 0 (none) to 5, or null where the map does not say. */
  const flagAt = (g, lat, lon) => { if (!g.flag) return null; const [x, y] = cellOf(g, lat, lon); return g.flag[Math.round(y) * g.nx + Math.round(x) % g.nx]; };

  // ───────────────────────── GloTEC ─────────────────────────
  const PATH = /^\/products\/glotec\/geojson_2d_urt\/glotec_icao_(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z\.geojson$/;
  /** NOAA's list → [{ t, url }], the oldest first. The time is the file name's own. */
  function listOf(json) {
    if (!Array.isArray(json)) throw miss("bad", "not a list");
    const out = [];
    for (const e of json) { const m = e && PATH.exec(e.url); if (m) out.push({ t: Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]), url: HOST + e.url }); }
    if (!out.length) throw miss("bad", "no map in the list");
    return out.sort((a, b) => a.t - b.t);
  }
  const QUANTITIES = { tec: "tec", anomaly: "anomaly", height: "hmF2", density: "NmF2" };
  /** A number of the file; GloTEC writes 9.97e36 where it has none. */
  const clean = (v) => (typeof v === "number" && Math.abs(v) < 1e30 ? v : NaN);
  /** One map: values tec and anomaly [TECU], height [km], density [electrons a cubic meter]. lacks: by quantity, how many cells have no number. */
  function readGloTEC(json) {
    const F = json && json.features;
    if (!Array.isArray(F) || !F.length || F.length > 1 << 18) throw miss("bad", "not a GloTEC map");
    const key = (x) => Math.round(x * 1e6), cells = F.filter(f => f && f.geometry && Array.isArray(f.geometry.coordinates) && f.geometry.coordinates.slice(0, 2).every(Number.isFinite) && f.properties);
    const axis = (k) => [...new Set(cells.map(f => key(f.geometry.coordinates[k])))].sort((a, b) => a - b), X = axis(0), Y = axis(1), nx = X.length, ny = Y.length;
    if (nx < 2 || ny < 2 || nx * ny > 1 << 18) throw miss("bad", "a GloTEC map without a grid");
    const col = new Map(X.map((v, i) => [v, i])), row = new Map(Y.map((v, i) => [v, i])), values = Object.fromEntries(Object.keys(QUANTITIES).map(k => [k, new Float32Array(nx * ny).fill(NaN)])), flag = new Uint8Array(nx * ny);
    for (const f of cells) {
      const k = row.get(key(f.geometry.coordinates[1])) * nx + col.get(key(f.geometry.coordinates[0]));
      for (const q in QUANTITIES) values[q][k] = clean(f.properties[QUANTITIES[q]]);
      flag[k] = clamp(Math.round(+f.properties.quality_flag) || 0, 0, 5);
    }
    return Object.assign(gridOf("GloTEC", Date.parse(json.time_tag), Y.map(v => v / 1e6), X.map(v => v / 1e6), values, flag), { lacks: Object.fromEntries(Object.entries(values).map(([q, v]) => [q, v.reduce((n, x) => n + !Number.isFinite(x), 0)])) });
  }

  // ───────────────────────── D-RAP ─────────────────────────
  /** The table of the text file: values radio [MHz], NaN where there is no number from 0 on. most: the highest, NaN where no cell has one; lacks: how many cells have none;
   *  none: no radio is absorbed: every cell has a number, and it is zero. (A cell without a number is not one of zero.) */
  function readDRAP(text) {
    let time = NaN, lons = null; const lats = [], v = [];
    for (const line of String(text).split(/\r?\n/)) {
      if (line.startsWith("#")) { const m = /Product Valid At\s*:\s*(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/.exec(line); if (m) time = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]); continue; }
      const bar = line.indexOf("|"), nums = (s) => s.trim().split(/\s+/).filter(Boolean).map(Number);
      if (bar >= 0) {
        const r = nums(line.slice(bar + 1)), lat = Number(line.slice(0, bar));
        if (!lons || r.length !== lons.length || !Number.isFinite(lat) || lats.length > 1000) throw miss("bad", "D-RAP: a row that does not fit");
        lats.push(lat); for (const n of r) v.push(n >= 0 && n < 1000 ? n : NaN);
      } else if (!lons) { const r = nums(line); if (r.length > 2 && r.every(Number.isFinite)) lons = r; }
    }
    if (!lons || lats.length < 2) throw miss("bad", "not a D-RAP table");
    const has = v.filter(Number.isFinite), lacks = v.length - has.length, most = has.length ? has.reduce((a, n) => Math.max(a, n), 0) : NaN;
    return Object.assign(gridOf("D-RAP", time, lats, lons, { radio: Float32Array.from(v) }), { none: !lacks && most === 0, lacks, most });
  }

  // ───────────────────────── which map ─────────────────────────
  const NEAR = 10 * MIN, LATE = 3 * HOUR, LIVE = 30 * MIN;
  /** The entry of the list for a moment: the nearest one, or the newest for a moment up to three hours after it. Throws a miss with the reason, and with `edge`, the first or the last time. */
  function pick(list, ms, now) {
    const a = list[0], z = list[list.length - 1];
    if (ms > now + NEAR) throw miss("future", "no maps of the future");
    if (ms < a.t - NEAR) throw miss("before", "before the first map", { edge: a.t });
    if (ms >= z.t) { if (ms - z.t <= LATE) return z; throw miss("gap", "no map since", { edge: z.t }); }
    let i = 0, k = list.length - 1; while (k - i > 1) { const m = (i + k) >> 1; if (list[m].t <= ms) i = m; else k = m; }
    const e = ms - list[i].t <= list[k].t - ms ? list[i] : list[k];
    if (Math.abs(e.t - ms) > NEAR) throw miss("gap", "no map near", { edge: e.t });
    return e;
  }

  // ───────────────────────── asking ─────────────────────────
  /** o: { fetch, now() }. One request at a time and at most two a second. Where NOAA refuses and names a time (Retry-After, js/now-rules.js), nothing is asked before it. → { list(ms, signal), map(entry, signal), radio(signal), stats, last: the list that is held }. */
  function create(o = {}) {
    const now = o.now || (() => Date.now()), ask = o.fetch || ((u, i) => root.fetch(u, i)), gap = o.gap ?? 500, quiet = 15e3, whole = o.whole || 90e3, stats = { asked: 0, bytes: 0, urls: [] };
    const { retryAfter, restLeft } = root.NowRules || require("./now-rules.js");
    let line = Promise.resolve(), last = -1e15, held = null, drap = null, until = 0; const maps = new Map();   // until: the time that NOAA named
    function get(url, cap, signal) {
      const go = async () => {
        const rest = gap - (Date.now() - last); if (rest > 0 && rest <= gap) await new Promise(r => setTimeout(r, rest));
        if (signal && signal.aborted) throw stopped();
        if (restLeft(until, now())) throw miss("rest", "the server is left alone for now", { until });
        const ac = new AbortController(), off = () => ac.abort(), t0 = Date.now(); let clock = 0, late = false;
        const wait = () => { clearTimeout(clock); clock = setTimeout(() => { late = true; ac.abort(); }, Math.max(0, Math.min(quiet, t0 + whole - Date.now()))); };
        if (signal) signal.addEventListener("abort", off, { once: true });
        last = t0; stats.asked++; stats.urls.push(url); if (stats.urls.length > 60) stats.urls.shift();
        try {
          wait();
          const r = await ask(url, { signal: ac.signal, credentials: "omit", referrerPolicy: "no-referrer" });
          if (r.status === 404) throw miss("none", "no such file");
          if ([401, 403, 429, 503].includes(r.status)) { until = now() + retryAfter(r.headers, now()); throw miss("refused", `HTTP ${r.status}`, { until }); }
          if (!r.ok) throw miss("offline", `HTTP ${r.status}`);
          const parts = [], rd = r.body.getReader(); let n = 0;
          for (;;) { wait(); const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > cap) throw miss("bad", "longer than it can be"); parts.push(value); }
          stats.bytes += n;
          const all = new Uint8Array(n); let p = 0; for (const x of parts) { all.set(x, p); p += x.length; }
          return new TextDecoder().decode(all);
        } catch (e) {
          if (signal && signal.aborted) throw stopped();
          throw e.why ? e : late ? miss("slow", "no answer in time") : miss("offline", "no connection to the server");
        } finally { clearTimeout(clock); if (signal) signal.removeEventListener("abort", off); ac.abort(); }
      };
      const mine = line.then(go, go); line = mine.catch(() => {}); return mine;
    }
    const json = (s) => { try { return JSON.parse(s); } catch (e) { throw miss("bad", "not JSON"); } };
    return {
      stats, get last() { return held && held.list; },
      /** The list of the maps; asked for again after ten minutes where a newer map than its last could be wanted, else after a day. */
      async list(ms, signal) {
        const age = held ? now() - held.at : Infinity, end = held ? held.list[held.list.length - 1].t : 0;
        if (held && age >= 0 && age < (ms > end + NEAR ? 10 * MIN : DAY)) return held.list;
        const list = listOf(json(await get(LIST, 4e6, signal))); held = { list, at: now() }; return list;
      },
      /** A map of the list; the last 24 stay in memory (0.1 MB each). */
      async map(e, signal) {
        if (maps.has(e.t)) { const g = maps.get(e.t); maps.delete(e.t); maps.set(e.t, g); return g; }
        const g = readGloTEC(json(await get(e.url, 12e6, signal)));
        if (Math.abs(g.time - e.t) > MIN) throw miss("bad", "a map of another time");
        maps.set(e.t, g); if (maps.size > 24) maps.delete(maps.keys().next().value);
        return g;
      },
      /** The newest D-RAP map, asked for again after two minutes. */
      async radio(signal) {
        if (drap && now() - drap.at >= 0 && now() - drap.at < 2 * MIN) return drap.g;
        const g = readDRAP(await get(DRAP, 4e5, signal)); drap = { g, at: now() }; return g;
      },
    };
  }

  const api = { create, listOf, readGloTEC, readDRAP, gridOf, at, known, flagAt, pick, miss, HOST, LIST, DRAP, NEAR, LATE, LIVE, QUANTITIES };
  root.IonoData = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window === "undefined" ? globalThis : window);

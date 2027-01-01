/* Where the aurora is, from how far it can be seen, and whether it is dark there: the arithmetic of the present's globe
 * (js/now-globe.js), with no page in it, so tools/aurora_now_check.js can run it in node.
 *
 * The forecast is NOAA SWPC's OVATION (services.swpc.noaa.gov/json/ovation_aurora_latest.json): the chance of aurora
 * overhead, percent, on a 1° grid, for the time the wind measured at L1 reaches Earth (30 to 90 minutes ahead).
 *
 * From where it can be seen is the rule of Case, MacDonald and Viereck (2016, Space Weather 14, 198, doi:10.1002/2015SW001320),
 * their equation 5: the aurora's edge toward the equator is where OVATION gives 18 % (an energy flux of 1 erg cm⁻² s⁻¹, about
 * where aurora becomes visible), and it may be seen from 8° farther. It agreed with 91 % of the reports by aurora watchers of
 * March and April 2015 that the paper compared it with. They count the 8° along the meridian; here it is 8° in any direction (890 km), so aurora in the
 * northeast counts too. NOAA says the same more roughly: from as much as 1,000 km, when it is bright (spaceweather.gov, Tips
 * on viewing the aurora). Aurora at 110 km stands 3° above the horizon at 890 km. Cloud is not in it.
 *
 * What is said of a place, the towns in sight and the line all go by NOAA's own numbers, cell by cell (forecast). Only the light
 * that is drawn goes by a smoothed copy of them (field).
 *
 * Where there is no forecast (another time of the strip, or no answer) the oval of Starkov (1994) that is typical for a Kp stands
 * in, its shape given by js/hsoview.js (starkov). From G1 on the same 8° are then measured from its edge toward the equator (a
 * lower Kp's oval is faint, and is not said to be in sight). That is a rough guide by Kp alone, not the rule of Case et al., and
 * every text and the line itself says so.
 */
(function (root) {
  "use strict";
  const DEG = Math.PI / 180, RE = 6371.2, H_KM = 110;
  /** The chance (percent) from which a place counts as under the aurora, and how far off it can be seen, degrees and km. */
  const AURORA_AT = 18, SIGHT_DEG = 8, SIGHT_KM = SIGHT_DEG * DEG * RE;
  /** The Sun this far below the horizon (degrees): dark enough for faint aurora (nautical dusk), and for bright aurora; and where it
   *  sets, its radius and the air's bending counted. Between the last two it is twilight, too bright for aurora but not day. */
  const DARK = -12, DUSK = -6, SET = -0.833;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const wrap = (lon) => ((lon % 360) + 540) % 360 - 180;

  // ───────────────────────── OVATION ─────────────────────────
  const tag = (s) => (typeof s === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?Z?$/.test(s) ? Date.parse(s.replace(/Z?$/, "Z")) : NaN);
  /** A cell's number: a number, or a text that is one from end to end. NaN for a blank, false, true, null or a list, of which + makes 0 or 1. */
  const cell = (x) => (typeof x === "number" ? x : typeof x === "string" && /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i.test(x) ? +x : NaN);
  /** (Every place from 30° to the pole, the part that is used, must have its number: one that is absent, empty or not 0 to 100 is not
   *  a chance of 0 %, and an answer with such a hole is refused like any other that is not a grid. So is one that gives a place two
   *  different numbers.)
   *  NOAA's answer → { obs, at (the time it is for), p: Uint8Array [lon 0…359][lat −90…90], north, south (their highest) }. */
  function ovation(j) {
    const obs = tag(j && j["Observation Time"]), at = tag(j && j["Forecast Time"]), rows = j && j.coordinates, form = j && j["Data Format"];
    if (!isFinite(obs) || !isFinite(at) || !Array.isArray(rows) || rows.length < 60000) throw new Error("not an OVATION grid");
    // the columns as NOAA names them, and by what they hold: a latitude never passes 90, the longitudes go round the globe
    if (form !== undefined && !/^\W*longitude\W+latitude\W+aurora\W*$/i.test(String(form))) throw new Error("OVATION's columns changed");
    let east = -Infinity, far = 0;
    for (const r of rows) { const lon = cell(r[0]), lat = Math.abs(cell(r[1])); if (lon > east) east = lon; if (lat > far) far = lat; }
    if (!(east > 350 && far <= 90)) throw new Error("OVATION's columns changed");
    const p = new Uint8Array(360 * 181), has = new Float64Array(360 * 181).fill(NaN);   // (has: as sent)
    const top = { 1: { p: 0, lat: NaN, lon: NaN }, "-1": { p: 0, lat: NaN, lon: NaN } };
    for (const r of rows) {
      const lon = cell(r[0]), lat = cell(r[1]), v = cell(r[2]);
      if (!(lon >= 0 && lon < 360 && lat >= -90 && lat <= 90 && v >= 0 && v <= 100)) continue;
      const c = Math.round(v), sg = lat < 0 ? -1 : 1;
      const k = Math.round(lon) * 181 + Math.round(lat) + 90;
      if (has[k] >= 0 && has[k] !== v) throw new Error("OVATION's grid has two numbers for one place");
      p[k] = c; has[k] = v;
      if (Math.abs(lat) > 35 && c > top[sg].p) top[sg] = { p: c, lat, lon: wrap(lon) };
    }
    for (let i = 0; i < 360; i++) for (let a = LAT0; a <= 90; a++) if (isNaN(has[i * 181 + 90 + a]) || isNaN(has[i * 181 + 90 - a])) throw new Error("OVATION's grid has holes");
    return { obs, at, p, north: top[1], south: top[-1] };
  }
  const chance = (g, lat, lon) => g.p[(((Math.round(lon) % 360) + 360) % 360) * 181 + clamp(Math.round(lat), -90, 90) + 90];

  /** The light for a chance, p percent → [red, green, blue 0–255, opacity 0–1]: nothing below 1.5 %, a dim green for a faint
   *  chance, a full one at 50 % and pale at 90 % and more. The key beside the globe is drawn with it (10, 50 and 90 %). */
  function light(p) {
    if (!(p > 1.5)) return [0, 0, 0, 0];
    const q = Math.min(100, p), u = Math.min(1, q / 50), v = Math.max(0, (q - 50) / 50);
    return [30 + 48 * u + 118 * v, 184 + 56 * u + 12 * v, 104 + 18 * u + 34 * v, (0.14 + 0.76 * Math.pow(q / 100, 0.72)) * Math.min(1, (p - 1.5) / 5)];
  }
  /** The highest chance where the sky is dark enough to see it: { p, lat, lon }, p 0 when there is none. dark(lat, lon). */
  function darkTop(g, sg, dark) {
    let best = { p: 0, lat: NaN, lon: NaN };
    for (let i = 0; i < 360; i++) for (let a = 36; a <= 90; a++) { const p = g.p[i * 181 + sg * a + 90]; if (p > best.p && dark(sg * a, i)) best = { p, lat: sg * a, lon: wrap(i) }; }
    return best;
  }

  /**
   * A field on the 1° grid (`at(lonIndex, latIndex)` → percent) as a finer one ready to draw: [lon 0…360) × [|lat| 30…90],
   * `K` samples a degree, smoothed over a degree or two so OVATION's bins do not show. One per hemisphere. It is for drawing
   * alone: it lowers a narrow arc, so no answer about a place comes from it.
   */
  const K = 3, LAT0 = 30, NLON = 360 * K, NLAT = (90 - LAT0) * K + 1;
  function field(at) {
    const out = {};
    for (const sg of [1, -1]) {
      const raw = new Float32Array(360 * 61);
      for (let i = 0; i < 360; i++) for (let j = 0; j <= 60; j++) raw[i * 61 + j] = at(i, 90 + sg * (30 + j));
      // smoothed: along longitude ±3°, along latitude ±1°
      const a = new Float32Array(raw.length), b = new Float32Array(raw.length), wl = [0.06, 0.12, 0.2, 0.24, 0.2, 0.12, 0.06];
      for (let i = 0; i < 360; i++) for (let j = 0; j <= 60; j++) { let s = 0; for (let k = -3; k <= 3; k++) s += wl[k + 3] * raw[((i + k + 360) % 360) * 61 + j]; a[i * 61 + j] = s; }
      for (let i = 0; i < 360; i++) for (let j = 0; j <= 60; j++) b[i * 61 + j] = 0.25 * a[i * 61 + Math.max(0, j - 1)] + 0.5 * a[i * 61 + j] + 0.25 * a[i * 61 + Math.min(60, j + 1)];
      // finer, by a cubic B-spline (no overshoot, no diamond pattern)
      const B = (t) => { const u = 1 - t; return [u * u * u / 6, (3 * t * t * t - 6 * t * t + 4) / 6, (3 * u * u * u - 6 * u * u + 4) / 6, t * t * t / 6]; };
      const fine = new Float32Array(NLON * NLAT), Ws = Array.from({ length: K }, (_, k) => B(k / K));
      for (let i = 0; i < NLON; i++) {
        const i0 = Math.floor(i / K), wi = Ws[i % K];
        for (let j = 0; j < NLAT; j++) {
          const j0 = Math.floor(j / K), wj = Ws[j % K];
          let s = 0;
          for (let m = 0; m < 4; m++) { const c = ((i0 + m - 1 + 360) % 360) * 61; for (let n = 0; n < 4; n++) s += wi[m] * wj[n] * b[c + clamp(j0 + n - 1, 0, 60)]; }
          fine[i * NLAT + j] = s;
        }
      }
      let lowest = 90;                                     // the lowest |latitude| with anything to draw
      for (let i = 0; i < NLON; i++) for (let j = 0; j < NLAT; j++) if (fine[i * NLAT + j] >= 2.5) { lowest = Math.min(lowest, LAT0 + j / K); break; }
      out[sg] = { fine, lowest };
    }
    return out;
  }
  /** That field at a place (|lat| ≥ 30), percent, between its samples. */
  function sample(F, lat, lon) {
    const S = F[lat < 0 ? -1 : 1], y = (Math.abs(lat) - LAT0) * K;
    if (y < 0) return 0;
    const x = (((lon % 360) + 360) % 360) * K, i = Math.floor(x), j = Math.min(Math.floor(y), NLAT - 2), u = x - i, v = y - j, a = (i % NLON) * NLAT, b = ((i + 1) % NLON) * NLAT, f = S.fine;
    return (f[a + j] * (1 - v) + f[a + j + 1] * v) * (1 - u) + (f[b + j] * (1 - v) + f[b + j + 1] * v) * u;
  }

  /** The cells of NOAA's grid, on one side of the globe, that count as under the aurora: [{ la, lo, q (unit vector) }]. */
  function under(g, sg) {
    const out = [];
    for (let i = 0; i < 360; i++) for (let a = LAT0; a <= 90; a++) if (chance(g, sg * a, i) >= AURORA_AT) out.push({ la: sg * a, lo: i, q: unit(sg * a, i) });
    return out;
  }
  /** The aurora's equatorward edge for each degree of longitude east of Greenwich: the lowest |latitude| of those cells, NaN
   *  where there is none. */
  function edge(C) {
    const out = new Float64Array(360).fill(NaN);
    for (const c of C) if (!(Math.abs(c.la) >= out[c.lo])) out[c.lo] = Math.abs(c.la);
    return out;
  }
  /** That edge as it is drawn: between two cells where the chance passes 18 %, and eased over ±4° so that the grid's degrees do not make steps. |latitude| for each
   *  degree of longitude, NaN where there is none or where the stretch with one is shorter than 1,000 km (a few cells at 18 % are no edge). */
  function outline(g, sg, E) {
    const raw = new Float64Array(360).fill(NaN), out = new Float64Array(360).fill(NaN);
    for (let i = 0; i < 360; i++) {
      const a = E[i];
      if (!isFinite(a)) continue;
      const p = chance(g, sg * a, i), q = a > LAT0 ? chance(g, sg * (a - 1), i) : p;
      raw[i] = p > q ? a - (p - AURORA_AT) / (p - q) : a;
    }
    for (let i = 0; i < 360; i++) {
      if (!isFinite(raw[i])) continue;
      let s = 0, n = 0, km = 0;
      const long = (j) => 111.2 * Math.cos(raw[j] * Math.PI / 180);
      for (let k = -4; k <= 4; k++) { const v = raw[(i + k + 360) % 360]; if (isFinite(v) && Math.abs(v - raw[i]) < 6) { const w = 5 - Math.abs(k); s += w * v; n += w; } }
      for (let k = 0; k < 360 && km < 1000 && isFinite(raw[(i + k) % 360]); k++) km += long((i + k) % 360);
      for (let k = 1; k < 360 && km < 1000 && isFinite(raw[(i - k + 360) % 360]); k++) km += long((i - k + 360) % 360);
      if (km >= 1000) out[i] = s / n;
    }
    return out;
  }
  /** The |latitude| nearest the equator that a line has where dark(lat, lon) says so, null where it has none there. */
  function lowestIn(L, sg, dark) {
    let low = null;
    for (let i = 0; i < 360; i++) if (isFinite(L[i]) && (low === null || L[i] < low) && dark(sg * L[i], i)) low = L[i];
    return low;
  }
  /** The whole degree that is said of a |latitude| to which the aurora, or the line it can be seen from, comes down: toward the pole, so that no more is said than the model gives.
   *  (54 − 8 comes out as 45.99999999999992 or as 46.00000000000001: both are 46.) */
  const degree = (low) => Math.ceil(low - 1e-6);
  /** From how far places can be seen: for each degree of longitude the lowest |latitude| within `km` of any of them, NaN where
   *  none is. P: [|latitude|, degree of longitude] each. (A circle of angular radius g about (φ, λ) reaches down to φ′ at Δλ,
   *  where sin φ sin φ′ + cos φ cos φ′ cos Δλ = cos g.) */
  function lowest(P, km = SIGHT_KM) {
    const g = km / RE, cg = Math.cos(g), out = new Float64Array(360).fill(NaN);
    for (const [la, i] of P) {
      const ph = la * DEG, sp = Math.sin(ph), cp = Math.cos(ph), reach = Math.sin(g) / cp, m = reach >= 1 ? 180 : Math.floor(Math.asin(reach) / DEG);
      for (let d = -m; d <= m; d++) {
        const c = cp * Math.cos(d * DEG), R = Math.hypot(sp, c), x = cg / R;
        if (x > 1) continue;
        const lat = (Math.atan2(sp, c) - Math.acos(x)) / DEG, k = (i + d + 360) % 360;
        if (!(lat >= out[k])) out[k] = lat;
      }
    }
    return out;
  }
  /** That line for the cells of a forecast (under). It is not eased: a place just inside it is one whose card has the aurora in
   *  sight. (A cell with others beside it and toward the equator adds nothing to the line, and is passed over.) */
  function forecastLine(C) {
    const at = new Set(C.map(c => c.lo * 91 + Math.abs(c.la))), has = (i, a) => at.has(((i + 360) % 360) * 91 + a);
    return lowest(C.map(c => [Math.abs(c.la), c.lo]).filter(([a, i]) => !(has(i, a - 1) && has(i - 1, a) && has(i + 1, a))));
  }
  /** And for the edge of the oval typical for a Kp (ovalEdge), eased over ±4° so that single degrees do not make steps. */
  function sightLine(E, km = SIGHT_KM) {
    const out = lowest([...E].map((la, i) => [la, i]).filter(([la]) => isFinite(la)), km), s = new Float64Array(360).fill(NaN);
    for (let i = 0; i < 360; i++) {
      if (!isFinite(out[i])) continue;
      let a = 0, n = 0;
      for (let k = -4; k <= 4; k++) { const v = out[(i + k + 360) % 360]; if (isFinite(v)) { const w = 5 - Math.abs(k); a += w * v; n += w; } }
      s[i] = a / n;
    }
    return s;
  }

  /** A line as it is drawn. NOAA's grid has cells of 1°: the line 8° from them is made of arcs about single cells, which meet in corners, and corners is what a reader saw of it.
   *  Here it is bent as little as it can be (the least sum of its second differences squared) while no point of it moves by more than `most` degrees on the ground, less than half a cell.
   *  What is said of a place, the number in a name and the towns in sight do not go by it. */
  function smooth(L, most = 0.45) {
    const n = 360, at = (v, i) => v[(i + n) % n], room = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = at(L, i - 1), b = at(L, i + 1), d = isFinite(a) && isFinite(b) ? (b - a) / 2 : isFinite(a) ? L[i] - a : isFinite(b) ? b - L[i] : 0;
      room[i] = most * Math.min(3, Math.hypot(1, d / Math.cos(L[i] * DEG)));   // (where it runs steeply a degree of latitude is a small step off it)
    }
    let v = Float64Array.from(L), w = new Float64Array(n);
    const bend = new Float64Array(n);
    for (let k = 0; k < 600; k++) {
      for (let i = 0; i < n; i++) { const x = at(v, i - 1) - 2 * v[i] + at(v, i + 1); bend[i] = isFinite(x) ? x : 0; }
      for (let i = 0; i < n; i++) w[i] = isFinite(L[i]) ? clamp(v[i] - (at(bend, i - 1) - 2 * bend[i] + at(bend, i + 1)) / 16, L[i] - room[i], L[i] + room[i]) : NaN;
      [v, w] = [w, v];
    }
    return v;
  }

  /** NOAA's grid (ovation) made ready to draw and to ask: { g, at, obs, F (field, for the light alone), and from its own cells
   *  under, edge, outline (the edge between the cells), said (the cells' own edge where that is drawn: a latitude is said by it), sight, line (outline and sight as they are drawn, smooth; each for 1 and −1) and near: the names of the towns under the aurora or in sight of it }. */
  function forecast(g) {
    const out = { g, at: g.at, obs: g.obs, F: field((i, j) => g.p[i * 181 + j]), under: {}, edge: {}, outline: {}, said: {}, sight: {}, line: {} };
    for (const sg of [1, -1]) { const C = out.under[sg] = under(g, sg); out.edge[sg] = edge(C); out.outline[sg] = outline(g, sg, out.edge[sg]); out.said[sg] = out.edge[sg].map((a, i) => (isFinite(out.outline[sg][i]) ? a : NaN)); out.sight[sg] = forecastLine(C); out.line[sg] = { over: smooth(out.outline[sg]), sight: smooth(out.sight[sg]) }; }
    out.near = new Set(TOWNS.filter(t => aurora(out, t[1], t[2]).state !== "far").map(t => t[0]));
    return out;
  }
  /** From where a forecast's aurora can be seen, for each side of the globe: { low: the |latitude| nearest the equator, null where
   *  none is; over: that of the aurora itself, a cell of NOAA's (until 2026-12-31 of the line between two, which went by up to a degree more than NOAA gives), null where it has no edge in the dark; top: the highest chance in the dark; any: the highest at all }. Dark now and at the forecast's time: the two are up
   *  to 90 minutes apart. It changes as the Earth turns, so it is asked for again while a forecast stands. */
  function reach(X, now) {
    const dark = darkAt([now, X.at]), out = {};
    for (const sg of [1, -1]) {
      out[sg] = { low: lowestIn(X.sight[sg], sg, dark), over: lowestIn(X.said[sg], sg, dark), top: darkTop(X.g, sg, dark), any: sg > 0 ? X.g.north : X.g.south };
    }
    return out;
  }
  /** The towns of one side (sg 1 or −1) in the dark and within sight, the highest chance first: their names. By the same rule as a
   *  place's card (place), so a town too far on the aurora's poleward side is not named either. */
  function townsInSight(X, sg, now) {
    const dark = darkAt([now, X.at]);
    return TOWNS.filter(t => (t[1] < 0) === (sg < 0) && X.near.has(t[0]) && dark(t[1], t[2]))
      .map(t => ({ t, p: chance(X.g, t[1], t[2]) })).sort((a, b) => b.p - a.p || a.t[3] - b.t[3]).map(x => x.t[0]);
  }

  // ───────────────────────── distances on the ground ─────────────────────────
  const unit = (lat, lon) => { const a = lat * DEG, b = lon * DEG, c = Math.cos(a); return [c * Math.cos(b), c * Math.sin(b), Math.sin(a)]; };
  /** The great circle between two places, km. */
  const km = (la1, lo1, la2, lo2) => { const p = unit(la1, lo1), q = unit(la2, lo2); return RE * Math.acos(clamp(p[0] * q[0] + p[1] * q[1] + p[2] * q[2], -1, 1)); };
  /** The direction from the first place to the second, degrees east of north. */
  function bearing(la1, lo1, la2, lo2) {
    const a = la1 * DEG, b = la2 * DEG, d = (lo2 - lo1) * DEG;
    return (Math.atan2(Math.sin(d) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)) / DEG + 360) % 360;
  }
  const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
  const compass = (deg) => COMPASS[Math.round(deg / 45) % 8];
  /** The place at an angle g [rad] along the ground from another, toward a bearing [deg]: [lat, lon]. */
  function along(lat, lon, az, g) {
    const a = lat * DEG, b = az * DEG, s = Math.sin(a) * Math.cos(g) + Math.cos(a) * Math.sin(g) * Math.cos(b);
    return [Math.asin(clamp(s, -1, 1)) / DEG, lon + Math.atan2(Math.sin(b) * Math.sin(g) * Math.cos(a), Math.cos(g) - Math.sin(a) * s) / DEG];
  }
  /** How high aurora at 110 km stands above the horizon at a distance on the ground, degrees. */
  const elevation = (d) => { const g = d / RE; return g < 1e-9 ? 90 : Math.atan2(Math.cos(g) - RE / (RE + H_KM), Math.sin(g)) / DEG; };

  // ───────────────────────── the Sun and the Moon (Astronomical Almanac's low-precision formulas: Sun 0.01°, Moon 0.3°) ─────────────────────────
  const sind = (d) => Math.sin(d * DEG), cosd = (d) => Math.cos(d * DEG);
  const dayOf = (ms) => (ms - Date.UTC(2000, 0, 1, 12)) / 864e5;
  const gmst = (n) => 280.46061837 + 360.98564736629 * n;
  function sunEcl(n) { const g = 357.528 + 0.9856003 * n; return 280.460 + 0.9856474 * n + 1.915 * sind(g) + 0.020 * sind(2 * g); }
  function moonEcl(n) {
    const T = n / 36525;
    return { lon: 218.32 + 481267.881 * T + 6.29 * sind(135.0 + 477198.87 * T) - 1.27 * sind(259.3 - 413335.36 * T) + 0.66 * sind(235.7 + 890534.22 * T)
                  + 0.21 * sind(269.9 + 954397.74 * T) - 0.19 * sind(357.5 + 35999.05 * T) - 0.11 * sind(186.5 + 966404.03 * T),
             lat: 5.13 * sind(93.3 + 483202.02 * T) + 0.28 * sind(228.2 + 960400.89 * T) - 0.28 * sind(318.3 + 6003.15 * T) - 0.17 * sind(217.6 - 407332.21 * T),
             par: 0.9508 + 0.0518 * cosd(135.0 + 477198.87 * T) + 0.0095 * cosd(259.3 - 413335.36 * T) + 0.0078 * cosd(235.7 + 890534.22 * T) + 0.0028 * cosd(269.9 + 954397.74 * T) };
  }
  /** Ecliptic of date → the place on Earth it stands over: { lat, lon }. */
  function over(lam, bet, n) {
    const eps = 23.439 - 4e-7 * n, x = cosd(bet) * cosd(lam), y = cosd(eps) * cosd(bet) * sind(lam) - sind(eps) * sind(bet), z = sind(eps) * cosd(bet) * sind(lam) + cosd(eps) * sind(bet);
    return { lat: Math.asin(clamp(z, -1, 1)) / DEG, lon: wrap(Math.atan2(y, x) / DEG - gmst(n)) };
  }
  const sunOver = (ms) => { const n = dayOf(ms); return over(sunEcl(n), 0, n); };
  const moonOver = (ms) => { const n = dayOf(ms), m = moonEcl(n); return over(m.lon, m.lat, n); };
  const height = (lat, lon, s) => Math.asin(clamp(sind(lat) * sind(s.lat) + cosd(lat) * cosd(s.lat) * cosd(lon - s.lon), -1, 1)) / DEG;
  /** The Sun's height at a place, degrees (no refraction). */
  const sunHeight = (lat, lon, ms) => height(lat, lon, sunOver(ms));
  /** (lat, lon) → whether the Sun is lower than `limit` there at every one of these times. */
  const darkAt = (times, limit = DUSK) => { const S = times.map(sunOver); return (lat, lon) => S.every(s => height(lat, lon, s) < limit); };
  /** The Moon's height at a place, degrees, its parallax taken off; and how much of its disc is lit, 0 to 1. */
  function moonAt(lat, lon, ms) {
    const n = dayOf(ms), m = moonEcl(n), h = height(lat, lon, over(m.lon, m.lat, n));
    return { height: h - m.par * cosd(h), lit: (1 - cosd(m.lat) * cosd(m.lon - sunEcl(n))) / 2 };
  }
  /** When the Sun next passes `limit` at a place after ms (looking two days ahead), or null: { ms, down }. */
  function nextPass(lat, lon, ms, limit = DARK) {
    const step = 5 * 60e3;
    let h0 = sunHeight(lat, lon, ms);
    for (let t = ms + step; t <= ms + 48 * 3600e3; t += step) {
      const h1 = sunHeight(lat, lon, t);
      if ((h0 < limit) !== (h1 < limit)) return { ms: t - step * (h1 - limit) / (h1 - h0), down: h1 < limit };
      h0 = h1;
    }
    return null;
  }

  // ───────────────────────── the oval that is typical for a Kp ─────────────────────────
  /** The dipole's pole in the north at a time: the first degree of IGRF-14 [nT] at 2025.0 with its change a year, as in the app. (It was that of 2025.0, and the
   *  dotted line lay up to 0.2° from the app's two years later.) */
  function pole(ms) {
    const y = (ms - Date.UTC(2025, 0, 1)) / 31556952e3, g10 = -29350 + 12.6 * y, g11 = -1410.3 + 10 * y, h11 = 4545.5 - 21.5 * y;
    return { lat: Math.atan2(-g10, Math.hypot(g11, h11)) / DEG, lon: Math.atan2(-h11, -g11) / DEG };
  }
  /** The dipole's frame at a time: its axis z, and x toward the Sun's meridian, so that angles about z are magnetic local time. */
  function dipole(ms) {
    const s = sunOver(ms), N = pole(ms), z = unit(N.lat, N.lon), sun = unit(s.lat, s.lon), k = sun[0] * z[0] + sun[1] * z[1] + sun[2] * z[2];
    const x = sun.map((v, i) => v - k * z[i]), n = Math.hypot(...x), X = x.map(v => v / n);
    return { z, x: X, y: [z[1] * X[2] - z[2] * X[1], z[2] * X[0] - z[0] * X[2], z[0] * X[1] - z[1] * X[0]] };
  }
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  /** Magnetic latitude [deg] and local time [h] of a place in that frame. */
  function magnetic(D, lat, lon) { const p = unit(lat, lon); return { lat: Math.asin(clamp(dot3(p, D.z), -1, 1)) / DEG, mlt: (Math.atan2(dot3(p, D.y), dot3(p, D.x)) / DEG / 15 + 36) % 24 }; }
  /** Its edges, colatitude [deg] every quarter of an hour of magnetic local time: { inner, outer }. starkov(k, mlt, kp): js/hsoview.js's. */
  const ring = (kp, starkov) => { const of = (k) => Float64Array.from({ length: 96 }, (_, i) => starkov(k, i / 4, kp, null)); return { inner: of(0), outer: of(1) }; };
  const on = (edge, mlt) => { const x = ((mlt % 24) + 24) % 24 * 4, i = Math.floor(x), u = x - i; return edge[i % 96] * (1 - u) + edge[(i + 1) % 96] * u; };
  /** Its edge toward the equator, as edge() gives the forecast's: the |latitude| for each degree of longitude, NaN where none. */
  function ovalEdge(ms, kp, starkov, sg) {
    const D = dipole(ms), O = ring(kp, starkov).outer, out = new Float64Array(360).fill(NaN);
    for (let i = 0; i < 360; i++) {
      let was = NaN;
      for (let a = LAT0; a <= 90; a += 0.5) {
        const m = magnetic(D, sg * a, i), off = (90 - sg * m.lat) - on(O, m.mlt);   // above 0: still equatorward of the oval
        if (off <= 0) { out[i] = isFinite(was) ? a - 0.5 * -off / (was - off) : a; break; }
        was = off;
      }
    }
    return out;
  }
  /** From which Kp on that oval is said to be seen from afar: a minor storm's. */
  const SEEN_KP = 4.66;
  /** NOAA's Kp forecast where it takes the aurora farther than the present: its highest three hours of those that run or come in the next three days, the first of
   *  them where several are as high: { t (they begin), kp }. null where that is less than a minor storm's Kp, or not above the present's.
   *  blocks: [{ t, k }], hours of three; kpNow: the present's, NaN where it is not known. */
  function ahead(blocks, now, kpNow) {
    const B = 3 * 3600e3;
    let best = null;
    for (const b of blocks || []) if (b.t + B > now && b.t < now + 72 * 3600e3 && b.k >= SEEN_KP && (!best || b.k > best.k)) best = b;
    return best && !(best.k <= kpNow + 0.3) ? { t: best.t, kp: best.k } : null;
  }
  /** From how far that aurora may be seen on one side of the globe, by the oval typical for its Kp, where the Sun is 6° or more below the horizon in the middle of those
   *  hours: { t, kp, sight (as sightLine), dark, low }, null where it is dark nowhere along it. */
  function aheadLine(b, sg, starkov) {
    const mid = b.t + 1.5 * 3600e3, sight = sightLine(ovalEdge(mid, b.kp, starkov, sg)), dark = darkAt([mid]), low = lowestIn(sight, sg, dark);
    return low === null ? null : { ...b, sight, dark, low };
  }
  /** What that oval means for one place: { state: "over" | "sight" | "faint" (within 8°, but its Kp is low) | "far", km, bearing, toward, high } (the nearest point of its edge). */
  function ovalPlace(lat, lon, ms, kp, starkov, R = ring(kp, starkov), D = dipole(ms)) {
    const sg = lat < 0 ? -1 : 1, m = magnetic(D, lat, lon), sgm = m.lat < 0 ? -1 : 1, colat = 90 - Math.abs(m.lat);
    if (colat <= on(R.outer, m.mlt) && colat >= on(R.inner, m.mlt)) return { state: "over", km: 0, bearing: sg > 0 ? 0 : 180, toward: sg > 0 ? "north" : "south", high: 90 };
    const E = colat > on(R.outer, m.mlt) ? R.outer : R.inner, sp = Math.sin(colat * DEG), cp = Math.cos(colat * DEG);
    let best = { c: -2 };
    for (let i = 0; i < 96; i++) { const e = E[i] * DEG, c = cp * Math.cos(e) + sp * Math.sin(e) * Math.cos((i / 4 - m.mlt) * 15 * DEG); if (c > best.c) best = { c, e, mlt: i / 4 }; }
    const a = (best.mlt * 15 - 180) * DEG, s = Math.sin(best.e), v = [s * Math.cos(a), s * Math.sin(a), sgm * Math.cos(best.e)], q = [0, 1, 2].map(k => v[0] * D.x[k] + v[1] * D.y[k] + v[2] * D.z[k]);
    const d = RE * Math.acos(clamp(best.c, -1, 1)), b = bearing(lat, lon, Math.asin(clamp(q[2], -1, 1)) / DEG, Math.atan2(q[1], q[0]) / DEG);
    return { state: d > SIGHT_KM ? "far" : kp >= SEEN_KP ? "sight" : "faint", km: d, bearing: b, toward: compass(b), high: elevation(d) };
  }
  /** The hours of the night that runs at a place, or of its next one: { from, to (a day later at most), now: it is dark there already, all: it stays dark }, null
   *  where it does not get dark within two days. */
  function nightOf(lat, lon, ms) {
    const dark = sunHeight(lat, lon, ms) < DARK, first = dark ? null : nextPass(lat, lon, ms, DARK);
    if (!dark && !first) return null;
    const from = dark ? ms : first.ms, end = nextPass(lat, lon, from + 5 * 60e3, DARK);
    return { from, to: Math.min(end && !end.down ? end.ms : Infinity, from + 24 * 3600e3), now: dark, all: !(end && !end.down) };
  }
  /** The night a place has now, or its next one: { from, to, now: it is dark there already, best: { state, kp, a, b }: ovalPlace's best answer in it,
   *  the first and last hour of the longest stretch with it and the highest Kp in that stretch, kp: the highest Kp NOAA forecasts in the night, gaps: the parts of the night
   *  for which there is no Kp, [{ from, to }] }, null where it does not get
   *  dark within two days, and `best` null where NOAA's forecast does not reach. Looked at every full and half hour. kpAt(ms) → { kp } or null.
   *  (Around the present kpAt has the present's own Kp. Where only that one is missing there is no gap: the forecast has those three hours. Nor does it stand for the next three hours where they have none.) */
  function tonight(lat, lon, ms, kpAt, starkov) {
    const N = nightOf(lat, lon, ms);
    if (!N) return null;
    const { from, to } = N, rank = { far: 0, faint: 1, sight: 2, over: 3 }, rings = new Map(), out = { ...N, best: null, kp: NaN, hours: [], gaps: [] };   // hours: the times looked at when it may be overhead or in sight
    const MIN = 60e3, B = 180 * MIN, lacks = (a, b) => b > a && !kpAt(Math.max(b - 1, Math.min(ms + 6 * MIN, (Math.floor(a / B) + 1) * B - 1)));
    let run = null;                                            // the stretch of hours with one answer; of the best answer's the longest stands
    for (let t = from, half = 30 * MIN, next; t <= to; t = next) {
      next = (Math.floor(t / half) + 1) * half;
      const end = Math.min(next, to), k = t > ms && t <= ms + 5 * MIN && lacks(t, end) ? null : kpAt(t), last = out.gaps[out.gaps.length - 1];
      if (!k) { run = null; if (lacks(t, end)) { if (last && last.to === t) last.to = end; else out.gaps.push({ from: t, to: end }); } continue; }
      if (!rings.has(k.kp)) rings.set(k.kp, ring(k.kp, starkov));
      const o = { ...ovalPlace(lat, lon, t, k.kp, starkov, rings.get(k.kp)), kp: k.kp };
      if (!(out.kp >= k.kp)) out.kp = k.kp;
      if (rank[o.state] > 1) out.hours.push(t);
      if (run && rank[run.state] === rank[o.state]) { run.b = t; if (o.kp > run.kp) run.kp = o.kp; } else run = { state: o.state, kp: o.kp, a: t, b: t };
      const was = out.best;
      if (!was || rank[run.state] > rank[was.state] || (rank[run.state] === rank[was.state] && run.b - run.a > was.b - was.a)) out.best = run;
    }
    out.gaps = out.gaps.filter(g => g.to - g.from > 5 * MIN);   // (less than that is the end of the three hours that run, or of the night)
    return out;
  }

  /** The nearest of a forecast's cells under the aurora (under) to a place: { la, lo, km }, or null where there is none. */
  function nearest(C, lat, lon) {
    const u = unit(lat, lon);
    let best = null, top = -2;
    for (const x of C) { const c = u[0] * x.q[0] + u[1] * x.q[1] + u[2] * x.q[2]; if (c > top) { top = c; best = x; } }
    return best && { la: best.la, lo: best.lo, km: RE * Math.acos(clamp(top, -1, 1)) };
  }
  /** Under the aurora ("over"), in sight of it ("sight") or not ("far"), by the chance at a place and the nearest place under it.
   *  (A millimeter is given: the arithmetic of a distance of exactly 8° comes out a hair above it or below.) */
  const seen = (chance, near) => (chance >= AURORA_AT ? "over" : near && near.km <= SIGHT_KM + 1e-6 ? "sight" : "far");
  /** That for a place by a forecast: { chance: NOAA's own of the nearest cell, near, state }. Its own side's oval counts: the other
   *  one is a third of the globe away. */
  function aurora(X, lat, lon) { const p = chance(X.g, lat, lon), near = nearest(X.under[lat < 0 ? -1 : 1], lat, lon); return { chance: p, near, state: seen(p, near) }; }

  /**
   * What the forecast means for one place: under the aurora ("over"), in sight of it ("sight") or not ("far"), with the
   * nearest point of the aurora { km, bearing, toward, high }, the light there ("dark", "dusk", "bright" twilight, "day") and the Moon.
   * X: the forecast (forecast), or null: only the light.
   */
  function place(X, lat, lon, ms) {
    const out = { lat, lon, aurora: null, near: null, sun: sunHeight(lat, lon, ms), moon: moonAt(lat, lon, ms) };
    out.light = out.sun < DARK ? "dark" : out.sun < DUSK ? "dusk" : out.sun < SET ? "bright" : "day";
    out.next = nextPass(lat, lon, ms, DARK);
    if (!X) return out;
    const { chance, near: best, state } = aurora(X, lat, lon);
    if (best) {
      const b = bearing(lat, lon, best.la, best.lo);
      out.near = { km: best.km, bearing: b, toward: compass(b), high: elevation(best.km) };
    }
    out.chance = chance; out.aurora = state;
    return out;
  }

  /** A town of this page's list by its name, or the beginning of it where only one begins so; case, accents and dots do not count. */
  const plain = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ø/gi, "o").replace(/[’'.]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  function findTown(s) {
    const n = plain(String(s).replace(/,.*/, ""));
    if (n.length < 2) return null;
    const all = TOWNS.concat(MORE), hit = all.filter(t => plain(t[0]) === n), near = hit.length ? hit : all.filter(t => plain(t[0]).startsWith(n));
    return near.length === 1 ? { name: near[0][0], lat: near[0][1], lon: near[0][2] } : null;
  }
  /** A place typed by hand: "52.4, -113.5", "52.4 N 113.5 W", "52.4° S, 170 E". null when it is not one. */
  function parsePlace(s) {
    const m = /^\s*([+\-−]?\d{1,2}(?:\.\d+)?)\s*°?\s*([NnSs])?\s*[,;\s]\s*([+\-−]?\d{1,3}(?:\.\d+)?)\s*°?\s*([EeWw])?\s*$/.exec(String(s));
    if (!m) return null;
    const n = (x) => +x.replace("−", "-");
    let lat = n(m[1]), lon = n(m[3]);
    if (m[2] && /s/i.test(m[2])) lat = -Math.abs(lat);
    if (m[4] && /w/i.test(m[4])) lon = -Math.abs(lon);
    return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
  }
  const degText = (lat, lon, d = 1) => `${Math.abs(lat).toFixed(d)}° ${lat < 0 ? "S" : "N"}, ${Math.abs(lon).toFixed(d)}° ${lon < 0 ? "W" : "E"}`;

  /** Towns drawn on the globe so a reader knows where the line runs: name, latitude, longitude, rank (1 first). */
  const TOWNS = [
    ["Fairbanks", 64.84, -147.72, 1], ["Anchorage", 61.22, -149.9, 2], ["Yellowknife", 62.45, -114.37, 1], ["Edmonton", 53.55, -113.49, 1], ["Vancouver", 49.28, -123.12, 2], ["Seattle", 47.61, -122.33, 2],
    ["Winnipeg", 49.9, -97.14, 1], ["Minneapolis", 44.98, -93.27, 2], ["Chicago", 41.88, -87.63, 1], ["Denver", 39.74, -104.99, 1], ["Dallas", 32.78, -96.8, 2], ["San Francisco", 37.77, -122.42, 2],
    ["Toronto", 43.65, -79.38, 2], ["Montreal", 45.5, -73.57, 1], ["New York", 40.71, -74.01, 1], ["Halifax", 44.65, -63.57, 2], ["St. John’s", 47.56, -52.71, 1], ["Iqaluit", 63.75, -68.52, 2], ["Churchill", 58.77, -94.17, 2],
    ["Washington", 38.91, -77.04, 3], ["Miami", 25.76, -80.19, 1], ["Mexico City", 19.43, -99.13, 2], ["Nuuk", 64.18, -51.72, 1], ["Reykjavik", 64.15, -21.94, 1], ["Tórshavn", 62.01, -6.77, 3],
    ["Edinburgh", 55.95, -3.19, 1], ["Dublin", 53.35, -6.26, 2], ["London", 51.51, -0.13, 1], ["Paris", 48.86, 2.35, 2], ["Madrid", 40.42, -3.7, 1], ["Rome", 41.9, 12.5, 1], ["Berlin", 52.52, 13.4, 1], ["Vienna", 48.21, 16.37, 3],
    ["Oslo", 59.91, 10.75, 1], ["Tromsø", 69.65, 18.96, 1], ["Stockholm", 59.33, 18.07, 2], ["Kiruna", 67.86, 20.23, 3], ["Helsinki", 60.17, 24.94, 1], ["Longyearbyen", 78.22, 15.65, 2], ["Warsaw", 52.23, 21.01, 2],
    ["Kyiv", 50.45, 30.52, 1], ["Moscow", 55.76, 37.62, 1], ["Murmansk", 68.97, 33.09, 2], ["Istanbul", 41.01, 28.98, 2], ["Yekaterinburg", 56.84, 60.61, 2], ["Novosibirsk", 55.03, 82.92, 1], ["Norilsk", 69.35, 88.2, 2],
    ["Astana", 51.17, 71.43, 2], ["Yakutsk", 62.03, 129.73, 1], ["Irkutsk", 52.29, 104.3, 2], ["Beijing", 39.9, 116.4, 1], ["Tokyo", 35.68, 139.69, 1], ["Sapporo", 43.06, 141.35, 2], ["Petropavlovsk", 53.02, 158.65, 2], ["Magadan", 59.56, 150.8, 2],
    ["Hobart", -42.88, 147.33, 1], ["Melbourne", -37.81, 144.96, 1], ["Sydney", -33.87, 151.21, 1], ["Adelaide", -34.93, 138.6, 2], ["Perth", -31.95, 115.86, 1], ["Dunedin", -45.87, 170.5, 1], ["Christchurch", -43.53, 172.64, 2], ["Auckland", -36.85, 174.76, 2],
    ["Ushuaia", -54.8, -68.3, 1], ["Punta Arenas", -53.16, -70.92, 2], ["Buenos Aires", -34.6, -58.38, 1], ["Santiago", -33.45, -70.67, 2], ["Stanley", -51.7, -57.85, 2], ["Cape Town", -33.92, 18.42, 1],
    ["McMurdo", -77.85, 166.67, 1], ["South Pole", -90, 0, 1], ["Halley", -75.58, -26.66, 2], ["Syowa", -69.0, 39.59, 2], ["Davis", -68.58, 77.97, 2], ["Casey", -66.28, 110.53, 2], ["Rothera", -67.57, -68.13, 2], ["Concordia", -75.1, 123.33, 2],
  ];
  /** More towns that may be typed by name, not drawn on the globe: name, latitude, longitude. */
  const MORE = [
    ["Utqiagvik", 71.29, -156.79], ["Nome", 64.5, -165.41], ["Juneau", 58.3, -134.42], ["Whitehorse", 60.72, -135.06], ["Inuvik", 68.36, -133.72], ["Fort McMurray", 56.73, -111.38], ["Calgary", 51.05, -114.07], ["Saskatoon", 52.13, -106.67],
    ["Regina", 50.45, -104.62], ["Thunder Bay", 48.38, -89.25], ["Ottawa", 45.42, -75.7], ["Quebec", 46.81, -71.21], ["Goose Bay", 53.3, -60.33], ["Kuujjuaq", 58.1, -68.42], ["Portland", 45.52, -122.68], ["Boise", 43.62, -116.2], ["Spokane", 47.66, -117.43],
    ["Missoula", 46.87, -113.99], ["Billings", 45.78, -108.5], ["Bismarck", 46.81, -100.78], ["Fargo", 46.88, -96.79], ["Duluth", 46.79, -92.1], ["Marquette", 46.54, -87.4], ["Milwaukee", 43.04, -87.91], ["Detroit", 42.33, -83.05], ["Cleveland", 41.5, -81.69],
    ["Pittsburgh", 40.44, -80.0], ["Philadelphia", 39.95, -75.17], ["Boston", 42.36, -71.06], ["Burlington", 44.48, -73.21], ["Bangor", 44.8, -68.77], ["Salt Lake City", 40.76, -111.89], ["Omaha", 41.26, -95.93], ["Kansas City", 39.1, -94.58], ["St. Louis", 38.63, -90.2],
    ["Boulder", 40.01, -105.27], ["Atlanta", 33.75, -84.39], ["Los Angeles", 34.05, -118.24], ["Phoenix", 33.45, -112.07], ["Houston", 29.76, -95.37],
    ["Kangerlussuaq", 67.01, -50.69], ["Ilulissat", 69.22, -51.1], ["Akureyri", 65.68, -18.1], ["Lerwick", 60.15, -1.15], ["Inverness", 57.48, -4.22], ["Aberdeen", 57.15, -2.09], ["Glasgow", 55.86, -4.25], ["Belfast", 54.6, -5.93], ["Manchester", 53.48, -2.24], ["Cardiff", 51.48, -3.18],
    ["Amsterdam", 52.37, 4.9], ["Brussels", 50.85, 4.35], ["Hamburg", 53.55, 9.99], ["Munich", 48.14, 11.58], ["Zurich", 47.38, 8.54], ["Prague", 50.08, 14.44], ["Copenhagen", 55.68, 12.57], ["Gothenburg", 57.71, 11.97], ["Bergen", 60.39, 5.32], ["Trondheim", 63.43, 10.4],
    ["Bodø", 67.28, 14.4], ["Alta", 69.97, 23.27], ["Abisko", 68.35, 18.83], ["Luleå", 65.58, 22.15], ["Umeå", 63.83, 20.26], ["Rovaniemi", 66.5, 25.73], ["Oulu", 65.01, 25.47], ["Sodankylä", 67.42, 26.59], ["Ivalo", 68.66, 27.54], ["Tallinn", 59.44, 24.75], ["Riga", 56.95, 24.11],
    ["Vilnius", 54.69, 25.28], ["Minsk", 53.9, 27.57], ["Gdańsk", 54.35, 18.65], ["Kraków", 50.06, 19.94], ["Budapest", 47.5, 19.04], ["Bucharest", 44.43, 26.1], ["Saint Petersburg", 59.94, 30.31], ["Arkhangelsk", 64.54, 40.54], ["Kazan", 55.8, 49.11], ["Omsk", 54.99, 73.37],
    ["Krasnoyarsk", 56.01, 92.87], ["Khabarovsk", 48.48, 135.08], ["Vladivostok", 43.12, 131.89], ["Ulaanbaatar", 47.89, 106.91], ["Harbin", 45.8, 126.53], ["Mohe", 52.97, 122.54], ["Seoul", 37.57, 126.98],
    ["Invercargill", -46.41, 168.35], ["Queenstown", -45.03, 168.66], ["Tekapo", -44.0, 170.48], ["Wellington", -41.29, 174.78], ["Launceston", -41.43, 147.14], ["Canberra", -35.28, 149.13], ["Albany", -35.02, 117.88], ["Río Gallegos", -51.62, -69.22], ["Grytviken", -54.28, -36.51],
    ["Palmer Station", -64.77, -64.05], ["Mawson", -67.6, 62.87], ["Dumont d’Urville", -66.66, 140.0], ["Neumayer", -70.67, -8.27], ["Scott Base", -77.85, 166.76], ["Vostok", -78.46, 106.84],
  ];
  /** The nearest of the towns within `max` km, or null; `all`: also those that are not drawn. */
  function townNear(lat, lon, max = 60, all = false) {
    let best = null;
    for (const [name, la, lo] of all ? TOWNS.concat(MORE) : TOWNS) { const d = km(lat, lon, la, lo); if (d <= max && (!best || d < best.km)) best = { name, km: d }; }
    return best;
  }

  const api = { outline, smooth, lowestIn, degree, ahead, aheadLine, AURORA_AT, SEEN_KP, SIGHT_DEG, SIGHT_KM, DARK, DUSK, SET, pole, ring, ovalEdge, ovalPlace, nightOf, tonight, findTown, MORE, RE, H_KM, LAT0, K, NLON, NLAT, ovation, chance, light, darkTop, darkAt, along, field, sample, under, edge, sightLine, forecast, reach, townsInSight, km, bearing, compass, elevation, unit,
                sunOver, moonOver, sunHeight, moonAt, nextPass, place, parsePlace, degText, TOWNS, townNear, wrap };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.AURORA_NOW = api;
})(typeof window !== "undefined" ? window : globalThis);

/* CMEs from NASA CCMC's DONKI on the Sun view, and the shocks it records at L1 on the L1 view.
 *
 * A port of Helios's DONKIClient, CMECone, CMETravel and CMESource (MMSTrackerCore) as Helios 1.0 (17) draws them
 * (CMELayer.swift). The research build's two-view volumes and the WSA–Enlil fronts read from the run's pictures are
 * not here, as they are not in Helios.
 *
 * Data: two public requests per calendar month, no key (CORS *, checked 2026-12-15):
 *   https://ccmc.gsfc.nasa.gov/DONKI/WS/get/CME?startDate=…&endDate=…   every CME that started in the span, with its
 *     cone fits (time21_5, latitude/longitude, half-angle, speed, isMostAccurate) and the WSA–Enlil runs made with them
 *   https://ccmc.gsfc.nasa.gov/DONKI/WS/get/IPS?startDate=…&endDate=…&location=Earth   the shocks observed at L1
 * A month read 45 days or more after it ended is kept in this browser for good; a newer one for 6 h (DONKI revises
 * recent entries); the months of the present scene for an hour, as in the app, so a new CME toward Earth is not missed for long.
 *
 * The front: DONKI's cone fit carried outward from 21.5 R☉, by the drag model of Vršnak et al. (2013) or at the fitted
 * speed, a spherical cap about the Sun within the cone's half-width (the cone model of Zhao, Plunkett & Liu 2002 and
 * Xie, Ofman & Lawrence 2004, which DONKI's fits use and WSA–Enlil is driven with). A kinematic sketch, not a
 * simulation. DONKI's latitude/longitude are Stonyhurst (HEEQ) at time21_5; the axis is fixed in space after that.
 *
 * Frame: GSE at the scene's moment, Sun-relative, R_E (the Sun view's world is [AU, 0, 0] + this). GSE's Z is the
 * ecliptic pole of date and X points at the Sun, so a direction fixed in space turns about Z by the change in the Sun's
 * ecliptic longitude. The Sun's pole and longitude are the formulas js/hsoview.js uses for its globe (Carrington's
 * elements; Meeus's low-precision longitude), within 1e-4 of Helios's IAU-pole axes; tools/cme_check.js checks the axis
 * against Helios's astropy cases.
 */
(function (root) {
  "use strict";
  /** The clock's name: the present's page says UTC everywhere (js/now-globe.js), the rest of the site and the app say UT. */
  const UT = () => (root.NOW_GLOBE ? "UTC" : "UT");
  const DEG = Math.PI / 180, RE_KM = 6371.2, AU_KM = 149597870.7, RSUN_KM = 695700, H = 3600e3, DAY = 864e5;
  const FIT_RSUN = 21.5, START_KM = FIT_RSUN * RSUN_KM, MAX_AU = 2, FULL_AU = 1.2;
  /** The speed a front tends to [km/s] and the drag parameter [1/km], fitted to the shocks DONKI linked to its CMEs,
   *  2023 to 2026 (CMETravel.swift; each year scored with settings fitted on the other three). */
  const WIND = 550, GAMMA = 1.0e-7;
  /** Earth outside the cone by no more than this is "glancing" [deg]. */
  const GLANCING_DEG = 20;
  /** The median difference between DONKI's own fits of one CME, direction and half-width together [deg]. */
  const EDGE_SPREAD_DEG = 11;
  const SOURCE_MISMATCH_DEG = 45;
  const BASE = "https://ccmc.gsfc.nasa.gov/DONKI/WS/get/";
  const CATALOG_START = Date.UTC(2010, 0, 1);

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const norm = (a) => Math.hypot(a[0], a[1], a[2]);
  const unit = (a) => { const m = norm(a); return m > 0 ? mul(a, 1 / m) : a; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pad = (n) => String(n).padStart(2, "0");
  /** "05-08 05:36" (CMECone.short) and "2024-05-08 05:36". */
  const short = (ms) => { const d = new Date(ms); return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const stamp = (ms) => `${new Date(ms).getUTCFullYear()}-${short(ms)}`;
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);

  // ───────────────────────── the Sun's axes in GSE ─────────────────────────
  /** The Sun's ecliptic longitude of date (rad), Meeus low precision (js/hsoview.js sunEcl). */
  function sunLon(ms) {
    const n = (ms - Date.UTC(2000, 0, 1, 12)) / DAY, g = (357.529 + 0.98560028 * n) * DEG;
    return (280.459 + 0.98564736 * n + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * DEG;
  }
  /** The Sun's rotation pole in the ecliptic of date (Carrington: i 7.25°, the node advancing 1.396° a century). */
  function sunPoleEcl(ms) {
    const om = (73.6667 + 1.3958333 * (ms / DAY + 2440587.5 - 2396758) / 36525) * DEG, i = 7.25 * DEG;
    return [Math.sin(i) * Math.sin(om), -Math.sin(i) * Math.cos(om), Math.cos(i)];
  }
  /** `v` turned about Z by −`a`: the ecliptic of date → GSE when `a` is the Sun's longitude. */
  const turnZ = (v, a) => [v[0] * Math.cos(a) + v[1] * Math.sin(a), -v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];
  /** The Sun-fixed axes at `ms` in GSE (SunSurface.axes): the pole, the sub-Earth meridian (Stonyhurst longitude 0)
   *  and west (+90°). */
  function sunAxes(ms) {
    const pole = turnZ(sunPoleEcl(ms), sunLon(ms)), earth = [-1, 0, 0];
    const meridian = unit(add(earth, mul(pole, -dot(earth, pole))));
    return { pole, meridian, west: cross(pole, meridian) };
  }
  /** Stonyhurst latitude/longitude [deg] at `atMs` → a unit vector in GSE at `sceneMs` (CMECone.axis). */
  function heeqToGSE(lat, lon, atMs, sceneMs) {
    const ax = sunAxes(atMs), cb = Math.cos(lat * DEG), sb = Math.sin(lat * DEG), cl = Math.cos(lon * DEG), sl = Math.sin(lon * DEG);
    const v = add(add(mul(ax.meridian, cb * cl), mul(ax.west, cb * sl)), mul(ax.pole, sb));
    return turnZ(v, sunLon(sceneMs) - sunLon(atMs));
  }
  const axisOf = (a, sceneMs) => heeqToGSE(a.lat, a.lon, a.time21_5, sceneMs);
  /** The angle between the cone axis and the Sun → Earth line at `ms` [deg]. */
  const earthOffset = (a, ms) => Math.acos(clamp(-axisOf(a, ms)[0], -1, 1)) / DEG;

  // ───────────────────────── how a front is carried (CMETravel.swift) ─────────────────────────
  /** One front's distance against time. `basis`: "constantSpeed", "drag" or "enlil". Times in ms, distances in km. */
  class Travel {
    constructor(basis, start, speed, gamma, wind = WIND) { Object.assign(this, { basis, start, speed, gamma, wind, enlilRuns: 1 }); }
    /** Heliocentric distance [km] `dt` seconds after 21.5 R☉ (dt ≥ 0): r = r₀ + w t + sign(v₀ − w)/γ · ln(1 + γ|v₀ − w| t). */
    distanceAfter(dt) {
      const dv = this.speed - this.wind;
      if (!(this.gamma > 0) || dv === 0) return START_KM + this.speed * dt;
      return START_KM + this.wind * dt + (dv > 0 ? 1 : -1) / this.gamma * Math.log(1 + this.gamma * Math.abs(dv) * dt);
    }
    /** Heliocentric distance [km] at `ms`; null before the fit's time. */
    distanceAt(ms) { const dt = (ms - this.start) / 1000; return dt >= 0 ? this.distanceAfter(dt) : null; }
    /** Seconds from 21.5 R☉ to `r_km`. */
    secondsTo(r_km) {
      const d = r_km - START_KM;
      if (!(d > 0) || !(this.speed > 0)) return 0;
      if (!(this.gamma > 0) || !(this.wind > 0)) return d / this.speed;
      let lo = 0, hi = d / Math.min(this.speed, this.wind);   // never slower than the slower of the two
      for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (this.distanceAfter(mid) < r_km) lo = mid; else hi = mid; }
      return (lo + hi) / 2;
    }
    get time1AU() { if (this._t1 == null) this._t1 = this.start + this.secondsTo(AU_KM) * 1000; return this._t1; }
    /** How far either side of this kind of arrival time two in three of the shocks DONKI linked fell, 2023–2026 [h]. */
    get band_h() { return this.basis === "constantSpeed" ? 26 : this.basis === "drag" ? 15 : 12; }
    /** "± 15 h (drag model)". */
    get note() {
      const pm = `± ${this.band_h} h`;
      return this.basis === "constantSpeed" ? `${pm} (constant speed)` : this.basis === "drag" ? `${pm} (drag model)`
        : this.enlilRuns > 1 ? `${pm} (median of ${this.enlilRuns} WSA–Enlil runs)` : `${pm} (WSA–Enlil's time)`;
    }
    /** Where the front may be at `ms` [km, km]: had it run early or late by the share of the band built up so far. */
    bandAt(ms) {
      const dt = (ms - this.start) / 1000, total = this.secondsTo(AU_KM);
      if (!(dt > 0) || !(total > 0)) return null;
      const d = this.band_h * 3600 * dt / total;
      return [this.distanceAfter(Math.max(0, dt - d)), this.distanceAfter(dt + d)];
    }
  }

  /** The runs whose Earth arrival can be this CME's: 0.4 to 2.5 times the travel time at the fitted speed (a run driven
   *  by several CMEs reports one arrival, which may be another's). */
  function earthRuns(c) {
    const a = c.analysis;
    if (!(a.speed > 0)) return [];
    const free = (AU_KM - START_KM) / a.speed;
    return c.runs.filter(r => { if (r.earth == null) return false; const dt = (r.earth - a.time21_5) / 1000; return dt >= 0.4 * free && dt <= 2.5 * free; });
  }
  const median = (t) => { const n = t.length; return n % 2 ? t[n >> 1] : (t[n / 2 - 1] + t[n / 2]) / 2; };
  /** What the CME's WSA–Enlil runs say for Earth together: { arrival (the median), earliest, latest, runs, glancing },
   *  or null when no run brings it to Earth. */
  function enlilEarth(c) {
    if (c._ee !== undefined) return c._ee;
    const good = earthRuns(c), times = good.map(r => r.earth).sort((x, y) => x - y);
    c._ee = times.length ? { arrival: median(times), earliest: times[0], latest: times[times.length - 1], runs: times.length,
                             glancing: good.filter(r => r.earthGB).length * 2 > times.length } : null;
    return c._ee;
  }
  /** How far a run's time at Earth is trusted, h (CMETravel.swift). Of the CMEs that DONKI linked to a shock at Earth, two in three
   *  came within it: 49 of 71 in July and October 2025 and January to November 2026. Of all 162 CMEs that a run brought to Earth in
   *  those months fewer than half had such a shock, of the glancing ones the fewest (counted 2026-12-24). */
  const ENLIL_BAND_H = 12;
  /** How far ahead a CME is spoken of: DONKI's runs bring the slow ones to Earth four to five days after they leave. */
  const AHEAD = 5 * DAY;
  /** When a CME may be at Earth, or null where nothing brings it here: { arrival, earliest, latest, glancing, runs, band_h }.
   *  A WSA–Enlil run of NASA CCMC decides where there is one (runs that miss Earth say that it does not come). A CME is listed some
   *  hours before its first run. Until then the cone fit decides, as on the CMEs card: Earth in the cone at 1 AU, or no more than
   *  GLANCING_DEG outside it, at the drag model's time (`runs` is 0). */
  function atEarth(c) {
    const e = enlilEarth(c);
    if (e) return { arrival: e.arrival, earliest: e.earliest, latest: e.latest, glancing: e.glancing, runs: e.runs, band_h: ENLIL_BAND_H };
    if (c.runs.length || !(c.analysis.speed > 0)) return null;
    const tr = travel(c, "drag"), t = tr.time1AU, miss = earthOffset(c.analysis, t) - c.analysis.halfAngle;
    return miss <= GLANCING_DEG ? { arrival: t, earliest: t, latest: t, glancing: miss > 0, runs: 0, band_h: tr.band_h } : null;
  }
  /** The CMEs that may reach Earth, soonest first: one rule for every place that says so (the CMEs card, the present's lines
   *  and its strip of time, the app's Home). Which ones, and when, is atEarth's: lines name the day alone, and the hour comes
   *  with "give or take 12 hours" (15 where no run has come yet). `from` and `to` are the earliest and latest time with those hours
   *  on either side. A CME is awaited until `to`, or until its time has passed and a shock at L1 says it is here.
   *  → [{ cme, arrival, from, to, glancing, runs, band_h }] */
  function toEarth(cmes, shocks, now, ahead = AHEAD) {
    const out = [];
    for (const c of cmes || []) {
      const e = atEarth(c);
      if (!e) continue;
      const band = e.band_h * 3600e3, from = e.earliest - band, to = e.latest + band;
      if (to < now || e.arrival > now + ahead) continue;
      if (e.arrival < now && (shocks || []).some(s => s.time > from && s.time <= now)) continue;
      out.push({ cme: c, arrival: e.arrival, from, to, glancing: e.glancing, runs: e.runs, band_h: e.band_h });
    }
    return out.sort((a, b) => a.arrival - b.arrival);
  }
  /** Where else the runs say the CME arrives, one entry per place, soonest first. */
  function enlilElsewhere(c) {
    if (c._el) return c._el;
    const by = new Map(), t21 = c.analysis.time21_5;
    for (const r of c.runs) for (const i of r.impacts) {
      if (i.arrival > t21 && i.arrival - t21 < 60 * DAY) { if (!by.has(i.location)) by.set(i.location, []); by.get(i.location).push(i); }
    }
    c._el = [...by].map(([location, list]) => {
      const t = list.map(i => i.arrival).sort((x, y) => x - y);
      return { location, fleetName: location.startsWith("STEREO ") ? location.replace("STEREO ", "STEREO-") : location,
               arrival: median(t), earliest: t[0], latest: t[t.length - 1], runs: t.length, glancing: list.filter(i => i.glancing).length * 2 > t.length };
    }).sort((x, y) => x.arrival - y.arrival || (x.location < y.location ? -1 : 1));
    return c._el;
  }
  /** The front that passes 1 AU `T` seconds after 21.5 R☉: γ solved for it, or a straight run when no drag toward w can. */
  function enlilTied(a, T) {
    const d = AU_KM - START_KM, free = d / a.speed, withWind = d / WIND;
    if (T > Math.min(free, withWind) * 1.001 && T < Math.max(free, withWind) * 0.999) {
      let lo = Math.log(1e-11), hi = Math.log(1e-4);
      const later = withWind > free;                        // more drag moves the arrival from `free` toward `withWind`
      for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2, t = new Travel("enlil", a.time21_5, a.speed, Math.exp(mid)).secondsTo(AU_KM);
        if ((t < T) === later) lo = mid; else hi = mid;
      }
      return new Travel("enlil", a.time21_5, a.speed, Math.exp((lo + hi) / 2));
    }
    return new Travel("enlil", a.time21_5, d / T, 0);
  }
  /** The front of `c` against time: "drag" (tied to WSA–Enlil's Earth arrival where the runs give one that is not a
   *  glancing blow) or "constantSpeed". Kept on the CME. */
  function travel(c, mode) {
    const a = c.analysis;
    if (mode !== "drag") return c._tc || (c._tc = new Travel("constantSpeed", a.time21_5, a.speed, 0));
    if (c._td) return c._td;
    let tr = new Travel("drag", a.time21_5, a.speed, GAMMA);
    const e = a.speed > 0 ? enlilEarth(c) : null;
    if (e && !e.glancing) {
      const T = (e.arrival - a.time21_5) / 1000;
      if (T > 6 * 3600 && T < 12 * 86400) { tr = enlilTied(a, T); tr.enlilRuns = e.runs; }
    }
    return (c._td = tr);
  }

  // ───────────────────────── the front (CMECone.Front) ─────────────────────────
  /** "inCone", "glancing" or "away" from how far Earth is outside the cone at 1 AU [deg]. A run that brings the CME to
   *  Earth is itself a reason to watch it. */
  const aimOf = (miss, enlil) => (miss <= 0 ? "inCone" : miss <= GLANCING_DEG || enlil ? "glancing" : "away");
  /** How often a CME aimed like this was linked to a shock at Earth in DONKI's records of 2023 to 2026-11. */
  const hitOdds = (miss) => (miss <= 0 ? "about 2 in 3 aimed like this reached Earth" : miss <= GLANCING_DEG ? "about 1 in 4 aimed like this reached Earth" : "about 1 in 6 aimed like this reached Earth");
  const hitOddsShort = (miss) => (miss <= 0 ? "2 in 3 arrive" : miss <= GLANCING_DEG ? "1 in 4 arrive" : "1 in 6 arrive");

  class Front {
    constructor(cme, axis, r_km, tr, extraDeg = 0) {
      this.cme = cme; this.id = cme.id; this.axis = axis; this.travel = tr; this.extraDeg = extraDeg;
      this.distance_AU = r_km / AU_KM; this.distance_RE = r_km / RE_KM;
      this.time1AU = tr.time1AU;
      if (cme._off1 === undefined || cme._off1t !== this.time1AU) { cme._off1 = earthOffset(cme.analysis, this.time1AU); cme._off1t = this.time1AU; }
      this.earthOffsetAt1AU = cme._off1;
      this.earthOffset = Math.acos(clamp(-axis[0], -1, 1)) / DEG;
      this.earthMiss = this.earthOffsetAt1AU - cme.analysis.halfAngle;
      this.aim = aimOf(this.earthMiss, !!enlilEarth(cme));
      this.earthInCone = this.earthOffsetAt1AU <= cme.analysis.halfAngle;
      this.halfAngle = (cme.analysis.halfAngle + extraDeg) * DEG;
    }
    /** The cone's nose [R_E, Sun-relative]. */
    get apex() { return mul(this.axis, this.distance_RE); }
    /** Orthonormal frame about the axis: u in the ecliptic, v toward its pole. */
    get frame() {
      if (this._fr) return this._fr;
      let u = cross([0, 0, 1], this.axis);
      if (norm(u) < 1e-9) u = [0, 1, 0];
      u = unit(u);
      return (this._fr = { u, v: unit(cross(this.axis, u)) });
    }
    /** The point at angle `alpha` from the axis and azimuth `phi` about it, on the cap. */
    point(alpha, phi) {
      const { u, v } = this.frame, s = Math.sin(alpha);
      return mul(add(mul(this.axis, Math.cos(alpha)), add(mul(u, Math.cos(phi) * s), mul(v, Math.sin(phi) * s))), this.distance_RE);
    }
    /** The cap's rim, closed (`n` + 1 points). */
    rim(n = 64) { return Array.from({ length: n + 1 }, (_, k) => this.point(this.halfAngle, 2 * Math.PI * k / n)); }
    /** The cap's outline seen along −`t` (unit, toward the viewer): the rim's runs on the near and far side of its own
     *  center, and the arc of the sphere's limb that lies on the cap (empty within the half-angle of face-on). */
    outline(t, n = 64) {
      const r = this.rim(n), center = mul(this.axis, this.distance_RE * Math.cos(this.halfAngle)), near = [], far = [];
      let run = [], runNear = null;
      for (const p of r) {
        // face-on the rim is all at one depth: rounding must not split it (a tolerance of 1e-9 of the radius)
        const isNear = dot([p[0] - center[0], p[1] - center[1], p[2] - center[2]], t) >= -1e-9 * this.distance_RE;
        if (runNear === null || runNear === isNear) run.push(p);
        else { run.push(p); (runNear ? near : far).push(run); run = [p]; }   // a point shared so the runs join
        runNear = isNear;
      }
      if (run.length > 1 && runNear !== null) (runNear ? near : far).push(run);
      const dt = dot(this.axis, t), s = Math.sqrt(Math.max(0, 1 - dt * dt));
      let limb = [];
      if (s > 1e-6 && s >= Math.cos(this.halfAngle)) {
        const m = unit(add(this.axis, mul(t, -dt))), q = unit(cross(t, m)), phi0 = Math.acos(Math.min(1, Math.cos(this.halfAngle) / s));
        limb = Array.from({ length: 25 }, (_, i) => { const p = -phi0 + 2 * phi0 * i / 24; return mul(add(mul(m, Math.cos(p)), mul(q, Math.sin(p))), this.distance_RE); });
      }
      return { near, far, limb };
    }
    /** The cap as quads, split by whether each faces the viewer: the translucent fill. */
    mesh(t, rings = 4, spokes = 20) {
      const near = [], far = [], w = this.halfAngle;
      for (let i = 0; i < rings; i++) {
        const a0 = w * i / rings, a1 = w * (i + 1) / rings;
        for (let j = 0; j < spokes; j++) {
          const p0 = 2 * Math.PI * j / spokes, p1 = 2 * Math.PI * (j + 1) / spokes;
          const quad = [this.point(a0, p0), this.point(a1, p0), this.point(a1, p1), this.point(a0, p1)];
          (dot(this.point((a0 + a1) / 2, (p0 + p1) / 2), t) >= 0 ? near : far).push(quad);
        }
      }
      return { near, far };
    }
    /** The same front at another distance [km] (an edge of its band), or with its cone opened by `deg`. */
    moved(r_km) { return new Front(this.cme, this.axis, r_km, this.travel, this.extraDeg); }
    widened(deg) { return new Front(this.cme, this.axis, this.distance_AU * AU_KM, this.travel, this.extraDeg + deg); }
    bandAt(ms) { return this.travel.bandAt(ms); }
    get hitOdds() { return this.aim === "away" ? null : hitOdds(this.earthMiss); }
  }

  /** The front of `c` at `ms`, or null when it is not between 21.5 R☉ and `maxAU`. */
  function front(c, ms, mode = "drag", maxAU = MAX_AU) {
    const tr = travel(c, mode), r = tr.distanceAt(ms);
    if (r == null || r > maxAU * AU_KM) return null;
    return new Front(c, axisOf(c.analysis, ms), r, tr);
  }
  /** The front of `c` at `ms` while it is still inside 21.5 R☉, where `front` is silent (CoronagraphGeometry.innerFront):
   *  DONKI's speed carried inward from time21_5, an extrapolation to be drawn as one (a CME is slower low down, so the
   *  true front is behind this one). null at or past time21_5, inside 1.5 R☉, or more than half an hour before DONKI's
   *  start time for the CME (it had not left). Coronagraph pictures only (js/corona.js). */
  function innerFront(c, ms, mode = "drag") {
    const a = c.analysis;
    if (!(ms < a.time21_5) || ms < c.start - 1800e3) return null;
    const r = START_KM + a.speed * (ms - a.time21_5) / 1000;
    if (r < 1.5 * RSUN_KM) return null;
    return new Front(c, axisOf(a, ms), r, travel(c, mode));
  }
  /** Every front in flight at `ms`, nearest the Sun first. */
  const fronts = (cmes, ms, mode = "drag") => cmes.map(c => front(c, ms, mode)).filter(Boolean).sort((a, b) => a.distance_AU - b.distance_AU);
  /** Those drawn: aimed at or near Earth always; the others unless "Earth-directed only", and not past 1.2 AU. */
  const shown = (fs, earthOnly) => fs.filter(f => f.aim !== "away" || (!earthOnly && f.distance_AU <= FULL_AU));
  /** Label priority: inside 1.2 AU, Earth inside the cone first (nearest 1 AU first), then the rest fastest first; the
   *  fronts past 1.2 AU after them in the same order. */
  function labelPriority(fs) {
    const order = (xs) => xs.filter(f => f.earthInCone).sort((a, b) => Math.abs(a.distance_AU - 1) - Math.abs(b.distance_AU - 1))
      .concat(xs.filter(f => !f.earthInCone).sort((a, b) => b.cme.analysis.speed - a.cme.analysis.speed));
    return order(fs.filter(f => f.distance_AU <= FULL_AU)).concat(order(fs.filter(f => f.distance_AU > FULL_AU)));
  }
  /** Opacity by distance: 1 to 1.2 AU; past it 0.45, falling to 0.15 at 2 AU. */
  const distanceFade = (au) => (au <= FULL_AU ? 1 : Math.max(0.15, 0.45 - 0.30 * (au - FULL_AU) / (MAX_AU - FULL_AU)));
  const fmt0 = (x) => Math.round(x).toFixed(0);
  /** "CME 05-08 05:36 · 870 km/s · ±43°". */
  const shortLabel = (c) => `CME ${short(c.start)} · ${fmt0(c.analysis.speed)} km/s · ±${fmt0(c.analysis.halfAngle)}°`;
  const label = (c) => `CME ${stamp(c.start)} · ${fmt0(c.analysis.speed)} km/s · ±${fmt0(c.analysis.halfAngle)}°`;
  /** "Earth in cone (2 in 3 arrive) · 1 AU 05-10 06:12 UT ± 15 h (drag model)", or "… passed 1 AU …" afterward. Where most of its
   *  WSA–Enlil runs call the arrival a glancing blow: "Earth in cone (may graze Earth) · 1 AU …". */
  const earthLine = (f, ms) => (f.time1AU > ms ? `Earth in cone (${(enlilEarth(f.cme) || {}).glancing ? "may graze Earth" : hitOddsShort(0)}) · 1 AU ${short(f.time1AU)} ${UT()} ${f.travel.note}`
                                              : `Earth in cone · passed 1 AU ${short(f.time1AU)} ${UT()} ${f.travel.note}`);
  /** "Earth 12° outside the cone (1 in 4 arrive) · at Earth 05-10 06:00 UT ± 12 h (WSA–Enlil)": the runs' own time where a
   *  run brings it to Earth, the same as toEarth's ("may graze Earth 05-10 …" where most runs say a glancing blow); else "… · 1 AU 05-10 06:12 UT ± 15 h (drag model)". */
  function glancingLine(f) {
    const miss = Math.max(0, f.earthMiss), e = enlilEarth(f.cme);
    return `Earth ${fmt0(miss)}° outside the cone (${hitOddsShort(miss)}) · ` + (e ? `${e.glancing ? "may graze" : "at"} Earth ${short(e.arrival)} ${UT()} ± ${ENLIL_BAND_H} h (WSA–Enlil)` : `1 AU ${short(f.time1AU)} ${UT()} ${f.travel.note}`);
  }

  /** A time for the card: in UTC, and where own(t) has words for it, a time still to come on the reader's own clock, those first: "tomorrow 11:10 AM AKST (12-28 20:10 UTC)". */
  const when = (t, own) => { const mine = own ? own(t) : "", u = `${short(t)} ${UT()}`; return mine ? `${mine} (${u})` : u; };
  /** The line of a front in the card beside the present (app.html?t=now). As earthLine and glancingLine, with two differences: a coming time is on the reader's clock too, and where most runs call the arrival a glancing
   *  blow it is the runs' own, the one that the lines beside the view have. The front drawn goes by the drag model then, and can be many hours apart: drawnBy says so. */
  function cardLine(f, ms, own) {
    const e = enlilEarth(f.cme), run = (word) => `${word} Earth ${when(e.arrival, own)} ± ${ENLIL_BAND_H} h (WSA–Enlil)`, drag = (word) => `${word}1 AU ${when(f.time1AU, own)} ${f.travel.note}`;
    if (f.earthInCone) return e && e.glancing ? `Earth in cone · ${run(e.arrival > ms ? "may graze" : "may have grazed")}` : f.time1AU > ms ? `Earth in cone (${hitOddsShort(0)}) · ${drag("")}` : `Earth in cone · ${drag("passed ")}`;
    const miss = Math.max(0, f.earthMiss);
    return f.aim !== "glancing" ? "" : `Earth ${fmt0(miss)}° outside the cone (${hitOddsShort(miss)}) · ${e ? run(e.glancing ? "may graze" : "at") : drag("")}`;
  }
  /** "The front is drawn by the drag model: 1 AU 01-02 06:00 UTC ± 15 h", for a front whose card line has a run's time and which is not tied to that; else "". */
  const drawnBy = (f) => { const e = enlilEarth(f.cme); return e && e.glancing && f.aim !== "away" ? `The front is drawn by ${f.travel.kind === "constantSpeed" ? "its speed alone" : "the drag model"}: 1 AU ${short(f.time1AU)} ${UT()} ${f.travel.note.replace(/ \(.*\)$/, "")}.` : ""; };

  // ───────────────────────── the source region (CMESource.swift) ─────────────────────────
  /** "S22W10" → { lat, lon } [deg], north and west positive; null when unreadable. */
  function sourceDirection(s) {
    const m = /^([NS])(\d+(?:\.\d+)?)([EW])(\d+(?:\.\d+)?)$/.exec(String(s || "").trim().toUpperCase());
    if (!m || +m[2] > 90 || +m[4] > 180) return null;
    return { lat: m[1] === "N" ? +m[2] : -m[2], lon: m[3] === "W" ? +m[4] : -m[4] };
  }
  /** The angle between DONKI's source region and the fitted cone axis [deg]; null without a source. */
  function sourceOffset(c) {
    const s = sourceDirection(c.source);
    if (!s) return null;
    const a1 = s.lat * DEG, o1 = s.lon * DEG, a2 = c.analysis.lat * DEG, o2 = c.analysis.lon * DEG;
    return Math.acos(clamp(Math.sin(a1) * Math.sin(a2) + Math.cos(a1) * Math.cos(a2) * Math.cos(o1 - o2), -1, 1)) / DEG;
  }
  const sourceMismatch = (c) => (sourceOffset(c) ?? 0) > SOURCE_MISMATCH_DEG;
  const sourceNote = (c) => { const d = sourceOffset(c); return d == null ? null : `source ${c.source.trim()}, ${fmt0(d)}° from the fit`; };

  // ───────────────────────── words for the View panel ─────────────────────────
  /** "05-08 05:36 · 870 km/s · Earth in cone": one entry of the details menu. */
  const menuTitle = (f) => `${short(f.cme.start)} · ${fmt0(f.cme.analysis.speed)} km/s` + (f.aim === "inCone" ? " · Earth in cone" : f.aim === "glancing" ? " · near Earth" : "");
  /** The picked CME's fit, in one line. */
  function detail(f) {
    let s = `${label(f.cme)} — ${f.distance_AU.toFixed(2)} AU`;
    if (f.earthInCone) s += ` · Earth inside the cone at 1 AU (${short(f.time1AU)} ${UT()} ${f.travel.note})`;
    else if (f.aim === "glancing") s += " · " + glancingLine(f);
    if (f.earthInCone && f.hitOdds) s += ` · ${f.hitOdds} (DONKI, 2023–2026)`;
    if (f.cme.analysisCount > 1) s += ` · 1 of ${f.cme.analysisCount} analyses`;
    if (f.cme.analysis.featureCode === "SH") s += " · shock fit";
    if (f.cme.instruments.length) s += " · seen in " + f.cme.instruments.map(shortInstrument).join(", ");
    const src = sourceNote(f.cme);
    if (src) s += " · " + (sourceMismatch(f.cme) ? "⚠ " : "") + src;
    return s;
  }
  /** What a list row's two lines (shortLabel; earthLine or glancingLine) do not say of the fit, in one line. */
  function more(f) {
    const s = [`${f.distance_AU.toFixed(2)} AU from the Sun`], n = f.cme.analysisCount, src = sourceNote(f.cme);
    if (f.earthInCone && f.hitOdds) s.push(`${f.hitOdds} (DONKI, 2023–2026)`);
    if (n > 1) s.push(`1 of ${n} analyses`);
    if (f.cme.analysis.featureCode === "SH") s.push("shock fit");
    if (f.cme.instruments.length) s.push("seen in " + f.cme.instruments.map(shortInstrument).join(", "));
    if (src) s.push(src);
    return s.join(" · ");
  }
  /** What the CME's WSA–Enlil runs say, in plain lines; for a CME not aimed at or near Earth only the count and where
   *  else it arrives. */
  function enlilLines(f) {
    const c = f.cme, all = c.runs;
    if (!all.length) return [];
    const span = (v, d) => { if (!v.length) return null; const lo = Math.min(...v), hi = Math.max(...v); return lo === hi ? lo.toFixed(d) : `${lo.toFixed(d)} to ${hi.toFixed(d)}`; };
    const lines = [], head = `WSA–Enlil: ${all.length} run${all.length === 1 ? "" : "s"}.`, e = enlilEarth(c), good = earthRuns(c);
    if (e && good.length) {
      const when = e.runs === 1 ? `${short(e.arrival)} ${UT()}` : short(e.earliest) === short(e.latest) ? `${short(e.arrival)} ${UT()} in every run` : `${short(e.earliest)} to ${short(e.latest)} ${UT()} (median ${short(e.arrival)})`;
      lines.push(`${head} ${e.glancing ? "May graze Earth" : "Earth arrival"}: ${when}.`);
      if (f.aim !== "away") {
        const facts = [], k = span(good.flatMap(r => [r.kpLow, r.kpHigh]).filter(x => x != null), 0);
        if (k) facts.push(`Kp: ${k}.`);
        const r = span(good.map(x => x.rmin).filter(x => x != null), 1); if (r) facts.push(`Smallest magnetopause standoff: ${r} Rₑ.`);
        const d = span(good.map(x => x.duration).filter(x => x != null), 1); if (d) facts.push(`Duration: ${d} h.`);
        if (facts.length) lines.push(facts.join(" "));
      }
    } else lines.push(`${head} None brings it to Earth.`);
    const places = enlilElsewhere(c);
    if (places.length) lines.push("Elsewhere: " + places.map(p => `${p.fleetName} ${short(p.arrival)} ${UT()}${p.glancing ? " (glancing)" : ""}.`).join(" "));
    return lines;
  }
  function shortInstrument(n) {
    const known = { "SOHO: LASCO/C2": "C2", "SOHO: LASCO/C3": "C3", "STEREO A: SECCHI/COR2": "COR2-A", "STEREO B: SECCHI/COR2": "COR2-B",
                    "STEREO A: SECCHI/COR1": "COR1-A", "STEREO B: SECCHI/COR1": "COR1-B", "GOES: CCOR-1": "CCOR-1" };
    return known[n] || String(n).split(/[/:]/).pop().trim();
  }

  // ───────────────────────── the L1 view's marks ─────────────────────────
  /** The shocks DONKI records as observed at L1 and the WSA–Enlil arrivals at Earth (the median of each CME's runs, the
   *  time its shell is tied to) within `windowMs` of `ms`: [{ kind: "observed"|"predicted", time, source, spacecraft,
   *  cmeIDs, glancing }], in time order. CMEs given one time share a mark: glancing where each of them is. */
  function arrivals(shocks, cmes, ms, windowMs = 6 * H) {
    const out = [];
    for (const s of shocks) if (s.location === "Earth" && Math.abs(s.time - ms) <= windowMs) {
      out.push({ kind: "observed", time: s.time, source: s.instruments.join(", "), spacecraft: shockCraft(s), cmeIDs: s.linked, glancing: false });
    }
    const marks = new Map();
    for (const c of cmes) {
      const e = enlilEarth(c);
      if (!e || Math.abs(e.arrival - ms) > windowMs) continue;
      let source = "WSA–Enlil prediction";
      if (e.runs > 1) source = `WSA–Enlil prediction (median of ${e.runs} runs)`;
      else { const done = (earthRuns(c)[0] || {}).done; if (done != null) source = `WSA–Enlil prediction (run completed ${stamp(done)} ${UT()})`; }
      const key = `${e.arrival}|${source}`;
      if (!marks.has(key)) marks.set(key, { kind: "predicted", time: e.arrival, source, spacecraft: [], cmeIDs: [], glancing: e.glancing });
      const mk = marks.get(key);
      mk.cmeIDs.push(c.id); mk.glancing = mk.glancing && e.glancing;
    }
    for (const m of marks.values()) out.push(m);
    return out.sort((a, b) => a.time - b.time || (a.kind === "observed" ? -1 : b.kind === "observed" ? 1 : 0));
  }
  /** What a predicted mark says of Earth. */
  const markWords = (m) => (m.glancing ? "may graze Earth" : "shock at Earth");
  /** The spacecraft that saw a shock ("ACE", "DSCOVR"), in DONKI's order, once each. */
  function shockCraft(s) {
    const out = [];
    for (const i of s.instruments) { const c = i.split(":")[0].trim(); if (c && !out.includes(c)) out.push(c); }
    return out;
  }

  // ───────────────────────── DONKI's answers (DONKIParse) ─────────────────────────
  const num = (v) => (typeof v === "number" ? (isFinite(v) ? v : null) : typeof v === "string" && v.trim() !== "" && isFinite(+v) ? +v : null);
  const date = (s) => { if (typeof s !== "string") return null; const t = Date.parse(s); return isFinite(t) ? t : null; };
  const list = (v) => (Array.isArray(v) ? v : []);
  /** Of `pool`, the latest-submitted analysis with a time, a direction, a half-width and a speed. */
  function latestUsable(pool) {
    let best = null;
    for (const a of pool) {
      const t = date(a.time21_5), lat = num(a.latitude), lon = num(a.longitude), w = num(a.halfAngle), v = num(a.speed);
      if (t == null || lat == null || lon == null || w == null || v == null || !(v > 0) || !(w > 0)) continue;
      const an = { time21_5: t, lat, lon, halfAngle: w, speed: v, technique: a.measurementTechnique || "", isMostAccurate: a.isMostAccurate === true,
                   submissionTime: date(a.submissionTime), featureCode: typeof a.featureCode === "string" ? a.featureCode : null };
      if (!best || (an.submissionTime ?? -Infinity) > (best.submissionTime ?? -Infinity)) best = an;
    }
    return best;
  }
  /** The analysis drawn: of those flagged most accurate (all, if none is), the latest submitted that can be drawn;
   *  when no flagged one can, the latest of the others that can. */
  function choose(raw) {
    const flagged = raw.filter(a => a && a.isMostAccurate === true);
    if (flagged.length) { const p = latestUsable(flagged); if (p) return p; }
    return latestUsable(flagged.length ? raw.filter(a => a && a.isMostAccurate !== true) : raw);
  }
  /** Every WSA–Enlil run in a CME's analyses, oldest first; a run listed under two analyses once. */
  function runsOf(analyses) {
    const seen = new Set(), out = [];
    for (const a of analyses) for (const r of list(a && a.enlilList)) {
      const done = date(r.modelCompletionTime);
      if (done == null) continue;
      const link = typeof r.link === "string" ? r.link : "", key = link || `${done}|${r.au ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const kp = ["kp_18", "kp_90", "kp_135", "kp_180"].map(k => num(r[k])).filter(x => x != null);
      out.push({ done, earth: date(r.estimatedShockArrivalTime), earthGB: r.isEarthGB === true, rmin: num(r.rmin_re),
                 kpLow: kp.length ? Math.min(...kp) : null, kpHigh: kp.length ? Math.max(...kp) : null, duration: num(r.estimatedDuration),
                 link, cmeCount: list(r.cmeIDs).length, au: num(r.au),
                 impacts: list(r.impactList).map(i => ({ location: typeof i.location === "string" ? i.location : null, arrival: date(i.arrivalTime), glancing: i.isGlancingBlow === true }))
                   .filter(i => i.location && i.arrival != null) });
    }
    return out.sort((a, b) => a.done - b.done);
  }
  /** The CME endpoint's answer (text) → { cmes, undrawable }. An empty body is DONKI's "none"; anything but a list is an
   *  error answer and throws (it must not be kept as a month). */
  function parseCMEs(text) {
    if (!text || !text.trim()) return { cmes: [], undrawable: 0 };
    const arr = JSON.parse(text);
    if (!Array.isArray(arr)) throw new Error("DONKI: not a list");
    const cmes = []; let undrawable = 0;
    for (const e of arr) {
      const start = e && date(e.startTime);
      if (!e || typeof e.activityID !== "string" || start == null) continue;
      const analyses = list(e.cmeAnalyses), analysis = choose(analyses);
      if (!analysis) { undrawable++; continue; }
      // link: the CME's own DONKI page, kept only when it is on CCMC's hosts
      const link = typeof e.link === "string" && /^https:\/\/(ccmc|webtools\.ccmc|kauai\.ccmc)\.gsfc\.nasa\.gov\/DONKI\//.test(e.link) ? e.link : "";
      cmes.push({ id: e.activityID, start, link, source: typeof e.sourceLocation === "string" ? e.sourceLocation : "", analysis, analysisCount: analyses.length,
                  instruments: list(e.instruments).map(i => i && i.displayName).filter(x => typeof x === "string"), runs: runsOf(analyses) });
    }
    return { cmes: cmes.sort((a, b) => a.start - b.start), undrawable };
  }
  /** The IPS endpoint's answer (text) → shocks, every location. */
  function parseShocks(text) {
    if (!text || !text.trim()) return [];
    const arr = JSON.parse(text);
    if (!Array.isArray(arr)) throw new Error("DONKI: not a list");
    return arr.map(e => {
      const t = e && date(e.eventTime);
      if (!e || typeof e.activityID !== "string" || t == null) return null;
      return { id: e.activityID, time: t, location: typeof e.location === "string" ? e.location : "",
               instruments: list(e.instruments).map(i => i && i.displayName).filter(x => typeof x === "string"),
               linked: list(e.linkedEvents).map(l => l && l.activityID).filter(x => typeof x === "string" && x.includes("-CME-")) };
    }).filter(Boolean).sort((a, b) => a.time - b.time);
  }

  // ───────────────────────── months, requests and this browser's copy ─────────────────────────
  const monthStart = (ms) => { const d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); };
  const nextMonth = (m) => { const d = new Date(m); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); };
  /** The months a scene at `ms` needs: CMEs launched up to 14 days before (2 AU at 250 km/s is 13.9 days), and the
   *  shocks up to 6 h after. */
  function monthsFor(ms) {
    const out = [monthStart(ms - 14 * DAY)];
    for (const m of [monthStart(ms), monthStart(ms + 6 * H)]) if (!out.includes(m)) out.push(m);
    return out;
  }
  const span = (m) => [day(m), day(nextMonth(m) - DAY)];
  const cmeURL = (m) => { const [a, b] = span(m); return `${BASE}CME?startDate=${a}&endDate=${b}`; };
  const ipsURL = (m) => { const [a, b] = span(m); return `${BASE}IPS?startDate=${a}&endDate=${b}&location=Earth`; };
  /** A kept month is good for good when it was read 45 days or more after the month ended, else for 6 h (`live`: for an hour). */
  const isFresh = (m, now = Date.now(), live = false) => m.fetched - nextMonth(m.start) > 45 * DAY || now - m.fetched < (live ? 1 : 6) * H;
  /** Whether a scene at `ms` is the present: DONKI is asked again every hour then, as the app asks it. */
  const isLive = (ms, now = Date.now()) => Math.abs(now - ms) < 6 * H;

  // v2 (2026-12-18): each CME keeps its DONKI page link, so months stored by v1 are read again
  const STORE = "helios-live-donki-v2", KEEP_MONTHS = 48;
  try { if (root.caches) caches.delete("helios-live-donki-v1").catch(() => {}); } catch (e) { /* no Cache API */ }
  const store = (async () => { try { return root.caches ? await caches.open(STORE) : null; } catch (e) { return null; } })();
  const keyOf = (m) => `${BASE}helios-month-v1/${span(m)[0]}`;     // a name for this browser's copy, never requested
  async function readKept(m) {
    const c = await store;
    if (!c) return null;
    try { const r = await c.match(keyOf(m)); return r ? await r.json() : null; } catch (e) { return null; }
  }
  async function keep(month) {
    const c = await store;
    if (!c) return;
    try {
      await c.put(keyOf(month.start), new Response(JSON.stringify(month), { headers: { "Content-Type": "application/json", "x-fetched": String(month.fetched) } }));
      const keys = await c.keys();
      if (keys.length > KEEP_MONTHS) {                    // the months read longest ago go first
        const rows = await Promise.all(keys.map(async (k) => [k, +((await c.match(k)) || { headers: new Headers() }).headers.get("x-fetched") || 0]));
        rows.sort((a, b) => a[1] - b[1]);
        for (const [k] of rows.slice(0, rows.length - KEEP_MONTHS)) await c.delete(k);
      }
    } catch (e) { /* kept for this visit only */ }
  }
  let restUntil = 0;                                         // the time that DONKI named with a refusal (Retry-After): it is not asked before that
  async function getText(url) {
    const { retryAfter, restLeft } = root.NowRules || require("./now-rules.js");
    if (restLeft(restUntil, Date.now())) throw new Error("DONKI is left alone for now");
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 60000);
    try {
      const r = await fetch(url, { headers: { Accept: "application/json" }, signal: ac.signal });
      if (!r.ok) { restUntil = Date.now() + Math.max(restLeft(restUntil, Date.now()), retryAfter(r.headers, Date.now())); throw new Error(`DONKI: HTTP ${r.status}`); }
      return await r.text();
    } finally { clearTimeout(timer); }
  }
  const held = new Map(), asked = new Map();
  /** The month starting at `m`: { start, cmes, undrawable, shocks, fetched }, from this browser while fresh, else both
   *  requests (the kept copy if they fail). Rejects when DONKI did not answer and nothing is kept. */
  function month(m, live = false) {
    const h = held.get(m);
    if (h && isFresh(h, Date.now(), live)) return Promise.resolve(h);
    if (asked.has(m)) return asked.get(m);
    const p = (async () => {
      const kept = await readKept(m);
      if (kept && isFresh(kept, Date.now(), live)) return kept;
      try {
        const [c, i] = await Promise.all([getText(cmeURL(m)), getText(ipsURL(m))]);
        const parsed = parseCMEs(c);
        const out = { start: m, cmes: parsed.cmes, undrawable: parsed.undrawable, shocks: parseShocks(i).filter(s => s.location === "Earth"), fetched: Date.now() };
        keep(out);
        return out;
      } catch (e) {
        if (kept) return kept;
        throw e;
      }
    })().then((v) => { held.set(m, v); if (held.size > 36) held.delete(held.keys().next().value); asked.delete(m); return v; },
              (e) => { asked.delete(m); throw e; });
    asked.set(m, p);
    return p;
  }

  /** The CMEs and shocks around the scene (Helios's CMEModel). `onChange` is called when a load finishes. */
  function model(onChange) {
    let status = "idle", cmes = [], shocks = [], undrawable = 0, months = [], key = "", failedAt = 0, read = NaN;
    const keyFor = (ms) => {
      let k = monthsFor(ms).join(",");
      if (Math.abs(Date.now() - ms) < 45 * DAY) k += "|" + Math.floor(Date.now() / ((isLive(ms) ? 1 : 6) * H));   // the present asks again every hour, a recent scene every 6 h
      return k;
    };
    return {
      /** Called each frame the layer is drawn: loads the months the scene needs when they change. */
      want(ms) {
        const k = keyFor(ms);
        if (k === key && !(status === "unreachable" && Date.now() - failedAt > 60e3)) return;
        key = k;
        const wanted = monthsFor(ms).filter(m => m >= CATALOG_START);
        if (!wanted.length) { status = "beforeCatalog"; cmes = []; shocks = []; undrawable = 0; months = []; onChange && onChange(); return; }
        status = "loading";
        (async () => {
          const got = []; let failed = false;
          for (const m of wanted) { try { got.push(await month(m, isLive(ms))); } catch (e) { failed = true; } }   // one month at a time: two requests in flight at most
          if (key !== k) return;
          if (failed) failedAt = Date.now();
          if (failed && !got.length) { status = "unreachable"; cmes = []; shocks = []; undrawable = 0; months = []; onChange && onChange(); return; }
          cmes = got.flatMap(g => g.cmes); shocks = got.flatMap(g => g.shocks); undrawable = got.reduce((s, g) => s + g.undrawable, 0);
          months = got.map(g => g.start); read = Math.min(...got.map(g => (g.fetched - nextMonth(g.start) > 45 * DAY ? Infinity : g.fetched)));
          status = failed ? "unreachable" : "ready";
          onChange && onChange();
        })();
      },
      get status() { return status; },
      get cmes() { return cmes; },
      /** When the list was read from DONKI [ms]: the oldest of the months shown that can still change. */
      get read() { return read; },
      get shocks() { return shocks; },
      get undrawable() { return undrawable; },
      /** "2024-04-01 – 2024-05-31", the span the held months cover. */
      get span() { return months.length ? `${day(months[0])} – ${day(nextMonth(months[months.length - 1]) - DAY)}` : ""; },
    };
  }

  const api = {
    model, month, monthsFor, cmeURL, ipsURL, isFresh, parseCMEs, parseShocks,
    sunLon, turnZ, sunAxes, heeqToGSE, axisOf, earthOffset, travel, enlilEarth, atEarth, toEarth, ENLIL_BAND_H, earthRuns, enlilElsewhere, Travel, Front, front, innerFront, fronts, shown,
    labelPriority, distanceFade, shortLabel, label, earthLine, glancingLine, when, cardLine, drawnBy, markWords, hitOdds, hitOddsShort, sourceDirection, sourceOffset,
    sourceMismatch, sourceNote, menuTitle, detail, more, enlilLines, shortInstrument, arrivals, shockCraft, short, stamp,
    FULL_AU, MAX_AU, START_KM, AU_KM, RE_KM, EDGE_SPREAD_DEG, GLANCING_DEG, WIND, GAMMA, CATALOG_START,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CME = api;
})(typeof window !== "undefined" ? window : globalThis);

/* Helios Live: coronagraph pictures on the Sun view (Helios's CoronagraphLayer, CoronagraphPanel and
 * CoronagraphGeometry, 2026-11-15/16; in Helios since 2026-12-10).
 *
 * Each picture is one coronagraph's view of the corona near one instant, as Helioviewer renders it (takeScreenshot:
 * north-up, Sun-centered, 512 px): SOHO LASCO C2 and C3 from L1, STEREO COR1 and COR2 from STEREO-A (and STEREO-B until
 * September 2014), MLSO K-Cor from Mauna Loa, and PUNCH's wide-field mosaic from Earth orbit; and, for the last day only,
 * NOAA's operational CCOR-1 (GOES-19) and CCOR-2 (SOLAR-1, at L1) as SWPC posts them. On the Sun view a picture is hung on the plane through
 * the Sun's center that faces the spacecraft that took it, at true scale; turn the view and two viewpoints' discs cross
 * like two cards. PUNCH reaches 45° from the Sun, where a flat sheet would put its edge 1 au out, so it is hung on the
 * Thomson surface instead (the sphere with the Sun and the observer at the ends of a diameter: a bowl with the Sun at the
 * bottom, its rim 0.71 au out). A disc is not where the CME is: a coronagraph adds up light along each line of sight.
 *
 * What differs from Helios, and why. Helioviewer sends no CORS headers (checked 2026-12-15, on takeScreenshot and on
 * getClosestImage), so this page can neither read its JSON nor read its pictures' pixels.
 *  - Which frame is nearest a time is asked through the sandboxed helper page hv-ask.html, by JSONP, as the SDO window's
 *    download does: Helioviewer's script runs there, with no origin, and only three numbers come back (checked here).
 *  - The pictures are drawn, never read. Helios makes the sky transparent from the field's median brightness; here the
 *    sky is taken off by canvas blending: each picture less its own radial profile (the picture turned about the Sun and
 *    averaged on the GPU), a small margin, then doubled. The sky's level differs too much between instruments and dates
 *    for one fixed floor (measured 2026-12-15: C2 69–71, C3 127–147, COR2-A 99–145 and twice as bright near the
 *    occulter as at the edge, PUNCH 11–98). The pictures are drawn as light (additive), so the dark sky lets the scene
 *    through.
 *  - A running difference is the part of this frame brighter than an earlier frame (one to three steps back: 24–72 min
 *    for LASCO; its time is in the caption) (lighten, then difference), softened
 *    over 2 × 2 pixels and cut a little above zero, without Helios's stretch to the 99.3rd percentile (which needs the
 *    pixels). It is white.
 *  - CCOR-1 and CCOR-2 come from NOAA SWPC's movie frames (services.swpc.noaa.gov, CORS open), not Helioviewer, which
 *    lists CCOR-1 but cannot render it (checked 2026-12-15: HTTP 500, as for Solar Orbiter's SoloHI). SWPC keeps the
 *    last 24 h, every 15 min: 1204 × 1205 px, solar north up, the Sun's disc drawn as a white circle at a fixed place
 *    (measured on 8 frames over 2026-12-15/16: CCOR-1 center 596.72, 598.36 px and 23.11 px per R☉; CCOR-2 595.50,
 *    604.39 and 18.33), the captions and logo in the corners (584 px or more from the Sun), already filtered. Helios
 *    reads CCOR-1's JPEG 2000 files from Helioviewer, which a page cannot decode.
 *
 * Cost: off by default, and off it asks for nothing. On, an instant needs one lookup (0.3 kB) and one picture (0.1–0.4
 * MB) per coronagraph, twice that for the difference, asked once the time has been still for 0.4 s. Lookups go at most
 * one per 0.4 s and pictures one per second, two of each in flight (Helios's HelioviewerPace). While the time bar plays,
 * each coronagraph reads ahead of the playhead on its own grid (Helios's CoronagraphPlayback). 24 frames are kept.
 */
(function (root) {
  "use strict";
  /** The clock's name: the present's page says UTC everywhere (js/now-globe.js), the rest of the site and the app say UT. */
  const UT = () => (root.NOW_GLOBE ? "UTC" : "UT");
  const DEG = Math.PI / 180, ARCSEC = 180 / Math.PI * 3600, RE_KM = 6371.2, AU_KM = 149597870.7, RSUN_KM = 695700;
  const MIN = 60e3, H = 3600e3;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const norm = (a) => Math.hypot(a[0], a[1], a[2]);
  const unit = (a) => { const m = norm(a); return m > 0 ? mul(a, 1 / m) : a; };
  const pad = (n) => String(n).padStart(2, "0");
  const CMEs = () => root.CME || (typeof require === "function" ? require("./cme.js") : null);

  // ───────────────────────── the coronagraphs (CoronagraphChannel) ─────────────────────────
  // source: Helioviewer's id. scale: the render's arcsec per pixel (512 px across, so half that each way: C2 ±1.7°, C3 ±8.0°, COR2 ±4.2°, PUNCH
  // ±46°). field: the edge drawn and where the picture is cut [R☉], PUNCH's an elongation [deg]: where each render is
  // still fully lit (measured 2026-12-10/11: C2's tilted square field from 6.1 R☉, COR1's from 3.8; CCOR-1's square
  // reaches 24.8 R☉ in its corners, 18 at its sides). step: how far back a difference's earlier frame is
  // looked for (two exposures); half of it is the cadence played. tint: the caption and edge (STEREO-A's red is the
  // craft's, as on the Sun view; STEREO-B the Sun view's default craft color).
  const CHANNELS = {
    kcor: { key: "kcor", source: 83, label: "K-Cor", name: "MLSO K-Cor", short: "K-Cor", scale: 12, field: 3, tint: 0xBFD9CF, step: 4 * MIN, start: Date.UTC(2013, 8, 30, 18), view: "Earth", capAt: 54 },
    c2: { key: "c2", source: 4, label: "C2", name: "SOHO LASCO C2", short: "LASCO", scale: 24, field: 6.1, tint: 0xD8663A, step: 24 * MIN, start: Date.UTC(1997, 1, 21, 0, 55), view: "L1" },
    c3: { key: "c3", source: 5, label: "C3", name: "SOHO LASCO C3", short: "LASCO", scale: 112, field: 30, tint: 0x4E7BE0, step: 24 * MIN, start: Date.UTC(1997, 1, 20, 23, 54), view: "L1" },
    cor2a: { key: "cor2a", source: 29, label: "COR2-A", name: "STEREO-A COR2", short: "COR2-A", scale: 58.8, field: 15, tint: 0xE5533A, step: 30 * MIN, start: Date.UTC(2006, 11, 29, 2, 10), view: "STEREO-A", craft: "STEREO-A" },
    cor1a: { key: "cor1a", source: 28, label: "COR1-A", name: "STEREO-A COR1", short: "COR1-A", scale: 16, field: 3.8, tint: 0xF29A7E, step: 10 * MIN, start: Date.UTC(2006, 11, 4, 12), view: "STEREO-A", craft: "STEREO-A" },
    cor1b: { key: "cor1b", source: 30, label: "COR1-B", name: "STEREO-B COR1", short: "COR1-B", scale: 16, field: 3.8, tint: 0xDCD0FF, step: 10 * MIN, start: Date.UTC(2006, 11, 12, 12), end: Date.UTC(2014, 8, 28), view: "STEREO-B", craft: "STEREO-B" },
    cor2b: { key: "cor2b", source: 31, label: "COR2-B", name: "STEREO-B COR2", short: "COR2-B", scale: 58.8, field: 15, tint: 0xC9B8FF, step: 30 * MIN, start: Date.UTC(2006, 11, 29, 2, 10), end: Date.UTC(2014, 8, 28), view: "STEREO-B", craft: "STEREO-B" },
    // NOAA SWPC (swpc: its folder): center and rSun in the posted frame's pixels, keep: the radius kept [px] (inside the
    // corner captions; CCOR-2's field ends at 26–27 R☉, 490 px, and bright streaks lie past it). Read as a 512-px
    // square, Sun-centered, `keep` px to its edge.
    ccor1: { key: "ccor1", swpc: "ccor1", label: "CCOR-1", name: "GOES-19 CCOR-1", short: "CCOR-1", field: 24, tint: 0x34D27B, step: 30 * MIN, start: Date.UTC(2025, 4, 22), view: "Earth", center: [596.72, 598.36], rSun: 23.11, keep: 570, capAt: 54 },
    ccor2: { key: "ccor2", swpc: "ccor2", label: "CCOR-2", name: "SOLAR-1 CCOR-2", short: "CCOR-2", field: 26, tint: 0x6FD8F0, step: 30 * MIN, start: Date.UTC(2025, 9, 1), view: "L1", center: [595.50, 604.39], rSun: 18.33, keep: 505 },
    punch: { key: "punch", source: 131, label: "PUNCH", name: "PUNCH WFI + NFI", short: "PUNCH", scale: 648, field: 45, tint: 0xE0B050, step: 64 * MIN, start: Date.UTC(2025, 5, 22, 0, 48), view: "Earth", wide: true },
  };
  /** A frame further than this from the scene's instant is not hung. */
  const REACH = 3 * H;
  /** SWPC keeps the last day of CCOR frames. */
  const SWPC_KEEPS = 24 * H;
  /** How far back SWPC may still post a frame (they arrive some minutes after their time), and whether a frame is a
   *  time's own (SWPC's are every 15 min). */
  const SWPC_RECENT = 2 * H, swpcExact = (frameMs, ms) => Math.abs(frameMs - ms) <= 7.5 * MIN;
  /** Whether SWPC's frame list as kept in `L` ({ frames, at, failAt }) is used as it is at `now`: read within 5 min, or a
   *  refresh failed within the last minute (the frames already read are kept meanwhile). */
  const swpcListFresh = (L, now) => !!(L && L.frames) && (now - L.at < 5 * MIN || now - (L.failAt || 0) < MIN);
  /** Whether a kept lookup `L` ({ state, at, c }) of `ch` at `q` [ms] is asked again at `now`: SWPC posts each frame some
   *  minutes after its time, so an answer of none, or a recent one answered by a frame other than its own, is asked again
   *  after 5 min. */
  const swpcAskAgain = (L, ch, q, now) => !!ch.swpc && now - L.at > 5 * MIN
    && (L.state === "missing" || (L.state === "found" && !swpcExact(L.c.ms, q) && q > now - SWPC_RECENT));
  /** Whether the view at `ms` waits for a CCOR frame of `ch` not yet posted, given the nearest frame held (or null). */
  const swpcWaiting = (ch, ms, held, now) => !!ch.swpc && ms > now - SWPC_RECENT && ms <= now + 5 * MIN && covers(ch, ms, now)
    && !(held && swpcExact(held.ms, ms));
  /** How long the view waits before settling a waiting time again: past both 5-min marks above, with room for the list's
   *  30-s request. */
  const SWPC_WAKE = 5.5 * MIN;
  /** Whether `ch` has pictures at `ms`; SWPC's only within the last day of `now`. */
  const covers = (ch, ms, now = Date.now()) => ms >= ch.start && (!ch.end || ms <= ch.end) && (!ch.swpc || ms >= now - SWPC_KEEPS);
  /** In drawing order: PUNCH's bowl underneath, then the Earth–L1 discs widest first, then STEREO's. `o`: which groups
   *  are on (lasco, ccor, kcor, stereo, punch; LASCO unless it is false). Each only from its first picture (and
   *  STEREO-B's to its last), so the View panel lists none that never had one then; CCOR's before the last day are
   *  listed, their line saying SWPC keeps only that. */
  function channels(o, ms) {
    const out = [], C = CHANNELS;
    if (o.punch && covers(C.punch, ms)) out.push(C.punch);
    if (o.lasco !== false) out.push(C.c3);
    if (o.ccor) for (const k of ["ccor2", "ccor1"]) if (ms >= C[k].start) out.push(C[k]);
    if (o.lasco !== false) out.push(C.c2);
    if (o.kcor && covers(C.kcor, ms)) out.push(C.kcor);
    if (o.stereo) for (const k of ["cor2a", "cor1a", "cor2b", "cor1b"]) if (covers(C[k], ms)) out.push(C[k]);
    return out;
  }

  // ───────────────────────── geometry (CoronagraphGeometry), in GSE ─────────────────────────
  // Everything is Sun-centered, on GSE's axes at one moment (the Sun view's frame, js/hsoview.js), in km. An observer is
  // a direction from the Sun and a distance. Its picture is helioprojective: x west of Sun center, y north, north being
  // the Sun's rotation pole projected on that observer's sky — the orientation Helioviewer's renders have.

  /** The Earth–Sun distance at `ms` [km] (Meeus, low precision). */
  function earthSun_km(ms) {
    const g = (357.529 + 0.98560028 * (ms - Date.UTC(2000, 0, 1, 12)) / 864e5) * DEG;
    return AU_KM * (1.00014 - 0.01671 * Math.cos(g) - 0.00014 * Math.cos(2 * g));
  }
  /** An observer: `dir` from the Sun (unit), `dist` [km], and its picture's axes, west (right) and north (up). */
  function observer(dir, dist, pole) {
    const d = unit(dir);
    let w = cross(pole, d);
    if (norm(w) < 1e-9) w = cross([0, 1, 0], d);       // looking down the pole
    w = unit(w);
    return { dir: d, dist, west: w, north: cross(d, w) };
  }
  /** Where the observer of a frame taken at `frameMs` stood, on GSE's axes at `sceneMs`. L1 (SOHO, 1 % sunward of Earth:
   *  Helioviewer's LASCO headers give no position) and Earth (PUNCH, four satellites in low Earth orbit) lie on the
   *  Sun–Earth line of the frame's moment, turned to the scene's (0.04° an hour). STEREO: the Sun view's own position of
   *  the craft at the scene (`craftPos`, Sun-relative [R_E]); null without it. */
  function observerFor(ch, frameMs, sceneMs, craftPos) {
    const C = CMEs(), pole = C.sunAxes(sceneMs).pole;
    if (ch.craft) {
      if (!craftPos || !(norm(craftPos) > 0)) return null;
      return observer(craftPos, norm(craftPos) * RE_KM, pole);
    }
    const dir = C.turnZ([-1, 0, 0], C.sunLon(sceneMs) - C.sunLon(frameMs));
    return observer(dir, earthSun_km(frameMs) * (ch.view === "L1" ? 0.99 : 1), pole);
  }
  /** A Sun-centered point [km] in the observer's picture {x, y} [arcsec, tangent plane]; null at or behind the observer. */
  function project(p, o) {
    const range = o.dist - dot(p, o.dir);
    if (!(range > 0)) return null;
    return { x: dot(p, o.west) / range * ARCSEC, y: dot(p, o.north) / range * ARCSEC };
  }
  const elongation = (s) => Math.atan(Math.hypot(s.x, s.y) / ARCSEC) / DEG;
  /** Helioviewer draws most sources as seen from 1 au: an angle θ lands at θ × (the observer's distance / 1 au), except
   *  where the header's distance is a placeholder of exactly 1 au (LASCO), left alone. Not finite, or not 0.5–2 au: the
   *  placeholder. */
  function factor(dsun_m) {
    const au = AU_KM * 1000;
    if (!Number.isFinite(dsun_m) || dsun_m <= 0.5 * au || dsun_m >= 2 * au) return 1;
    return Math.abs(dsun_m - au) < 1 ? 1 : dsun_m / au;
  }
  /** A frame's picture: how sky angles become its pixels. SWPC's frames carry no header: their drawn disc is the Sun's
   *  size, so they are scaled by it (km per pixel on the plane through the Sun) rather than by an angle. */
  const picture = (ch, dsun_m) => ch.swpc ? { size: 512, scale: NaN, factor: 1, equidistant: false, kmPerPx: RSUN_KM * ch.keep / (256 * ch.rSun) }
    : { size: 512, scale: ch.scale, factor: factor(dsun_m), equidistant: !!ch.wide };
  /** Pixel coordinates (x right, y down from the top-left) of sky position `s` [arcsec]. PUNCH's mosaic is equidistant
   *  (distance from Sun center ∝ the elongation itself); the others gnomonic (∝ its tangent). */
  function pixel(s, pic) {
    let k = pic.factor / pic.scale;
    if (pic.equidistant) { const t = Math.hypot(s.x, s.y) / ARCSEC; if (t > 1e-12) k *= Math.atan(t) / t; }
    return [pic.size / 2 + s.x * k, pic.size / 2 - s.y * k];
  }
  /** The picture as a flat sheet through the Sun's center facing its observer, at true scale: the top-left corner and
   *  one pixel right and down [km]. On that plane the distance to the observer is the observer's own, so a tangent-plane
   *  picture maps onto it linearly and the orthographic view draws it with one affine transform. */
  function billboard(pic, o) {
    const k = pic.kmPerPx || o.dist * pic.scale / pic.factor / ARCSEC, right = mul(o.west, k), down = mul(o.north, -k), h = pic.size / 2;
    return { tl: mul(add(right, down), -h), right, down, size: pic.size, normal: o.dir };
  }
  /** A circle of `r_Rsun` about the Sun in the observer's sky plane, closed [km]. */
  function ring(r_Rsun, o, n = 72) {
    const r = r_Rsun * RSUN_KM;
    return Array.from({ length: n + 1 }, (_, i) => { const p = 2 * Math.PI * i / n; return add(mul(o.west, r * Math.cos(p)), mul(o.north, r * Math.sin(p))); });
  }
  /** Where a line of sight at elongation `e` and angle `phi` about Sun center (0 west, π/2 north) [rad] meets the
   *  Thomson surface [km]: D sin e from the Sun, D cos e from the observer, the two lines at a right angle. */
  function thomsonPoint(e, phi, o) {
    const los = add(mul(o.dir, -Math.cos(e)), mul(add(mul(o.west, Math.cos(phi)), mul(o.north, Math.sin(phi))), Math.sin(e)));
    return add(mul(o.dir, o.dist), mul(los, o.dist * Math.cos(e)));
  }
  /** The cone of DONKI analysis `a` (js/cme.js) in an observer's picture at `ms`: the rim at the front's distance, the
   *  nose, the point farthest from Sun center, and the axis's angle from the Sun → observer line [deg]. `r_km` the front's
   *  distance; `axis` its direction on the observer's axes. (For the SDO window's coronagraph view.) */
  function cone(a, axis, r_km, o, n = 96) {
    let u = cross(o.north, axis);
    if (norm(u) < 1e-9) u = cross([1, 0, 0], axis);
    u = unit(u);
    const v = cross(axis, u), half = a.halfAngle * DEG;
    const at = (h, ph) => project(mul(add(mul(axis, Math.cos(h)), mul(add(mul(u, Math.cos(ph)), mul(v, Math.sin(ph))), Math.sin(h))), r_km), o);
    const rim = [];
    for (let i = 0; i <= n; i++) { const p = at(half, 2 * Math.PI * i / n); if (p) rim.push(p); }
    const nose = project(mul(axis, r_km), o);
    if (!nose) return null;
    let outer = nose;
    for (let k = 1; k <= 8; k++) for (let i = 0; i <= 72; i++) {
      const p = at(half * k / 8, 2 * Math.PI * i / 72);
      if (p && elongation(p) > elongation(outer)) outer = p;
    }
    return { rim, nose, outermost: outer, fromObserver: Math.acos(Math.max(-1, Math.min(1, dot(axis, o.dir)))) / DEG, r_Rsun: r_km / RSUN_KM };
  }

  // ───────────────────────── reading ahead while the time bar plays (CoronagraphPlayback) ─────────────────────────
  // Each coronagraph reads ahead of the playhead on its own: one picture per frame of its cadence and no more often than
  // one every 2 s of real time, from 3 s of play ahead (a picture takes about a second to arrive) up to 14 s ahead. The
  // times lie on a fixed grid, so a second pass over the same hours asks for the same frames.
  const PLAY = { minSpacing_s: 2, lead_s: 3, lookahead_s: 14 };
  const playStep = (cadence_s, rate) => Math.max(cadence_s, rate * PLAY.minSpacing_s);
  /** The next time to read [ms], or null once it is beyond the lookahead. `reached`: the last one read (null at first);
   *  `t` the playhead [ms]; `rate` the play's speed (×). */
  function playNext(reached, t, cadence_s, rate) {
    const step = playStep(cadence_s, rate) * 1000, lead = t + rate * PLAY.lead_s * 1000;
    const first = Math.ceil(lead / step) * step, horizon = t + Math.max(rate * PLAY.lookahead_s * 1000, rate * PLAY.lead_s * 1000 + 2 * step);
    let next = first;
    if (reached != null && reached <= horizon) next = Math.max(first, reached + step);
    return next <= horizon ? next : null;
  }

  // ───────────────────────── words ─────────────────────────
  const full = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
  const sid = (ch) => ch.source ?? ch.swpc;
  const short = (ms) => { const d = new Date(ms); return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const hm = (ms) => { const d = new Date(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  /** "(+25 min)" or "(−3.6 h)" when a frame is 20 min or more from the scene's instant, else "". */
  function offset(dt, min = 20 * MIN) {
    if (Math.abs(dt) < min) return "";
    const s = dt < 0 ? "−" : "+", a = Math.abs(dt);
    return a < 90 * MIN ? ` (${s}${Math.round(a / MIN)} min)` : ` (${s}${(a / H).toFixed(1)} h)`;
  }
  /** The disc's caption: "LASCO 11:18 UT", the date when it is another UT day, how far from the instant, and how it is
   *  drawn. */
  function caption(ch, frameMs, sceneMs, opts = {}) {
    const sameDay = Math.floor(frameMs / 864e5) === Math.floor(sceneMs / 864e5);
    let s = `${ch.short} ${sameDay ? hm(frameMs) : short(frameMs)} ${UT()}${offset(frameMs - sceneMs)}`;
    // difference: true, or the earlier frame's time [ms] (one to three steps back, so it is named)
    if (opts.difference) s += typeof opts.difference === "number" ? ` · difference from ${hm(opts.difference)} ${UT()}` : " · difference";
    if (opts.facing != null) s += Math.abs(opts.facing) < 0.05 ? " · edge-on" : opts.facing < 0 ? " · from behind" : "";
    return s;
  }

  // ───────────────────────── NOAA SWPC's CCOR frames ─────────────────────────
  const SWPC = "https://services.swpc.noaa.gov";
  const swpcListURL = (ch) => `${SWPC}/products/animations/${ch.swpc}/${ch.swpc}.json`;
  /** SWPC's list of frames [{ url, time_tag }] → the frames, checked: [{ ms, url }], oldest first. Only a path in the
   *  channel's own folder is kept, so the page asks SWPC for nothing else. */
  function swpcFrames(ch, list) {
    if (!Array.isArray(list)) return [];
    const path = new RegExp(`^/images/animations/${ch.swpc}/\\d{8}_\\d{4}_${ch.swpc}_[A-Za-z0-9]+\\.jpg$`);
    const out = [];
    for (const r of list) {
      if (!r || typeof r.url !== "string" || typeof r.time_tag !== "string" || !path.test(r.url)) continue;
      const ms = Date.parse(r.time_tag);
      if (Number.isFinite(ms)) out.push({ ms, url: SWPC + r.url });
    }
    return out.sort((a, b) => a.ms - b.ms);
  }
  /** The frame nearest `q` [ms] as a lookup's answer { id, ms, dsun, url }, or null when none lies within one step. */
  function swpcNearest(ch, frames, q) {
    let best = null;
    for (const f of frames) if (!best || Math.abs(f.ms - q) < Math.abs(best.ms - q)) best = f;
    if (!best || Math.abs(best.ms - q) > ch.step) return null;
    return { id: Math.round(best.ms / MIN), ms: best.ms, dsun: NaN, url: best.url };
  }

  // ───────────────────────── Helioviewer ─────────────────────────
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
  /** The render of the frame at `ms` (Helioviewer picks the image nearest that time: the frame's own). */
  const pictureURL = (ch, ms) => `https://api.helioviewer.org/v2/takeScreenshot/?date=${iso(ms)}&imageScale=${ch.scale}&layers=%5B${ch.source},1,100%5D&x0=0&y0=0&width=512&height=512&display=true&watermark=false`;
  /** A lookup's answer from the helper page, checked: { id, ms, dsun } or null. */
  function closestOf(r) {
    if (!r || typeof r !== "object") return null;
    const id = r.id, date = r.date, dsun = r.dsun;
    if (!Number.isInteger(id) || id <= 0 || typeof date !== "string" || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?$/.test(date)) return null;
    const ms = Date.parse(date.replace(" ", "T") + "Z");
    return Number.isFinite(ms) ? { id, ms, dsun: Number.isFinite(dsun) ? dsun : NaN } : null;
  }

  /** Which image is nearest a time, asked through the sandboxed helper page hv-ask.html. Its frame is made the first time one is needed and holds that
   *  asker's lookups only, so that close() ends those on their way with it; unused for half a minute it is put away. ask(source, ms, most): { id, ms, dsun },
   *  null (none) or "failed", after `most` ms at the latest. Used by the coronagraphs, by each SDO window and by the Sun's globe (js/hso.js). */
  function asker() {
    let frame = null, ready = null, token = 0, ended = null, idle = null;
    const answers = new Map();
    function open() {
      if (ready) return ready;
      ready = new Promise((res) => {
        const f = document.createElement("iframe");
        f.hidden = true; f.setAttribute("sandbox", "allow-scripts"); f.setAttribute("aria-hidden", "true"); f.tabIndex = -1;
        f.title = "Helioviewer lookups";
        const timer = setTimeout(() => { end(); res(false); }, 20000);
        const hear = (e) => {
          if (e.source !== f.contentWindow || !e.data || typeof e.data !== "object") return;
          if (e.data.hvReady === true) { clearTimeout(timer); res(true); return; }
          const done = answers.get(e.data.hvAnswer);
          if (done) { answers.delete(e.data.hvAnswer); done(e.data.failed === true ? "failed" : closestOf(e.data.closest)); }
        };
        const end = () => { clearTimeout(timer); window.removeEventListener("message", hear); f.remove(); if (frame === f) { frame = ready = ended = null; } };
        window.addEventListener("message", hear);
        frame = f; ended = () => { end(); res(false); };
        f.src = "hv-ask.html?v=3";
        document.body.appendChild(f);
      });
      return ready;
    }
    const close = () => { clearTimeout(idle); if (ended) ended(); for (const done of [...answers.values()]) done("failed"); answers.clear(); };
    return {
      async ask(source, ms, most = 30000) {
        clearTimeout(idle);
        if (!(await open()) || !frame) return "failed";
        return new Promise((res) => {
          const t = ++token, over = (r) => { clearTimeout(timer); answers.delete(t); clearTimeout(idle); if (!answers.size) idle = setTimeout(close, 30e3); res(r); }, timer = setTimeout(() => over("failed"), most);
          answers.set(t, over);
          frame.contentWindow.postMessage({ hvAsk: { token: t, date: iso(ms), src: source } }, "*");
        });
      },
      close,
    };
  }

  // ───────────────────────── the pictures made see-through, without reading them ─────────────────────────
  //    Helioviewer's color tables saturate one or two channels first (LASCO C3's blue, PUNCH's red and green), so the
  //    sky is taken off the picture's brightness, not channel by channel, and the picture's own colors are put back
  //    after. Every step is a canvas blend mode: nothing is read back, and Safari draws it the same.
  function canvas(n) { const c = document.createElement("canvas"); c.width = c.height = n; return c; }
  /** An SWPC frame as a 512-px square like Helioviewer's renders: Sun-centered, `keep` px of the frame to its edge (so
   *  the corner captions and logo stay out), and black inside 2 R☉ (over the white circle drawn for the Sun). */
  function squareOf(im, ch) {
    const n = 512, c = canvas(n), g = c.getContext("2d"), s = (n / 2) / ch.keep, cx = ch.center[0] + 0.5, cy = ch.center[1] + 0.5;
    g.fillStyle = "#000"; g.fillRect(0, 0, n, n);
    g.save(); g.beginPath(); g.arc(n / 2, n / 2, n / 2, 0, 2 * Math.PI); g.clip();
    g.drawImage(im, n / 2 - cx * s, n / 2 - cy * s, (im.naturalWidth || im.width) * s, (im.naturalHeight || im.height) * s);
    g.restore();
    g.beginPath(); g.arc(n / 2, n / 2, 2 * ch.rSun * s, 0, 2 * Math.PI); g.fill();
    return c;
  }
  /** The field's radius in the 512-px square [px]: Helioviewer's renders are scaled as from 1 au (959.6″ to R☉). */
  const fieldPx = (ch) => ch.swpc ? ch.field * ch.rSun * 256 / ch.keep : ch.field * 959.6 / ch.scale;
  /** `g`'s picture kept only inside the field: the renders' square corners hold the field stop's edges, which the sky
   *  (averaged around each circle, black outside the field included) would light. */
  function toField(g, n, ch) {
    g.save(); g.globalCompositeOperation = "destination-in";
    g.beginPath(); g.arc(n / 2, n / 2, fieldPx(ch), 0, 2 * Math.PI); g.fill();
    g.restore();
  }
  /** The picture's brightness as gray, n × n: drawn on neutral gray with the luminosity blend. */
  function gray(src, n) {
    const c = canvas(n), g = c.getContext("2d");
    g.fillStyle = "rgb(128,128,128)"; g.fillRect(0, 0, n, n);
    g.globalCompositeOperation = "luminosity"; g.drawImage(src, 0, 0, n, n);
    return c;
  }
  /** `g`'s picture less `v` (0–255) everywhere, floored at zero: max(x, v) − v, per channel. */
  function lessConstant(g, n, v) {
    g.save();
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.globalCompositeOperation = "lighten"; g.fillRect(0, 0, n, n);
    g.globalCompositeOperation = "difference"; g.fillRect(0, 0, n, n);
    g.restore();
  }
  /** `g`'s picture less the picture `b` (drawn at n × n), floored at zero. */
  function lessPicture(g, n, b) {
    g.save();
    g.globalCompositeOperation = "lighten"; g.drawImage(b, 0, 0, n, n);
    g.globalCompositeOperation = "difference"; g.drawImage(b, 0, 0, n, n);
    g.restore();
  }
  /** `g`'s picture doubled `times` times (drawn onto itself, adding). */
  function gain(g, c, times) {
    g.save(); g.globalCompositeOperation = "lighter";
    for (let i = 0; i < times; i++) g.drawImage(c, 0, 0);
    g.restore();
  }
  /** Each pixel the least ("darken") or the most ("lighten") of the (2r + 1)² square about it: across, then down. */
  function morph(g, n, op, r) {
    for (const [ax, ay] of [[1, 0], [0, 1]]) {
      const copy = canvas(n);
      copy.getContext("2d").drawImage(g.canvas, 0, 0);
      g.save(); g.globalCompositeOperation = op;
      for (let d = -r; d <= r; d++) if (d) g.drawImage(copy, d * ax, d * ay);
      g.restore();
    }
  }
  /** The sky's level at each distance from Sun center: the picture turned about its center 16 times and averaged, at
   *  128 px (drawn stretched where it is used). Streamers and CMEs fill a small part of each circle, so this is the
   *  background, a little above its median. */
  function radialProfile(src) {
    const m = 128, c = canvas(m), g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.globalCompositeOperation = "lighter"; g.globalAlpha = 1 / 16;
    for (let k = 0; k < 16; k++) {
      const a = 2 * Math.PI * k / 16, ca = Math.cos(a), sa = Math.sin(a);
      g.setTransform(ca, sa, -sa, ca, m / 2 - (ca * m / 2 - sa * m / 2), m / 2 - (sa * m / 2 + ca * m / 2));
      g.drawImage(src, 0, 0, m, m);
    }
    return c;
  }
  /** Where the picture has any light at all, white; where it is black (the occulter, outside the field), black. */
  function fieldMask(im, n) {
    const m = gray(im, n);
    gain(m.getContext("2d"), m, 8);                     // ×256: any light saturates
    return m;
  }
  /** The sky under PUNCH's features: the picture opened (each pixel the least, then the most, of a 9° square about
   *  it), at 128 px, drawn smooth. An opening follows steps and slopes, so the mosaic's tiles at different levels and the
   *  steep fall of brightness near the Sun stay in the sky; what is narrower than the square (streamers, CME fronts,
   *  stars) does not. The occulter and the corners are filled white first, so the fall near the Sun is not cut short
   *  by them. Helios judges each 0.5° cell against the median of the cells within about 4° in elongation and 24°
   *  around the Sun, lit from twice the noise: on four renders from 2025 (Aug 10, Sep 22, Oct 17, Dec 15) that lit
   *  9–16 % of the field, and this, from 10 steps up, lit 8–20 %, most of it the same places (overlap 0.27–0.47 of the
   *  union; a level at each distance from the Sun less 32-px block means lit 2–5 %, overlap 0.10–0.35). */
  function skyBelow(base, mask, n) {
    const f = canvas(n), fg = f.getContext("2d");
    fg.drawImage(mask, 0, 0);
    fg.globalCompositeOperation = "difference"; fg.fillStyle = "#fff"; fg.fillRect(0, 0, n, n);   // the black, white
    fg.globalCompositeOperation = "lighten"; fg.drawImage(base, 0, 0);
    let c = f;
    for (let k = n >> 1; k >= 128; k >>= 1) { const d = canvas(k); d.getContext("2d").drawImage(c, 0, 0, k, k); c = d; }
    const g = c.getContext("2d");
    morph(g, 128, "darken", 6); morph(g, 128, "lighten", 6);
    return c;
  }
  /** The picture as light: its sky dark, what stands above it kept in its own colors. Margins are in 8-bit steps.
   *  PUNCH is judged against the sky under its features (`skyBelow`): on four renders from 2025 (Aug 10, Sep 22,
   *  Oct 17, Dec 15) its tiles sit at levels up to a saturated white apart (stray light), so a level at each distance
   *  from the Sun lit whole tiles, and block means lit their edges and a ring near the Sun. Its stars and thin seams
   *  are then taken out (least, then most, of each 5 × 5 square): its field reaches 45° and would fill the view with
   *  them; Helios's 0.5° cells' medians do the same. */
  function seeThrough(im, ch) {
    const n = 512, base = gray(im, n), c = canvas(n), g = c.getContext("2d");
    const mask = ch.wide ? fieldMask(im, n) : null;
    g.drawImage(base, 0, 0);
    lessPicture(g, n, ch.wide ? skyBelow(base, mask, n) : radialProfile(base));
    lessConstant(g, n, ch.wide ? 10 : 6);
    if (ch.wide) {
      morph(g, n, "darken", 2); morph(g, n, "lighten", 2);
      const q = canvas(128);                                              // softened over 4 × 4 px: the square's steps
      q.getContext("2d").drawImage(c, 0, 0, 128, 128);
      g.clearRect(0, 0, n, n); g.drawImage(q, 0, 0, n, n);
      g.save(); g.globalCompositeOperation = "multiply"; g.drawImage(mask, 0, 0); g.restore();   // only inside the field
    }
    gain(g, c, ch.swpc ? 0 : 1);                                          // SWPC's frames come stretched already
    const o = canvas(n), og = o.getContext("2d");
    og.drawImage(im, 0, 0, n, n);                                         // the picture's own hue…
    og.globalCompositeOperation = "luminosity"; og.drawImage(c, 0, 0);    // …at the brightness that stands above its sky
    og.globalCompositeOperation = "screen"; og.drawImage(o, 0, 0);       // a lift for the faint outer streamers
    if (!ch.wide) toField(og, n, ch);
    return o;
  }
  /** What brightened since the earlier frame, in white: max(this − earlier, 0) in brightness, softened over 2 × 2
   *  pixels, cut 10 steps above zero and raised eightfold. */
  function brightening(im, before, ch) {
    const n = 512, c = canvas(n), g = c.getContext("2d");
    g.drawImage(gray(im, n), 0, 0);
    lessPicture(g, n, gray(before, n));
    const h = canvas(n / 2), hg = h.getContext("2d");
    hg.drawImage(c, 0, 0, n / 2, n / 2);
    g.clearRect(0, 0, n, n); g.drawImage(h, 0, 0, n, n);
    lessConstant(g, n, 10);
    gain(g, c, 3);
    if (ch && !ch.wide) toField(g, n, ch);
    return c;
  }

  // ───────────────────────── the frames (CoronagraphFrames + CoronagraphBillboardModel) ─────────────────────────
  const MAX_FRAMES = 24, LOOK_GAP = 400, PICTURE_GAP = 1000, IN_FLIGHT = 2, SETTLE = 400;

  /** The pictures for the Sun view. `onChange` is called when a frame arrives or a status changes. */
  function model(onChange) {
    const DROP = { dropped: true };   // what a queued job resolves with when it was dropped unasked
    const looks = new Map();          // `${sid}|${q}` → { state: "asking"|"found"|"missing"|"failed", c, at, wait }
    const frames = new Map();         // `${sid}_${id}` → { ch, id, ms, dsun, key, im, plain, diff, before, noEarlier, loading }
    const lists = new Map();          // SWPC folder → { at, frames, wait }
    const farAt = {};                 // channel key → the nearest image's time, when it is too far to read
    const order = [];                 // frame keys, least recently used first
    const state = {};                 // channel key → "loading" | "missing" | "failed" | "ready"
    const reached = {}, following = {};
    const lookQ = [], picQ = [];
    let lastLook = -1e9, lastPic = -1e9, inLook = 0, inPic = 0, pumpTimer = null, settleTimer = null, settleKey = "", gen = 0, playhead = 0;
    let swpcWake = null;
    const helio = asker();                                    // one helper page for every lookup
    const changed = () => { if (onChange) onChange(); };

    const { retryAfter, restLeft } = root.NowRules || require("./now-rules.js");
    let swpcRest = 0;                                         // until when SWPC wants to be left alone, where it refused and named a time (Retry-After)
    /** SWPC's frames for `ch`'s folder, read again after 5 min (SWPC adds one every 15). A refresh that fails keeps the
     *  frames already read and is not tried again for a minute, nor before `swpcRest`; null when SWPC has not answered at all. */
    function swpcList(ch) {
      let L = lists.get(ch.swpc);
      if (swpcListFresh(L, Date.now())) return Promise.resolve(L.frames);
      if (restLeft(swpcRest, Date.now())) return Promise.resolve((L && L.frames) || null);
      if (L && L.wait) return L.wait;
      if (!L) { L = {}; lists.set(ch.swpc, L); }
      const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 30000);
      const failed = () => { L.failAt = Date.now(); return L.frames || null; };
      L.wait = fetch(swpcListURL(ch), { cache: "no-cache", signal: ac.signal })
        .then((r) => { if (r.ok) return r.json(); swpcRest = Date.now() + Math.max(restLeft(swpcRest, Date.now()), retryAfter(r.headers, Date.now())); return null; })
        .then((j) => { if (!Array.isArray(j)) return failed(); L.frames = swpcFrames(ch, j); L.at = Date.now(); return L.frames; })
        .catch(failed)
        .finally(() => { clearTimeout(timer); L.wait = null; });
      return L.wait;
    }
    /** The image of `ch` nearest `q` [ms]: { id, ms, dsun[, url] }, null (none), or "failed". 30 s at most. */
    async function ask(ch, q) {
      if (ch.swpc) { const fr = await swpcList(ch); return fr ? swpcNearest(ch, fr, q) : "failed"; }
      return helio.ask(ch.source, q);
    }

    // the two queues, paced: a lookup every 0.4 s and a picture every second at most, two of each in flight
    function pump() {
      pumpTimer = null;
      const now = performance.now();
      for (const Q of [lookQ, picQ]) for (let i = Q.length - 1; i >= 0; i--) if (Q[i].stale && Q[i].stale()) { Q[i].done(DROP); Q.splice(i, 1); }
      if (lookQ.length && inLook < IN_FLIGHT && now >= lastLook + LOOK_GAP) {
        const j = lookQ.shift(); inLook++; lastLook = now;
        j.run().then((r) => { inLook--; j.done(r); pump(); }, () => { inLook--; j.done("failed"); pump(); });
      }
      if (picQ.length && inPic < IN_FLIGHT && now >= lastPic + PICTURE_GAP) {
        const j = picQ.shift(); inPic++; lastPic = now;
        j.run().then((r) => { inPic--; j.done(r); pump(); }, () => { inPic--; j.done(null); pump(); });
      }
      const wL = lookQ.length && inLook < IN_FLIGHT ? lastLook + LOOK_GAP - now : Infinity;
      const wP = picQ.length && inPic < IN_FLIGHT ? lastPic + PICTURE_GAP - now : Infinity;
      if (Math.min(wL, wP) < Infinity) pumpTimer = setTimeout(pump, Math.max(10, Math.min(wL, wP)));
    }
    const queue = (Q, run, stale) => new Promise((done) => { Q.push({ run, done, stale }); if (!pumpTimer) pump(); });

    /** Which image is nearest `ms`, asked to the nearest five minutes and kept; a failure is asked again after a minute. */
    function lookup(ch, ms, stale) {
      const q = Math.round(Math.min(ms, Date.now()) / 300e3) * 300e3, key = `${sid(ch)}|${q}`;
      let L = looks.get(key);
      const recheck = L && L.state !== "asking" && swpcAskAgain(L, ch, q, Date.now());   // SWPC's newest frames still arriving
      if (L && (L.state === "found" || L.state === "missing") && !recheck) return Promise.resolve(L);
      if (L && L.state === "failed" && Date.now() - L.at < 60e3) return Promise.resolve(L);
      if (L && L.wait) return L.wait;
      L = { state: "asking", wait: null };
      looks.set(key, L);
      L.wait = queue(lookQ, () => ask(ch, q), stale).then((r) => {
        L.wait = null; L.at = Date.now();
        if (r === DROP) { looks.delete(key); return DROP; }
        if (r === "failed") L.state = "failed";
        else if (r) { L.state = "found"; L.c = r; }
        else L.state = "missing";
        return L;
      });
      return L.wait;
    }
    function touch(key) { const i = order.indexOf(key); if (i >= 0) order.splice(i, 1); order.push(key); }
    /** The oldest frames go first; one still loading is kept. */
    function evict() {
      for (let i = 0; order.length > MAX_FRAMES && i < order.length;) {
        const f = frames.get(order[i]);
        if (f && f.loading) { i++; continue; }
        frames.delete(order[i]); order.splice(i, 1);
      }
    }
    /** The picture of image `c`, its see-through copy made: the frame, null (it failed) or DROP. */
    function frameOf(ch, c, stale) {
      const key = `${sid(ch)}_${c.id}`;
      let f = frames.get(key);
      if (f) { touch(key); return f.loading || Promise.resolve(f); }
      f = { ch, id: c.id, ms: c.ms, dsun: c.dsun, key, im: null, plain: null, diff: null, before: null, noEarlier: false, loading: null };
      frames.set(key, f); touch(key);
      f.loading = queue(picQ, () => loadImage(c.url || pictureURL(ch, c.ms)), stale).then((im) => {
        f.loading = null;
        if (im && im !== DROP && ch.swpc) { try { im = squareOf(im, ch); } catch (e) { im = null; } }
        if (!im || im === DROP) { frames.delete(key); const i = order.indexOf(key); if (i >= 0) order.splice(i, 1); return im === DROP ? DROP : null; }
        f.im = im;
        try { f.plain = seeThrough(im, ch); } catch (e) { f.plain = null; }
        evict();
        changed();
        return f;
      });
      return f.loading;
    }
    /** The frame nearest `ms` read if need be, with its see-through picture and, for a difference, the one before it. */
    async function ready(ch, ms, difference, stale) {
      const L = await lookup(ch, ms, stale);
      if (L === DROP) return;
      if (L.state !== "found") {
        if (!nearest(ch, ms)) state[ch.key] = L.state === "missing" ? "missing" : "failed";
        changed();
        return;
      }
      // a nearest image too far from the time to be hung is not read (K-Cor's gaps run to a year)
      if (Math.abs(L.c.ms - ms) > REACH) {
        if (!nearest(ch, ms)) { state[ch.key] = "far"; farAt[ch.key] = L.c.ms; }
        changed();
        return;
      }
      const f = await frameOf(ch, L.c, stale);
      if (f === DROP) return;
      if (!f) { if (!nearest(ch, ms)) { state[ch.key] = "failed"; changed(); } return; }
      state[ch.key] = "ready";
      if (!difference || f.diff || f.noEarlier) { changed(); return; }
      // the earlier frame: one, two or three steps back, a different image no more than three steps before
      for (let back = 1; back <= 3; back++) {
        const E = await lookup(ch, f.ms - back * ch.step, stale);
        if (E === DROP || E.state === "failed") return;
        if (E.state !== "found" || E.c.id === f.id || E.c.ms >= f.ms || f.ms - E.c.ms > 3 * ch.step) continue;
        const b = await frameOf(ch, E.c, stale);
        if (!b || b === DROP) return;
        if (frames.has(f.key)) { try { f.diff = brightening(f.im, b.im, ch); f.before = b.ms; } catch (e) { f.diff = null; } }
        changed();
        return;
      }
      f.noEarlier = true;
      changed();
    }
    /** Held frames of `ch`, nearest `ms` first. */
    function held(ch, ms) {
      const out = [];
      for (const f of frames.values()) if (f.ch === ch && f.im) out.push(f);
      return out.sort((a, b) => Math.abs(a.ms - ms) - Math.abs(b.ms - ms));
    }
    const nearest = (ch, ms) => held(ch, ms)[0] || null;

    return {
      /** Called with each drawing: the coronagraphs on, the instant, and whether the time bar plays (and how fast). */
      want({ ms, chans, difference, playing, rate, follow }) {
        playhead = ms;
        if (!chans.length) { this.clear(); return; }
        // a recent time whose CCOR frame has not been posted yet: the time is settled again every 5.5 min (lookup asks
        // SWPC again then), and the view woken for it, until the frame arrives
        const waiting = !playing && chans.some(ch => swpcWaiting(ch, ms, nearest(ch, ms), Date.now()));
        if (waiting && !swpcWake) swpcWake = setTimeout(() => { swpcWake = null; changed(); }, SWPC_WAKE);
        if (playing && follow) {
          settleKey = "";
          for (const ch of chans) {
            if ((following[ch.key] || 0) >= 2) continue;
            const next = playNext(reached[ch.key] ?? null, ms, ch.step / 2000, Math.max(1, rate || 600));
            if (next == null) continue;
            reached[ch.key] = next;
            if (next > Date.now() || !covers(ch, next)) continue;
            following[ch.key] = (following[ch.key] || 0) + 1;
            const g = gen;
            // dropped unasked once the playhead is more than a step past it, or the play stopped
            ready(ch, next, difference, () => g !== gen || playhead - next > ch.step).finally(() => { following[ch.key]--; });
          }
          return;
        }
        const key = [Math.round(ms / MIN), chans.map(c => c.key).join(","), difference ? 1 : 0, waiting ? Math.floor(Date.now() / SWPC_WAKE) : 0].join("|");
        if (key === settleKey) return;
        settleKey = key; gen++;
        for (const k in reached) delete reached[k];
        for (const ch of chans) { const f = nearest(ch, ms); if (!f || Math.abs(f.ms - ms) > ch.step) state[ch.key] = "loading"; }
        clearTimeout(settleTimer);
        const g = gen;
        settleTimer = setTimeout(() => {
          if (g !== gen) return;
          for (const ch of chans) {
            if (covers(ch, ms) && ms <= Date.now() + 5 * MIN) ready(ch, ms, difference, () => g !== gen);
            else { state[ch.key] = "missing"; changed(); }
          }
        }, SETTLE);
        changed();
      },
      /** What to hang for `ch` at `ms`: the nearest held frame whose picture is made (nearest *ready*, so the disc does not
       *  blink out while the next arrives), within three hours: { frame, canvas, before } or null. */
      sheet(ch, ms, difference) {
        for (const f of held(ch, ms)) {
          if (Math.abs(f.ms - ms) > REACH) return null;
          if (difference && f.diff) { touch(f.key); return { frame: f, canvas: f.diff, before: f.before }; }
          if (f.plain) { touch(f.key); return { frame: f, canvas: f.plain, before: null }; }
        }
        return null;
      },
      /** One line per coronagraph for the View panel. `craftKnown(ch)`: whether the Sun view has that craft's position. */
      lines(chans, ms, craftKnown) {
        return chans.map((ch) => {
          if (ch.swpc && ms >= ch.start && !covers(ch, ms)) return `${ch.name}: NOAA SWPC keeps only the last day of these pictures.`;
          if (!covers(ch, ms)) return `${ch.name}: no images at this time.`;
          if (ch.craft && !craftKnown(ch)) return `${ch.name}: ${ch.craft}'s position is not loaded, so it is not drawn.`;
          const f = nearest(ch, ms);
          if (f) {
            const dt = f.ms - ms, far = Math.abs(dt) > REACH ? " Too far from this time, not drawn." : "";
            return `${ch.name}: ${short(f.ms)} ${UT()}${offset(dt, 90e3)}.${far}`;
          }
          const s = state[ch.key];
          // Helioviewer answers a time past its last PUNCH frame with that frame ("far"), never with nothing
          if (s === "far") return `${ch.name}: the nearest image is from ${full(farAt[ch.key])} ${UT()}, too far from this time to draw.${ch.wide && farAt[ch.key] < ms && ms > Date.now() - 70 * 864e5 ? " PUNCH's pictures reach Helioviewer six to eight weeks late." : ""}`;
          if (s === "missing") return ch.wide && ms > Date.now() - 60 * 864e5 ? `${ch.name}: no image yet. PUNCH's pictures reach Helioviewer six to eight weeks late.` : `${ch.name}: no image near this time.`;
          if (s === "failed") return `${ch.name}: ${ch.swpc ? "NOAA SWPC" : "Helioviewer"} did not answer.`;
          return `${ch.name}: finding the frame…`;
        });
      },
      /** Whether anything is being read. */
      get busy() { return inLook + inPic + lookQ.length + picQ.length > 0; },
      /** Everything dropped: the option is off (a played day holds ~70 MB of pictures otherwise). */
      clear() {
        gen++; settleKey = "";
        clearTimeout(swpcWake); swpcWake = null;
        for (const k in reached) delete reached[k];
        if (!frames.size && !looks.size && !lists.size) return;
        frames.clear(); order.length = 0; looks.clear(); lists.clear();
        for (const k in farAt) delete farAt[k];
        for (const k in state) delete state[k];
      },
    };
  }

  /** An image, or null on an error or after 40 s. */
  function loadImage(url) {
    return new Promise((res) => {
      const im = new Image(), timer = setTimeout(() => { im.onload = im.onerror = null; im.src = ""; res(null); }, 40000);
      im.decoding = "async"; im.alt = "";
      im.onload = () => { clearTimeout(timer); (im.decode ? im.decode() : Promise.resolve()).then(() => res(im), () => res(im)); };
      im.onerror = () => { clearTimeout(timer); res(null); };
      im.src = url;
    });
  }

  const api = {
    CHANNELS, REACH, channels, covers, earthSun_km, observer, observerFor, project, elongation, factor, picture, pixel, billboard,
    ring, thomsonPoint, cone, PLAY, playStep, playNext, caption, offset, pictureURL, closestOf, asker, model, RSUN_KM, RE_KM, AU_KM,
    SWPC_KEEPS, SWPC_RECENT, SWPC_WAKE, swpcListURL, swpcFrames, swpcNearest, swpcListFresh, swpcAskAgain, swpcWaiting, fieldPx,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CORONA = api;
})(typeof window !== "undefined" ? window : globalThis);

/* The ionosphere on the LEO view's globe (2026-12-31): what is asked for and when, what js/iono-gl.js draws of it, and what the card, the key and the pointer say.
 * The maps are js/iono-data.js's, the card is js/iono-card.js. It is joined to the view as the weather is (js/weather-layer.js), at the lines marked IONO.
 *
 *   IonoLayer.layer({ request (draw again), stage (the figure's element), moving: () => the time runs or is held }) → {
 *     on, set({ mode, dim, own }), pause(on),
 *     begin(ms)                 once a redraw: the moment on screen; asks for what is missing
 *     ground(ctx, view, dpr)    over the map, under the aurora
 *     point(lat, lon) / show(…) / away()   the line at the pointer
 *     info()                    what the card and the key say
 *   }
 *
 * mode: "off", one of GloTEC's quantities ("tec", "anomaly", "height", "density"), or "radio", D-RAP. One at a time, for each colors the whole globe; for the same reason the page has
 * either this or the weather (js/hso.js). While it is off nothing is made and nothing is asked for: the parts that read and draw are loaded when it is first turned on.
 *
 * The colors, their ranges and how dense they lie, the units and the captions are the Mac app's (MMSTrackerCore, ITMGrid.swift), so that a value has the same color in both.
 *
 * Which map
 *   - The one nearest to the moment on screen, five minutes away at most; at the present the newest, which is about 25 minutes old. Its own time is always said. No line is drawn between
 *     two maps: a map is 2.5 MB, and TEC changes little in five minutes.
 *   - A page left open at the present takes a new map every twenty minutes or so and a new D-RAP map every two, and none while it is not looked at.
 *   - While the time runs or is held nothing is asked for. The last map stays, fainter, and goes where NOAA has none.
 */
(function (root) {
  "use strict";
  const HAND = !!(root.HsoDevice && root.HsoDevice.hand);   // (a phone or an iPad: js/device.js)
  const MIN = 60e3, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const { load, seat, own: shared, when, day, hm } = root.WeatherLayer;
  const COAST = "assets/data/coastline.bin";
  let D = root.IonoData || null, parts = null;
  const tag = root.document && root.document.currentScript, PARTS = tag && tag.dataset.with ? tag.dataset.with.split(" ") : [];
  const need = () => parts || (parts = Promise.all(PARTS.map(load)).then(() => { D = root.IonoData; }, (e) => { parts = null; throw e; }));

  // ───────────────────────── the scales of color ─────────────────────────
  /** Colors at places from 0 to 1, with straight lines between them (ITMRamp). Violet, for the seas are blue and the aurora is green. */
  const evenly = (hex) => hex.map((c, i) => [i / (hex.length - 1), c]);
  // (TEC is yellow since 2026-12-31, as in the Mac app: violet is the wind's.)
  const YELLOW = evenly([0x484500, 0x5a5700, 0x6e6a00, 0x827d00, 0x969101, 0xaba501, 0xc1ba01, 0xd7cf00, 0xece535]);
  const VIOLET = evenly([0x460d95, 0x572bab, 0x6843bf, 0x7a5bd1, 0x8d72e3, 0xa18af2, 0xb5a2ff, 0xc9befe, 0xded9fe]), ORANGE = evenly([0x793800, 0x914502, 0xab5202, 0xc56005, 0xd6742f, 0xe58b50, 0xf3a16f, 0xfeb98f, 0xffd4bb]),
    BOTH = [[0, 0x6aa2e1], [0.25, 0x3983cf], [0.425, 0x0264b4], [0.5, 0x383838], [0.575, 0xb51f27], [0.75, 0xd04f4c], [1, 0xe47b74]];
  function colorOf(ramp, t) {
    const i = Math.max(1, ramp.findIndex(([x]) => x >= t)), [x0, a] = ramp[i - 1], [x1, b] = ramp[i], f = clamp((t - x0) / (x1 - x0), 0, 1);
    return [16, 8, 0].map(s => (a >> s & 255) + ((b >> s & 255) - (a >> s & 255)) * f);
  }
  /** How dense a color lies on the ground (ITMScale.Opacity). */
  const DENSE = { rising: (t) => 0.08 + 0.72 * t ** 0.75, constant: () => 0.70, fromZero: (t) => 0.88 * Math.abs(2 * t - 1) ** 0.7, noneAtZero: (t) => 0.45 + 0.45 * t };
  /** The quantities. usual: the scale's ends, in the file's units, chosen for the Mac app from the storm of January 20, 2026. limit: the ends that a reader may give, and the least width.
   *  per: the unit of the fields for the ends. clear: up to this value nothing is drawn. */
  const Q = {
    tec: { label: "TEC", name: "TEC", unit: "TECU", ramp: YELLOW, dense: "rising", usual: [0, 100], ticks: [0, 25, 50, 75, 100], limit: [0, 400, 2], curve: true, say: "Vertical total electron content. 1 TECU is 10¹⁶ electrons per square meter." },
    anomaly: { label: "Anomaly", name: "TEC anomaly", unit: "TECU", ramp: BOTH, dense: "fromZero", both: true, usual: [-30, 30], ticks: [-30, -15, 0, 15, 30], limit: [0, 200, 1], curve: true, say: "TEC minus its 30-day median. Red is above the median. Blue is below it." },
    height: { label: "Height", name: "Peak height, hmF2", unit: "km", ramp: VIOLET, dense: "constant", usual: [200, 500], ticks: [200, 300, 400, 500], limit: [100, 1000, 10], curve: true, say: "Height of the F2 layer's peak." },
    density: { label: "Density", name: "Peak density, NmF2", unit: "m⁻³", ramp: VIOLET, dense: "rising", log: true, usual: [3e10, 3e12], ticks: [3e10, 1e11, 1e12, 3e12], limit: [1e9, 1e14, 1.5], per: 1e11, field: "10¹¹ m⁻³", curve: true, say: "Peak electron density of the F2 layer." },
    radio: { label: "Radio", name: "HF absorption", unit: "MHz", ramp: ORANGE, dense: "noneAtZero", usual: [0, 35], ticks: [0, 10, 20, 30], limit: [0, 100, 1], clear: 0.05, say: "Highest radio frequency absorbed by 1 dB. Clear areas have no absorption.", partly: "Highest radio frequency absorbed by 1 dB. Clear areas have no absorption or no value." },
  };
  const ELECTRONS = ["tec", "anomaly", "height", "density"], MODES = ["off", ...ELECTRONS, "radio"];
  const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹", power = (n) => (n < 0 ? "⁻" : "") + [...String(Math.abs(n))].map(c => SUP[c]).join("");
  /** A mark's number: signed on the scale with two arms, a power of ten on a logarithm's. */
  function label(k, v) {
    const q = Q[k], wide = Math.abs(rangeOf(k)[1] - rangeOf(k)[0]) >= 10, n = (x) => String(wide ? Math.round(x) : Math.round(10 * x) / 10);
    if (q.log) { const e = Math.floor(Math.log10(v) + 1e-9), m = v / 10 ** e; return Math.abs(m - 1) < 0.05 ? `10${power(e)}` : `${n(m).length > 1 ? m.toFixed(1) : Math.round(m)}×10${power(e)}`; }
    return q.both ? (v > 0 ? `+${n(v)}` : v < 0 ? `−${n(-v)}` : "0") : n(v);
  }
  /** A value with its unit, as the Mac app says it. */
  function format(k, v) {
    if (!Number.isFinite(v)) return "no value";
    if (k === "tec") return `${v.toFixed(1)} TECU`;
    if (k === "anomaly") return `${v >= 0.05 ? "+" : v <= -0.05 ? "−" : ""}${Math.abs(v).toFixed(1)} TECU`;
    if (k === "height") return `${Math.round(v)} km`;
    if (k === "density") { if (!v) return "0 m⁻³"; let e = Math.floor(Math.log10(Math.abs(v)) + 1e-9), m = v / 10 ** e; if (Math.abs(Math.round(10 * m) / 10) >= 10) { m /= 10; e++; } return `${m.toFixed(1)}×10${power(e)} m⁻³`; }
    return v <= 0.05 ? "none" : `${v.toFixed(1)} MHz`;
  }

  /** A visitor's own ends for the scales, by quantity, only those that were changed. */
  const own = { ranges: {} }, scales = new Map();
  const rangeOf = (k) => own.ranges[k] || Q[k].usual;
  /** Sets the ends of a scale, in the file's units; for the anomaly the upper one alone counts. null: the usual ones again. false where they make no range. */
  function setRange(k, r) {
    const q = Q[k]; if (!q) return false;
    if (r) {
      const [a, b, least] = q.limit, hi = clamp(+r[1], a, b), lo = q.both ? -hi : clamp(+r[0], a, b);
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || (q.log ? hi / lo < least : hi - lo < least)) return false;
      if (Math.abs(lo - q.usual[0]) < 1e-6 * hi && Math.abs(hi - q.usual[1]) < 1e-6 * hi) delete own.ranges[k]; else own.ranges[k] = [lo, hi];
    } else delete own.ranges[k];
    scales.delete(k); return true;
  }
  /** Takes choices as they were kept ({ ranges }); what is not one is left out. */
  function setOwn(p) { if (p && p.ranges && typeof p.ranges === "object") { own.ranges = {}; for (const k in Q) if (Array.isArray(p.ranges[k])) setRange(k, p.ranges[k]); scales.clear(); } }
  /** → { lo, hi, log, table: 256 × RGBA, name, unit, ticks: [[place 0 to 1, words]], short: the same with fewer of them } and what js/iono-gl.js needs. */
  function scale(k) {
    if (!scales.has(k)) {
      const q = Q[k], [lo, hi] = rangeOf(k), at = (v) => (q.log ? Math.log(v / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo)), T = new Uint8Array(1024);
      for (let i = 0; i < 256; i++) { const t = i / 255, c = colorOf(q.ramp, t); T.set([...c.map(Math.round), Math.round(255 * DENSE[q.dense](t))], 4 * i); }
      const inner = q.log ? Array.from({ length: 16 }, (_, i) => 10 ** i).filter(v => at(v) > 0.14 && at(v) < 0.86) : [(lo + hi) / 2], ticks = (own.ranges[k] ? [lo, ...inner, hi] : q.ticks).map(v => [at(v), label(k, v)]);
      scales.set(k, { key: k, lo, hi, log: !!q.log, table: T, per: q.log ? 1e12 : 1, curve: !!q.curve, clear: q.clear, name: q.name, unit: q.unit, ticks, short: ticks.length < 4 && !q.log ? ticks : q.log ? [ticks[0], ticks[ticks.length - 1]] : k === "radio" ? ticks : ticks.length === 5 ? [ticks[0], ticks[2], ticks[4]] : [ticks[0], ticks[ticks.length - 1]] });
    }
    return scales.get(k);
  }

  // ───────────────────────── the layer ─────────────────────────
  /** How long a request that failed is left alone (longer where NOAA named a later time), and how old the map of the present may grow. */
  const PAUSE = { offline: 40e3, slow: 60e3, rest: 40e3, refused: 10 * MIN, none: 10 * MIN, gap: 5 * MIN, bad: 10 * MIN, before: 30 * MIN, future: MIN, past: MIN }, STALE = 46 * MIN, REST = 350;
  function layer(o) {
    const st = { mode: "off", dim: false, paused: false, ms: 0, told: "", timer: 0, soon: 0, moved: 0, at: 0, lacks: 0 };
    let data = null, G = null, noCard = false, tip = null, tipAt = null, tipTimer = 0, shore = null, shoreAt = 0, flight = null;
    /** What is held of each of the two products: { map, was, born, bad: { why, edge, until, of }, done: { of, until }: what was asked for last and is the best there is }. */
    const has = { glotec: { map: null, was: null, born: 0, bad: null, done: null }, radio: { map: null, was: null, born: 0, bad: null, done: null } };
    const calmQ = root.matchMedia ? root.matchMedia("(prefers-reduced-motion: reduce)") : null, calm = () => !!calmQ && calmQ.matches;
    const on = () => st.mode !== "off", kind = () => (st.mode === "radio" ? "radio" : "glotec"), H = () => has[kind()], running = () => !!(o.moving && o.moving());
    function coast() {
      if (!shore && Date.now() - shoreAt > 5 * MIN) { shoreAt = Date.now(); root.fetch(COAST).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status)))).then((b) => { shore = root.WeatherGL.coastOf(b); o.request(); }).catch((e) => console.warn("[iono] no coastline:", e.message)); }
      return shore;
    }

    // ── what is asked for ──
    /** Whether a map is of the moment: GloTEC's within ten minutes, or up to three hours older where the list has none since; D-RAP's within half an hour. */
    function fits(g, ms) {
      if (!g || !D) return false;
      if (g.source === "D-RAP") return Math.abs(ms - g.time) <= D.LIVE;
      const L = data && data.last, end = L ? L[L.length - 1].t : g.time;
      return Math.abs(ms - g.time) <= D.NEAR || (ms >= g.time && ms - g.time <= D.LATE && g.time >= end - STALE && ms <= Date.now() + D.NEAR);
    }
    /** Whether that is as good as it gets, so that nothing is asked for. */
    const good = (g, ms) => fits(g, ms) && (g.source === "D-RAP" ? Date.now() - g.asked < 2 * MIN : Math.abs(ms - g.time) <= 5 * MIN + 1e3 || (ms > g.time && ms - g.time < STALE && ms > Date.now() - STALE));
    /** What would be asked for: GloTEC's five minutes; of D-RAP the map of now, or the past or the future, which have none. */
    const key = () => { const from = st.ms - Date.now(); return kind() === "radio" ? (Math.abs(from) <= D.LIVE ? "radio now" : from > 0 ? "radio future" : "radio past") : `glotec ${Math.floor(st.ms / (5 * MIN))}`; };
    function stop() { if (flight) { flight.ac.abort(); flight = null; } }
    function pump() {
      if (st.paused || !on() || root.document.hidden || !st.ms) return;
      if (!D) { if (Date.now() - st.lacks > 20e3) { st.lacks = 0; need().then(() => { st.lacks = 0; o.request(); }, () => { st.lacks = Date.now(); setTimeout(() => o.request(), 21e3); tell(); }); } return; }
      clearTimeout(st.timer); st.timer = setTimeout(() => { if (!st.paused && on()) o.request(); }, 60e3);
      const now = Date.now(), k = key(), S = H();
      if (Math.abs(st.ms - st.at) > 90e3 && st.at) st.moved = performance.now();
      st.at = st.ms;
      if (running()) { stop(); return; }
      if (flight && flight.key === k) return;
      stop();
      if (good(S.map, st.ms)) { S.bad = null; return; }
      if ([S.bad, S.done].some(x => x && x.of === k && now < x.until)) return;
      const rest = REST - (performance.now() - st.moved);      // (a time that is only passed asks for nothing)
      if (rest > 0) { clearTimeout(st.soon); st.soon = setTimeout(() => o.request(), rest + 20); return; }
      ask(k, S);
    }
    async function ask(k, S) {
      const ac = new AbortController(), mine = flight = { key: k, ac }, ms = st.ms, radio = S === has.radio;
      if (!data) data = D.create();
      try {
        let g;
        if (radio) { if (Math.abs(ms - Date.now()) > D.LIVE) throw D.miss(ms > Date.now() ? "future" : "past", "D-RAP is live only"); g = await data.radio(ac.signal); g.asked = Date.now(); if (!fits(g, ms)) throw D.miss("gap", "an old D-RAP map", { edge: g.time }); }
        else { if (ms > Date.now() + D.NEAR) throw D.miss("future", "no maps of the future"); g = await data.map(D.pick(await data.list(ms, ac.signal), ms, Date.now()), ac.signal); }
        if (flight !== mine) return;
        if (S.map !== g) { S.was = fits(S.map, st.ms) ? S.map : null; S.map = g; S.born = performance.now(); }
        S.bad = null; S.done = { of: k, until: Date.now() + (radio ? 2 : 10) * MIN };
      } catch (e) {
        if (flight !== mine || e.name === "AbortError") return;
        const why = e.why || "bad"; S.bad = { why, edge: e.edge, of: k, until: Math.max(Date.now() + (PAUSE[why] || MIN), e.until || 0) };
        if (why === "bad") console.warn("[iono]", e.message);
        if (PAUSE[why] <= MIN) setTimeout(() => o.request(), PAUSE[why] + 500);
      } finally { if (flight === mine) flight = null; if (!ac.signal.aborted) o.request(); }
    }

    // ── drawing ──
    let lit = 0, litAt = 0, late = 0;
    function begin(ms) {
      if (!on()) return;
      st.ms = ms; pump(); tell();
      if (tipAt && tip && !tip.hidden) { const s = words(tipAt.g.lat, tipAt.g.lon); if (s) tip.textContent = s; else tip.hidden = true; }
    }
    /** How strongly the map is drawn: full where it is of the moment, faint while a nearer one is on its way or the time is moved, not at all where NOAA has none. It goes there within a third of a second. */
    function strength(S) {
      const ok = fits(S.map, st.ms), wait = !ok && !(S.bad && S.bad.of === key()), now = performance.now(); late = wait ? late || now : 0;
      const to = ok ? 1 : wait && Math.abs(st.ms - (S.map ? S.map.time : 0)) < 3 * 60 * MIN ? (now - late > 260 || running() ? 0.4 : 1) : 0;
      if (!S.map) { lit = 0; litAt = now; return 0; }
      lit = calm() ? to : lit + (to - lit) * (1 - Math.exp(-Math.min(now - litAt, 100) / 110)); if (Math.abs(to - lit) < 0.015) lit = to; else o.request();
      if (wait && now - late <= 260) o.request();
      litAt = now; return lit;
    }
    function ground(ctx, V, dpr) {
      const S = H(); if (!on() || !D || !S.map) return;
      if (!G) { G = root.IonoGL && root.IonoGL.create(() => o.request()); if (!G) { noCard = true; return tell(); } }
      const s = strength(S); if (s <= 0) return;
      const [ex, ey] = V.e, x0 = Math.max(0, Math.floor(ex - V.r - 1)), y0 = Math.max(0, Math.floor(ey - V.r - 1)), w = Math.min(V.W, Math.ceil(ex + V.r + 1)) - x0, h = Math.min(V.H, Math.ceil(ey + V.r + 1)) - y0;
      if (w < 2 || h < 2) return;
      const res = Math.min(dpr, 2, Math.sqrt((V.moving ? 2.5e6 : 6e6) / (w * h))), t = calm() ? 1 : (performance.now() - S.born) / 340; if (t < 1) o.request();
      const cv = G.draw({ w: Math.ceil(w * res), h: Math.ceil(h * res), x: (ex - x0) * res, y: (ey - y0) * res, r: V.r * res, px: res, V, map: S.map, was: S.was, part: smooth(t), quantity: st.mode, scale: scale(st.mode), strength: s * (S.was ? 1 : smooth(t)),
        own: st.dim ? 0.4 : 1, dim: 0.7 * s, shore: coast() ? { data: shore, strength: clamp(V.r / 1500, 0.16, 0.31) * s } : null });
      if (!cv) { if (G.dead) { noCard = true; tell(); } return; }
      ctx.drawImage(cv, 0, 0, Math.ceil(w * res), Math.ceil(h * res), x0, y0, Math.ceil(w * res) / res, Math.ceil(h * res) / res);
    }

    // ── words ──
    /** Why there is no map for the moment, in a sentence. */
    function whyNot({ why, edge }) {
      const at = edge ? `${day(edge)}, ${hm(edge)} UTC` : "";
      return why === "future" ? "No maps of the future." : why === "past" ? "D-RAP is a live product. Its past maps are not kept." : why === "before" ? `NOAA keeps these maps for 31 days. The first is of ${at}.`
        : why === "gap" ? (edge < st.ms ? `NOAA has no newer map than that of ${at}.` : `NOAA has no map near this time. The nearest is of ${at}.`) : why === "none" ? "NOAA's file of this map is missing." : why === "refused" || why === "rest" ? "NOAA SWPC refused the request." : why === "bad" ? "What came from NOAA SWPC could not be read." : "NOAA SWPC does not answer.";
    }
    /** How many cells of a map have no number for what is drawn. */
    const missing = (map) => (!map ? 0 : st.mode === "radio" ? map.lacks : map.lacks[st.mode]);
    /** What the present state is, for the card and the key; null while the layer is off. */
    function info() {
      if (!on()) return null;
      const S = H(), radio = kind() === "radio", ok = fits(S.map, st.ms), bad = !ok && S.bad && S.bad.of === key() ? S.bad : null, run = !ok && !bad && running(), none = ok && radio && S.map.none, at = S.map ? when(S.map.time, st.ms) : "";
      // (D-RAP's map: most is above zero, zero, or NaN where no cell has a value. without: how many cells have none)
      const most = ok && radio ? S.map.most : NaN, without = missing(S.map), lacks = !ok || !without ? "" : without === S.map.nx * S.map.ny ? "all" : "some", PART = "values for part of the Earth.";
      return {
        mode: st.mode, radio, ok, none, lacks, zero: most === 0, what: lacks && radio ? Q.radio.partly : "", bad: bad ? bad.why : null, ms: st.ms, map: S.map && (ok || !bad) ? S.map.time : null, scale: ok || !bad ? scale(st.mode) : null, at,
        loading: !ok && !bad && !run && !st.lacks && !noCard,
        say: st.lacks ? "This part of the page did not load." : noCard ? "The ionosphere needs WebGL 2, which this browser does not give." : bad ? whyNot(bad) : run ? "The map comes when the time stands still." : none ? "No absorption now."
          : lacks === "all" ? `The map has no values${radio ? " now" : ""}.` : lacks ? (most > 0 || !radio ? `The map has no ${PART}` : `No absorption now where the map has values. It has no ${PART}`) : "",
        model: radio ? "NOAA's D-RAP, a model driven by X-rays and protons." : "NOAA's GloTEC, a model with GPS data taken in.",
        time: S.map && ok ? `Map of ${at} UTC${most > 0 ? `, ${format("radio", most)} at most${lacks ? " where it has values" : ""}` : ""}.` : "", flagged: !!(S.map && S.map.flag),
      };
    }
    function tell() { const i = info(), k = i ? JSON.stringify([i.mode, i.ok, i.none, i.lacks, i.bad, i.map, i.at, i.loading, i.say, i.time, rangeOf(i.mode)]) : ""; if (k !== st.told) { st.told = k; root.dispatchEvent(new CustomEvent("hso-iono")); } }

    // ── the pointer ──
    /** What the map has at a place, or null: { value: NaN where there is none, flag: how much data went in (0 to 5), or null }. */
    function point(lat, lon) { const S = H(); return on() && fits(S.map, st.ms) ? { value: !D.known(S.map, st.mode, lat, lon) ? NaN : D.at(S.map, st.mode, lat, lon), flag: D.flagAt(S.map, lat, lon) } : null; }
    function words(lat, lon) {
      const p = point(lat, lon); if (!p) return "";
      return Number.isNaN(p.value) ? "No value here" : st.mode === "radio" ? (p.value > 0.05 ? `Absorbs radio up to ${format("radio", p.value)}` : "No absorption") : `${{ tec: "TEC", anomaly: "TEC anomaly", height: "Peak at", density: "Peak density" }[st.mode]} ${format(st.mode, p.value)}${p.flag === 0 ? " · no GNSS data here" : ""}`;
    }
    /** The line at the pointer, at (x, y) of the figure; switched on with the weather's. stay: it goes away by itself (a finger leaves no pointer behind). */
    function show(g, x, y, stay) {
      if (!shared.tip || !on() || !D || st.paused || !g) return away();
      clearTimeout(tipTimer); tipAt = { g, x, y };
      if (!tip) { tip = document.createElement("p"); tip.className = "wx-tip io-tip"; tip.setAttribute("aria-hidden", "true"); o.stage.appendChild(tip); }
      const s = words(g.lat, g.lon); tip.hidden = !s; if (!s) return;
      if (tip.textContent !== s) tip.textContent = s;
      seat(tip, x, y, o);
      if (stay) tipTimer = setTimeout(away, 6000);
    }
    function away() { clearTimeout(tipTimer); tipAt = null; if (tip) tip.hidden = true; }

    const quiet = () => { stop(); clearTimeout(st.timer); clearTimeout(st.soon); away(); };
    /** What the layer has on the graphics card goes a while after it was left, on a phone and an iPad. */
    let leave = 0;
    const rest = () => { clearTimeout(leave); if (HAND && G) leave = setTimeout(() => { if (G && (!on() || st.paused)) { root.HsoDevice.letGo(G.canvas); G = null; } }, 20e3); };
    function set(p) {
      const before = st.mode;
      if (MODES.includes(p.mode)) st.mode = p.mode;
      if (p.dim !== undefined) st.dim = !!p.dim;
      if (p.own) setOwn(p.own);
      if (!on()) { quiet(); lit = 0; } else if (before !== st.mode && (before === "off" || (before === "radio") !== (st.mode === "radio"))) { lit = 0; for (const S of Object.values(has)) S.was = null; H().born = performance.now(); }
      if (!shared.tip) away();
      if (on() || before !== "off") o.request();
      rest(); tell();
    }
    /** Another view is on, or views are only being passed: nothing is asked for. */
    function pause(p) { if (st.paused === p) return; st.paused = p; rest(); if (p) quiet(); else if (on()) o.request(); }
    root.document.addEventListener("visibilitychange", () => { if (!root.document.hidden && on() && !st.paused) o.request(); });

    return {
      get on() { return on(); }, get state() { return st; },
      /** Whether the ground has colors now: the aurora over it then covers them (js/now-light.js). */
      get colored() { return on() && !st.paused && lit > 0 && !(H().map && (st.mode === "radio" ? !(H().map.most > 0) : missing(H().map) === H().map.nx * H().map.ny)); },
      set, pause, begin, ground, point, words, show, away, info,
      /** For the checks. */
      get inside() { return { data, has, G, flight }; },
    };
  }

  root.IonoLayer = { layer, Q, MODES, ELECTRONS, scale, own, setOwn, setRange, rangeOf, format, label, colorOf };
})(typeof window === "undefined" ? globalThis : window);

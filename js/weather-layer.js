/* Wind and clouds on the LEO view's globe (2026-12-30): what is asked for and when, what js/weather-gl.js draws of it, and what the card, the key and the pointer say.
 * The data are js/weather-data.js's, the card is js/weather-card.js. The idea of wind as moving trails on a globe is known from earth.nullschool.net; nothing here is taken from it.
 *
 *   WeatherLayer.layer({ request (draw again), stage (the figure's element), after (its canvas), moving: () => the time runs or is held }) → {
 *     on, set({ mode, level, color, pressure, clouds }), pause(on),
 *     begin(ms)                 once a redraw: the moment on screen; asks for what is missing
 *     ground(ctx, view, dpr)    over the map, under the aurora
 *     wind(view, dpr)           → the context for everything that comes after: a second canvas over the trails, or null while there are none
 *     point(lat, lon) / show(…) / away()   the line at the pointer
 *     info()                    what the card and the key say
 *   }
 *
 * While it is off nothing is made and nothing is asked for: js/weather-data.js and js/weather-gl.js too are loaded when it is first turned on (their addresses are in this script's tag).
 *
 * What is drawn
 *   - The moment on screen: between two of the model's hours, three apart, the straight line between them. A field that has not come yet for the moment is not drawn as if it were
 *     of it: the last one stays, fainter, and the key says that the new one is loading.
 *   - While the time runs fast (the strip plays three days in seven seconds) the model's hours are taken 6 or 12 apart, as far as three requests a second need it, and the nearest ones
 *     there stay on the globe meanwhile. Once the time stands, the three hours around it come.
 *   - The clouds are the model's cover of low, middle and high clouds, each less dense the higher it is: high ice clouds let light through. Or the satellites' infrared picture,
 *     with the places left out where the ground is as cold as it is bright there, by the model's temperature.
 *   - The colors of a quantity keep to one scale for a height. Of wind and clouds together the ground shows the clouds, and the trails have the color of their speed: two fields over
 *     each other on the same ground could not be told apart.
 */
(function (root) {
  "use strict";
  const HAND = !!(root.HsoDevice && root.HsoDevice.hand);   // (a phone or an iPad: js/device.js)
  const MIN = 60e3, HOUR = 3600e3, STEP = 3 * HOUR;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const hm = (ms) => new Date(ms).toISOString().slice(11, 16), day = (ms) => { const d = new Date(ms); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
  const when = (ms, of) => (Math.floor(ms / 864e5) === Math.floor(of / 864e5) ? hm(ms) : `${day(ms)}${new Date(ms).getUTCFullYear() === new Date(of).getUTCFullYear() ? "" : `, ${new Date(ms).getUTCFullYear()}`}, ${hm(ms)}`);

  const COAST = "assets/data/coastline.bin";
  let D = root.WeatherData || null, parts = null;
  const tag = root.document && root.document.currentScript, PARTS = tag && tag.dataset.with ? tag.dataset.with.split(" ") : [];
  /** The library of the data and the drawing, asked for once. */
  const scripts = new Map();
  /** A script of the page that is loaded only once it is needed, and only once (js/iono-layer.js loads its own this way). */
  const load = (src) => { if (!scripts.has(src)) scripts.set(src, new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); scripts.delete(src); no(new Error(src)); }; document.head.appendChild(s); })); return scripts.get(src); };
  const need = () => parts || (parts = Promise.all(PARTS.map(load)).then(() => { D = root.WeatherData; }, (e) => { parts = null; throw e; }));

  // ───────────────────────── the scales of color ─────────────────────────
  /** OKLab (Ottosson 2020, bottosson.github.io/posts/oklab): equal distances in it look about equally large. */
  const toRGB = ([L, a, b]) => {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]
      .map(v => 255 * clamp(v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055, 0, 1));
  };
  /** A path through colors [lightness, chroma, hue°], walked at one pace of OKLab: a step of the quantity looks the same size everywhere on the scale. alpha(x): how dense
   *  the color lies on the ground, x from 0 to 1. → 256 × RGBA. */
  function scaleOf(stops, alpha) {
    const at = (k) => { const i = Math.min(stops.length - 2, Math.floor(k)), f = k - i, p = stops.map(([L, C, h]) => [L, C * Math.cos(h * Math.PI / 180), C * Math.sin(h * Math.PI / 180)]), q = [p[Math.max(0, i - 1)], p[i], p[i + 1], p[Math.min(p.length - 1, i + 2)]];
      return [0, 1, 2].map(c => 0.5 * (2 * q[1][c] + (q[2][c] - q[0][c]) * f + (2 * q[0][c] - 5 * q[1][c] + 4 * q[2][c] - q[3][c]) * f * f + (3 * q[1][c] - q[0][c] - 3 * q[2][c] + q[3][c]) * f ** 3)); };
    const N = 1200, all = Array.from({ length: N + 1 }, (_, i) => at(i / N * (stops.length - 1))), way = [0];
    for (let i = 1; i <= N; i++) way.push(way[i - 1] + Math.hypot(...all[i].map((v, c) => v - all[i - 1][c])));
    const out = new Uint8Array(1024);
    for (let i = 0, k = 0; i < 256; i++) {
      while (k < N && way[k + 1] < i / 255 * way[N]) k++;
      const f = k < N ? (i / 255 * way[N] - way[k]) / (way[k + 1] - way[k]) : 0, c = toRGB(k < N ? all[k].map((v, j) => v + (all[k + 1][j] - v) * f) : all[N]);
      out[4 * i] = c[0]; out[4 * i + 1] = c[1]; out[4 * i + 2] = c[2]; out[4 * i + 3] = 255 * clamp(alpha(i / 255), 0, 1);
    }
    return out;
  }
  // (none of them passes through green: that is the aurora's. In light wind the ground keeps its own look, and the storms stand out)
  const WIND = scaleOf([[0.26, 0.09, 272], [0.40, 0.16, 285], [0.52, 0.19, 318], [0.65, 0.18, 4], [0.79, 0.12, 48], [0.94, 0.06, 88]], (x) => 0.06 + 0.86 * smooth(x / 0.62));
  const TEMP = scaleOf([[0.28, 0.11, 292], [0.40, 0.13, 264], [0.49, 0.09, 244], [0.52, 0.015, 40], [0.55, 0.10, 42], [0.65, 0.12, 60], [0.82, 0.10, 88]], () => 0.78);
  const RAIN = scaleOf([[0.38, 0.12, 262], [0.55, 0.14, 252], [0.74, 0.11, 236], [0.95, 0.03, 220]], (x) => 0.90 * smooth(x / 0.22));
  /** The trails' own colors, where the ground has none: the wind's scale with a brighter foot, so that light wind is seen on a dark ground. */
  const TRAIL = scaleOf([[0.62, 0.11, 278], [0.66, 0.16, 312], [0.72, 0.16, 2], [0.83, 0.11, 50], [0.96, 0.05, 90]], () => 1);

  // ───────────────────────── the heights, the quantities ─────────────────────────
  /** hPa heights as the model has them; km: about, in the middle latitudes. top: the wind scale's upper end [m/s]; temp: the temperature scale's ends [°C]. */
  const LEVELS = [
    { key: "surface", name: "Ground", at: "at the ground", say: "10 m above the ground.", temp: [-40, 40], top: 30, tempSay: "The temperature 2 m above the ground, the wind 10 m above it." },
    { key: "850", name: "1.5 km", at: "at 1.5 km", say: "About 1.5 km up, among the low clouds. The pressure there is 850 hPa.", temp: [-35, 35], top: 40 },
    { key: "500", name: "5.5 km", at: "at 5.5 km", say: "About 5.5 km up. Half of the air lies below it, at 500 hPa.", temp: [-50, 0], top: 60 },
    { key: "250", name: "10 km", at: "at 10 km", say: "About 10 km up, the height of the jet stream, at 250 hPa.", temp: [-70, -30], top: 100 },
  ];
  const levelOf = (k) => LEVELS.find(l => l.key === k) || LEVELS[0];
  const COLORS = ["wind", "temperature", "rain", "none"], MODES = ["off", "wind", "clouds", "both"];
  const RAIN_LO = 0.1, RAIN_HI = 30;                         // mm/h, on a logarithm's scale
  /** What the ground's color shows → { lo, hi, log, table, name, unit, ticks: [[place 0 to 1, words]] }; lo and hi are in the model's own units. */
  const scales = new Map();
  /** A visitor's own choices for the scales and the line at the pointer. deg: "C" or "F", at first by the reader's region, as on a place's card; tip: whether the line
   *  follows the pointer; ranges: { "wind surface": [m/s, m/s], "temperature surface": [°C, °C] }, only those that were changed. */
  const own = { deg: /-(US|PR|GU|VI|AS|MP|UM|BS|BZ|KY|PW|FM|MH|LR)\b/i.test(new Intl.NumberFormat().resolvedOptions().locale) ? "F" : "C", tip: false, ranges: {} };
  const LIMIT = { wind: [0, 150, 1], temperature: [-100, 60, 1] };   // the ends a range may have and the least width of one, in m/s and °C
  const toDeg = (c) => (own.deg === "F" ? c * 9 / 5 + 32 : c), fromDeg = (d) => (own.deg === "F" ? (d - 32) * 5 / 9 : d);
  const rangeKey = (color, level) => (color === "rain" ? null : `${color === "temperature" ? "temperature" : "wind"} ${levelOf(level).key}`);
  const usualRange = (color, level) => (color === "temperature" ? levelOf(level).temp : [0, levelOf(level).top]);
  /** The ends of a scale, in m/s or °C. */
  const rangeOf = (color, level) => own.ranges[rangeKey(color, level)] || usualRange(color, level);
  /** Sets the ends of a scale (m/s or °C), kept in what is possible; null: the usual ones again. false where they make no range. */
  function setRange(color, level, r) {
    const k = rangeKey(color, level); if (!k) return false;
    if (r) {
      const [a, b, least] = LIMIT[k.split(" ")[0]], lo = clamp(+r[0], a, b), hi = clamp(+r[1], a, b), u = usualRange(color, level);
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi - lo < least) return false;
      if (Math.abs(lo - u[0]) < 1e-6 && Math.abs(hi - u[1]) < 1e-6) delete own.ranges[k]; else own.ranges[k] = [lo, hi];
    } else delete own.ranges[k];
    scales.clear(); return true;
  }
  /** Takes choices as they were kept ({ deg, tip, ranges }); what is not one is left out. */
  function setOwn(p) {
    if (p.deg === "C" || p.deg === "F") own.deg = p.deg;
    if (typeof p.tip === "boolean") own.tip = p.tip;
    if (p.ranges && typeof p.ranges === "object") { own.ranges = {}; for (const [k, r] of Object.entries(p.ranges)) { const [c, l] = k.split(" "); if (LIMIT[c] && LEVELS.some(x => x.key === l) && Array.isArray(r)) setRange(c, l, r); } }
    scales.clear();
  }
  function scale(color, level) {
    const k = `${color} ${color === "rain" ? "" : level}`, L = levelOf(level);
    if (!scales.has(k)) {
      const [a, b] = color === "rain" ? [0, 1] : rangeOf(color, level), num = (v) => String(b - a < 6 ? Math.round(10 * v) / 10 : Math.round(v)).replace(/^-0$/, "0").replace("-", "−");
      const ends = (to = (v) => v) => [0, 0.5, 1].map(x => [x, num(to(a + (b - a) * x))]);
      scales.set(k, color === "temperature" ? { lo: a + 273.15, hi: b + 273.15, table: TEMP, name: `Temperature ${L.at}`, unit: `°${own.deg}`, ticks: ends(toDeg) }
        : color === "rain" ? { lo: RAIN_LO / 3600, hi: RAIN_HI / 3600, log: true, table: RAIN, name: "Rain and snow", unit: "mm/h", ticks: [[0, "0.1"], [Math.log(10) / Math.log(300), "1"], [Math.log(100) / Math.log(300), "10"]] }
        : { lo: a, hi: b, table: color === "none" ? TRAIL : WIND, name: `Wind ${L.at}`, unit: "m/s", ticks: ends() });
    }
    return scales.get(k);
  }

  /** The line at the pointer beside it: at its right, or at its left where the page ends there or a card stands. covers: the boxes [x0, y0, x1, y1] of the page over the figure. */
  function seat(tip, x, y, { stage, covers }) {
    const w = tip.offsetWidth, h = tip.offsetHeight, W = stage.clientWidth, top = Math.max(6, y - h - 8), held = (l) => clamp(l, 6, Math.max(6, W - w - 6)), over = covers ? covers() : [];
    const hides = (l) => over.reduce((n, b) => n + Math.max(0, Math.min(l + w, b[2]) - Math.max(l, b[0])) * Math.max(0, Math.min(top + h, b[3]) - Math.max(top, b[1])), 0);
    const [r, l] = [x + 16, x - 14 - w].map(held), left = r < x + 16 || (hides(r) > 0 && hides(l) < hides(r) && l === x - 14 - w);
    tip.style.transform = `translate(${Math.round(left ? l : r)}px, ${Math.round(top)}px)`;
  }

  // ───────────────────────── the layer ─────────────────────────
  /** How long a request that failed is left alone; longer where its server is asked again later than that (lostUntil). */
  const PAUSE = { offline: 20e3, slow: 40e3, rest: 40e3, refused: 5 * MIN, before: 30 * MIN, after: 10 * MIN, none: 10 * MIN, absent: 30 * MIN, bad: 10 * MIN };
  const lostUntil = (e, why) => Math.max(Date.now() + (PAUSE[why] || MIN), e.until || 0);
  const FRESH = 40 * MIN;                                    // fields of today's hours are asked for again after this time: a newer run may be there

  function layer(o) {
    const st = { mode: "off", level: "surface", color: "wind", pressure: false, clouds: "model", paused: false, ms: 0, asked: false, told: "", timer: 0, late: 0, lacks: 0, pace: 0, beat: 0, way: 0.4 };   // pace: hours of the model a second; way: how long one request takes [s]
    let data = null, G = null, W = null, noCard = false, windCv = null, topCv = null, tip = null;
    const held = new Map(), flying = new Map(), failed = new Map(), pics = [];   // want → its last brackets of hours; "want a" → { want, a, ac }; "want a" → { why, edge, until }
    let picture = { busy: null, why: null, hour: NaN, until: 0 };
    const calmQ = root.matchMedia ? root.matchMedia("(prefers-reduced-motion: reduce)") : null, calm = () => !!calmQ && calmQ.matches;
    const on = () => st.mode !== "off", hasWind = () => st.mode === "wind" || st.mode === "both", hasClouds = () => st.mode === "clouds" || st.mode === "both";
    /** Whether the trails have the color of the wind's speed, and the ground none. */
    const inked = () => st.color === "none" || (st.color === "wind" && hasClouds());
    const running = () => !!(o.moving && o.moving()), bracket = (ms) => Math.floor(ms / STEP) * STEP;
    const lib = () => data || (data = D.create());
    let shore = null, shoreAt = 0;
    /** The coastline, for the ground under the wind's colors: asked for once, and it can do without. */
    function coast() {
      if (!shore && Date.now() - shoreAt > 5 * MIN) { shoreAt = Date.now(); root.fetch(COAST).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status)))).then((b) => { shore = root.WeatherGL.coastOf(b); o.request(); }).catch((e) => console.warn("[weather] no coastline:", e.message)); }
      return shore;
    }

    // ── what is asked for ──
    const LAYERS = ["cloud-low", "cloud-middle", "cloud-high"];
    /** The satellites' picture is of the last hours and one an hour: while the time runs the model's clouds stand in, so that they do not change their looks from hour to hour. */
    const seenNow = () => (st.clouds === "satellite" && !running() ? pics.filter(p => p.valid <= st.ms && st.ms - p.valid <= 150 * MIN).sort((a, b) => b.valid - a.valid)[0] || null : null);
    const fromModel = () => hasClouds() && (st.clouds === "model" || running() || !!picture.why);
    /** The fields for the moment, the ones that matter most first. */
    function wants() {
      const w = [];
      if (hasWind()) w.push(`wind@${st.level}`);
      if (fromModel()) w.push(...LAYERS);
      if (hasWind() && st.color === "temperature") w.push(`temp@${st.level}`);
      if (hasWind() && st.color === "rain") w.push("rain");
      if (st.pressure) w.push("pressure");
      const drawn = w.length;
      if (st.asked && !running()) for (const x of [`wind@${st.level}`, `temp@${st.level}`, "cloud"]) if (!w.includes(x)) w.push(x);   // (for the line at the pointer)
      return { all: w, drawn: w.slice(0, drawn) };
    }
    /** The held hours of a field that a moment lies between, the closest two, or null. */
    const find = (want, ms) => (held.get(want) || []).filter(e => ms >= e.a && ms <= e.b).sort((x, y) => (x.b - x.a) - (y.b - y.a))[0] || null;
    /** Whether that is as good as it gets: the two hours next to the moment, or while the time runs any two around it. */
    const good = (e) => !!e && (e.b - e.a <= STEP || running());
    const off = (e) => Math.max(e.a - st.ms, st.ms - e.b, 0);
    /** For drawing: those of the moment, or else the ones drawn last; while the time runs, the nearest. */
    const take = (want) => { const e = find(want, st.ms) || (held.get(want) || []).slice().sort((a, b) => (running() ? off(a) - off(b) : b.used - a.used))[0] || null; if (e && find(want, st.ms) === e) e.used = performance.now(); return e; };
    const requests = (list) => 1 + list.filter(w => w !== LAYERS[1] && w !== LAYERS[2]).length;        // of one hour: its index, and one for each field
    /** While the time runs → [from which hour, how many hours on]: so many of them that the fields can keep up with its pace, and the first ones that come before the time has passed them. */
    function ahead(list) {
      const pace = Math.abs(st.pace), way = st.pace < 0 ? -1 : 1, n = requests(list), step = [STEP, 2 * STEP, 4 * STEP].find(s => s / HOUR >= pace * 0.42 * n) || 4 * STEP, a = Math.floor(st.ms / step) * step;
      const has = (w, at) => { const e = find(w, at + step / 2); return !!e && e.b - e.a <= step; };
      for (let k = 0; k < 5; k++) {
        const at = a + k * way * step, lacks = list.filter(w => !has(w, at)); if (!lacks.length) continue;
        const comes = st.ms + st.pace * HOUR * (0.2 + st.way * requests(lacks) * (has(lacks[0], at - way * step) ? 1 : 2)), late = way > 0 ? comes - at : at + step - comes;
        if (late < 0.75 * step || pace < 0.01) return [at, step];
      }
      return [a, step];
    }
    const partOf = (e) => clamp((st.ms - e.a) / (e.b - e.a), 0, 1);

    function pump() {
      if (st.paused || !on() || root.document.hidden || !st.ms) return;
      if (!D) { if (Date.now() - st.lacks > 20e3) { st.lacks = 0; need().then(() => { st.lacks = 0; o.request(); }, () => { st.lacks = Date.now(); setTimeout(() => o.request(), 21e3); tell(); }); } return; }
      const now = Date.now(), list = wants().all, moving = running(), [a, step] = moving ? ahead(list) : [bracket(st.ms), STEP];
      for (const [k, f] of flying) if (!list.includes(f.want) || (!moving && k !== `${f.want} ${a} ${STEP}`)) { f.ac.abort(); flying.delete(k); }
      if (!moving || !flying.size) for (const want of list) {                          // (while the time runs, the next hours are asked for when these are there)
        const had = find(want, a + 1), bad = failed.get(`${want} ${a}`);
        if (flying.has(`${want} ${a} ${step}`) || (bad && now < bad.until) || (had && had.b - had.a <= step && (now - had.at < FRESH || a + step < now - 12 * HOUR))) continue;
        fly(want === LAYERS[0] ? LAYERS : [want], a, step);
      }
      if (hasClouds() && st.clouds === "satellite" && !moving) askPicture();
      clearTimeout(st.timer);
      st.timer = setTimeout(() => { if (!st.paused && on()) o.request(); }, 60e3);     // (a page left alone looks for the next hour and the next run)
    }
    /** Asks for the fields `together` (the clouds of three heights are one request) between the hours a and a + step. */
    function fly(together, a, step) {
      const ac = new AbortController(), t0 = performance.now(), mine = together.map(want => [`${want} ${a} ${step}`, { want, a, ac }]);
      for (const [k, f] of mine) flying.set(k, f);
      const lost = (want, e) => {
        const why = e.why || "bad";
        failed.set(`${want} ${a}`, { why: e.refused ? "refused" : why, edge: e.edge, until: lostUntil(e, why) });
        if (failed.size > 60) failed.delete(failed.keys().next().value);
        if (PAUSE[why] < MIN) setTimeout(() => o.request(), PAUSE[why] + 500);
        if (why === "bad") console.warn("[weather]", want, e.message);
      };
      lib().load(a + step / 2, together, { signal: ac.signal, apart: step }).then((m) => {
        const [h0, h1] = m.hours;
        for (const want of together) {
          if (m.missing[want]) { lost(want, m.missing[want]); continue; }
          const b = h1 ? h1.valid : h0.valid + 1, list = (held.get(want) || []).filter(e => e.a !== h0.valid || e.b !== b);
          list.push({ a: h0.valid, b, pairs: D.WANTS[want].map(id => m.pair(id)), runs: [h0, h1 || h0], nx: m.nx, ny: m.ny, at: Date.now(), used: performance.now() });
          while (list.length > 16) { let k = 0; list.forEach((e, i) => { if (e.used < list[k].used) k = i; }); list.splice(k, 1); }
          held.set(want, list); failed.delete(`${want} ${a}`);
        }
      }).catch((e) => { if (e.name !== "AbortError") for (const want of together) lost(want, e); })
        .finally(() => { for (const [k, f] of mine) if (flying.get(k) === f) flying.delete(k); if (!flying.size) st.way = clamp(st.way + 0.3 * ((performance.now() - t0) / 1000 / (2 * requests(together)) - st.way), 0.35, 2); if (!ac.signal.aborted) o.request(); });
    }
    async function askPicture() {
      const now = Date.now(), hour = Math.floor(st.ms / HOUR);
      if (picture.busy || (picture.hour === hour && now < picture.until)) return;
      const ac = new AbortController(), mine = picture.busy = { ac };
      try {
        const p = await lib().picture(st.ms, { signal: ac.signal });
        if (!pics.some(x => x.valid === p.valid)) {
          const m = await lib().load(p.valid, ["temp@surface", "cloud"], { signal: ac.signal }), image = await root.createImageBitmap(p.blob), cv = document.createElement("canvas");
          cv.width = image.width; cv.height = image.height;
          const g = cv.getContext("2d", { willReadFrequently: true }); g.drawImage(image, 0, 0);
          const grid = (id) => ({ values: m.values(id), nx: m.nx, ny: m.ny });
          if (!m.has("temp@surface")) throw D.miss("absent", "no temperature to tell clouds from cold ground");
          pics.push({ valid: p.valid, data: D.cloudOf(g.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, grid("temp@surface"), m.has("cloud") ? grid("cloud") : null), width: cv.width, height: cv.height, north: p.north, south: p.south, born: performance.now() });
          if (pics.length > 5) pics.shift();
        }
        if (picture.busy === mine) picture = { busy: null, why: null, hour, until: now + 10 * MIN };
      } catch (e) {
        if (picture.busy !== mine) return;
        const why = e.why || "bad";
        picture = { busy: null, why: e.name === "AbortError" ? null : why, hour, until: e.name === "AbortError" ? now : lostUntil(e, why) };
        if (e.name === "AbortError") return;
        if (why === "bad") console.warn("[weather] picture:", e.message);
      }
      o.request();
    }
    const stopPicture = () => { if (picture.busy) picture.busy.ac.abort(); picture = { busy: null, why: null, hour: NaN, until: 0 }; };

    // ── drawing ──
    /** A field appears within a third of a second. */
    const rise = (born) => { if (calm()) return 1; const t = (performance.now() - born) / 340; if (t < 1) o.request(); return smooth(t); };
    const part = (list) => { const e = list.map(take); return e.every(Boolean) ? e : null; };
    function begin(ms) {
      if (!on()) return;
      const t = performance.now(), dt = t - st.beat;                                   // the time's pace, from what it did in the last half second or so
      if (!running() || dt > 600) st.pace = 0; else if (dt > 0) st.pace += ((ms - st.ms) / HOUR / dt * 1000 - st.pace) * (1 - Math.exp(-dt / 160));
      st.beat = t; st.ms = ms;
      pump();
      const w = wants().drawn, missing = w.some(x => !find(x, ms) && !(failed.get(`${x} ${bracket(ms)}`)));
      if (!missing) st.late = 0; else if (!st.late) st.late = performance.now();
      tell();
    }
    /** How strongly a field is drawn: full where it is of the moment, faint a while after the time has moved on without it, not at all where the model does not reach. It never jumps:
     *  it goes there within a third of a second. */
    const lit = new Map();
    function strength(want, e) {
      const to = find(want, st.ms) ? 1 : failed.has(`${want} ${bracket(st.ms)}`) ? 0 : running() && off(e) <= 6 * HOUR ? 0.85 : performance.now() - st.late > 260 ? 0.45 : 1;
      const now = performance.now(), l = lit.get(want) || { v: 0, t: now };
      l.v = calm() ? to : l.v + (to - l.v) * (1 - Math.exp(-Math.min(now - l.t, 100) / 110)); if (Math.abs(to - l.v) < 0.015) l.v = to; else o.request();
      l.t = now; lit.set(want, l);
      return l.v;
    }
    function ground(ctx, V, dpr) {
      if (!on() || !D) return;
      if (!G) { G = root.WeatherGL && root.WeatherGL.ground(() => o.request()); if (!G) { noCard = true; return tell(); } }
      const wind = hasWind() && part([`wind@${st.level}`]), color = wind && !inked() && (st.color === "wind" ? wind : part([st.color === "rain" ? "rain" : `temp@${st.level}`]));
      const seen = hasClouds() && seenNow(), clouds = !seen && fromModel() && part(LAYERS), lines = st.pressure && part(["pressure"]);
      const s = wind ? strength(`wind@${st.level}`, wind[0]) : 0, grid = (wind || clouds || lines || [null])[0], id = st.color === "rain" ? "rain" : `${st.color === "wind" ? "wind" : "temp"}@${st.level}`;
      if (!wind && !clouds && !seen && !lines) return;
      const [ex, ey] = V.e, x0 = Math.max(0, Math.floor(ex - V.r - 1)), y0 = Math.max(0, Math.floor(ey - V.r - 1)), w = Math.min(V.W, Math.ceil(ex + V.r + 1)) - x0, h = Math.min(V.H, Math.ceil(ey + V.r + 1)) - y0;
      if (w < 2 || h < 2) return;
      const res = Math.min(dpr, 2, Math.sqrt((V.moving ? 2.5e6 : 6e6) / (w * h))), c = clouds && Math.min(...clouds.map((e, i) => strength(LAYERS[i], e)));
      const cv = G.draw({
        w: Math.ceil(w * res), h: Math.ceil(h * res), x: (ex - x0) * res, y: (ey - y0) * res, r: V.r * res, px: res, V, nx: grid ? grid.nx : 360, ny: grid ? grid.ny : 181, dim: 0.52 * s,
        color: color ? { pairs: color[0].pairs, part: partOf(color[0]), scale: scale(st.color, st.level), strength: 0.88 * (color === wind ? s : strength(id, color[0])) } : null,
        clouds: seen ? { seen, strength: rise(seen.born) } : clouds ? { pairs: clouds.map(e => e.pairs[0]), part: partOf(clouds[0]), strength: c } : null,
        shore: wind && coast() ? { data: shore, strength: clamp(V.r / 1500, 0.16, 0.31) * s } : null,   // (fainter on a small globe, where its bays crowd together)
        lines: lines ? { pairs: [hecto(lines[0])], part: partOf(lines[0]), strength: 0.36 * strength("pressure", lines[0]) } : null,
      });
      if (!cv) { if (G.dead) { noCard = true; tell(); } return; }
      ctx.drawImage(cv, 0, 0, Math.ceil(w * res), Math.ceil(h * res), x0, y0, Math.ceil(w * res) / res, Math.ceil(h * res) / res);
    }
    /** The pressure in hPa above or below 1,013.25: small numbers keep their fractions on the card. (A line lies at every fourth hPa of the pressure itself: the shader adds nothing, so the
     *  shift is a multiple of 4.) */
    const hecto = (e) => e.hPa || (e.hPa = e.pairs[0].map(v => v && Float32Array.from(v, x => x / 100 - 1012)));

    let V = null, scaleNow = null, frame = 0, was = 0, drawn = 0, dprNow = 1, page = 0, pageGap = 1e9, nap = 0, looked = 0, under = false, leave = 0;
    const hide = () => { cancelAnimationFrame(frame); clearTimeout(nap); frame = nap = 0; under = false; V = null; if (windCv && windCv.style.display !== "none") { windCv.style.display = topCv.style.display = "none"; W.clear(); } };
    function windy(view, dpr) {
      const e = D && hasWind() && !st.paused && !view.passing && !noCard && take(`wind@${st.level}`), s = e ? strength(`wind@${st.level}`, e) : 0;
      if (!e || s <= 0) { hide(); return null; }
      if (!windCv) {
        const add = (z) => { const c = document.createElement("canvas"); c.setAttribute("aria-hidden", "true"); c.style.cssText = "position:absolute;inset:0;pointer-events:none;display:none"; z.after(c); return c; };
        windCv = add(o.after); topCv = add(windCv);
        W = root.WeatherGL.wind(windCv, () => o.request());
      }
      if (W.dead) { noCard = true; hide(); tell(); return null; }
      V = view; dprNow = dpr; V.wind = e; V.strength = s;
      if (windCv.style.display === "none") { windCv.style.display = topCv.style.display = "block"; was = performance.now(); }
      const now = performance.now(); pageGap = now - page; page = now;
      if (!root.document.hidden && !under) paint();
      if (!frame && !nap && !calm()) frame = requestAnimationFrame(tick);
      if (topCv.width !== o.after.width || topCv.height !== o.after.height) { topCv.width = o.after.width; topCv.height = o.after.height; }
      const g = topCv.getContext("2d");
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, topCv.width, topCv.height); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      return g;
    }
    function paint() {
      const t = performance.now(), e = V.wind, [u, v] = e.pairs, none = inked();
      scaleNow = none ? scale("none", st.level) : null;
      // (white trails are fainter where the ground below them is bright: over temperature)
      const p = { V, dpr: Math.min(dprNow, 2), dt: (t - was) / 1000, wind: { nx: e.nx, ny: e.ny, u, v, part: partOf(e) }, per: V.W < 700 ? (HAND ? 160 : 130) : HAND ? 110 : 88, late: HAND ? 0.045 : 0, ink: none ? [0.55 * V.strength, V.strength, 0.5 * levelOf(st.level).top] : [0.30 * V.strength, 0.64 * V.strength, 0.6 * levelOf(st.level).top], colored: none, scale: scaleNow, gap: V.W < 700 ? 13 : 15, turning: V.moving };
      if (calm()) W.still(p); else W.frame(p);
      was = drawn = t;
    }
    /** Every picture of the screen, at most about sixty a second, and none while the page is not seen. On a phone and an iPad thirty a second, and none while the globe is scrolled
     *  away or something lies over all of it. */
    function tick() {
      frame = nap = 0;
      if (!V || st.paused || !hasWind() || calm() || root.document.hidden) return;
      if (HAND) return tickHand();
      frame = requestAnimationFrame(tick);
      const now = performance.now();
      if (pageGap < 24 && now - page < 24) return;                                     // (while the globe turns or the time runs, its own drawing draws the wind too)
      if (now - drawn > 9) paint();
    }
    function tickHand() {
      const now = performance.now(), { e: [x, y], r } = V;
      if (now - looked > 400) { looked = now; under = root.HsoDevice.covered(o.after, [Math.max(0, x - r), Math.max(0, y - r), Math.min(V.W, x + r), Math.min(V.H, y + r)]); }
      if (!under && now - drawn < 29) { frame = requestAnimationFrame(tick); return; }   // (while the globe turns or the time runs, its own drawing draws the wind too)
      if (!under) paint();
      nap = setTimeout(() => { nap = 0; frame = requestAnimationFrame(tick); }, under ? 400 : 20);   // (the second picture of the screen from here)
    }
    /** What the layer has on the graphics card goes a while after it was left, on a phone and an iPad, and of each field all but the hours used last. */
    function rest() {
      clearTimeout(leave);
      if (HAND && (windCv || G)) leave = setTimeout(() => {
        const off = !on() || st.paused, D2 = root.HsoDevice;
        if (windCv && (off || !hasWind())) { hide(); D2.letGo(windCv); D2.letGo(topCv); windCv = topCv = W = null; }
        if (G && off) { D2.letGo(G.canvas); G = null; }
        if (off) for (const list of held.values()) list.sort((a, b) => b.used - a.used).splice(1);
      }, 20e3);
    }
    if (calmQ && calmQ.addEventListener) calmQ.addEventListener("change", () => { if (W) W.clear(); o.request(); });
    root.document.addEventListener("visibilitychange", () => { if (!root.document.hidden && on() && !st.paused) o.request(); });

    // ── words ──
    /** The model's starts that the moment is drawn from, the earlier first: a past time can lie between an hour of one start and the first hour of the next. */
    const startsOf = (e) => [...new Set((st.ms <= e.a ? e.runs.slice(0, 1) : st.ms >= e.b ? e.runs.slice(1) : e.runs).map(r => r.run))].sort((a, b) => a - b);
    const startWords = (l) => `${day(l[0])}, ${hm(l[0])}${l.length > 1 ? ` and ${when(l[1], l[0])}` : ""}`;
    /** What the present state is, for the card and the key; null while the weather is off. */
    function info() {
      if (!on()) return null;
      const { all, drawn: list } = wants(), at = bracket(st.ms), L = levelOf(st.level), bad = list.map(w => (find(w, st.ms) ? null : failed.get(`${w} ${at}`))).find(Boolean) || null, first = list.map(w => find(w, st.ms)).find(Boolean) || null;
      const seen = hasClouds() ? seenNow() : null, loading = !bad && (list.some(w => !good(find(w, st.ms))) || (hasClouds() && st.clouds === "satellite" && !running() && !seen && !picture.why));
      const from = first ? startsOf(first) : null, says = [];
      if (st.lacks) says.push("This part of the page did not load.");
      else if (noCard) says.push("The weather needs WebGL 2, which this browser does not give.");
      else if (bad) says.push(whyNot(bad));
      if (hasClouds() && st.clouds === "satellite" && !seen && !loading) says.push(running() ? "The model's clouds stand in while the time moves." : `${{ before: "The satellite picture is there for the last five hours only.", after: "The satellite picture shows no coming hour." }[picture.why] || "The satellite picture did not come."} The model's clouds stand in.`);
      return {
        mode: st.mode, level: L, color: st.color, pressure: st.pressure, clouds: st.clouds, seen: seen ? seen.valid : null, loading, say: says.join(" "), bad: bad ? bad.why : null,
        scale: hasWind() && !(bad && !first) ? scale(inked() ? "none" : st.color, st.level) : null, wind: hasWind(), cloudy: hasClouds(), still: calm(), ms: st.ms,
        run: from ? from[from.length - 1] : null, from: from ? startWords(from) : "", lines: st.pressure, all,
        model: from ? `NOAA's GFS model, started ${startWords(from)} UTC.` : "", time: from ? `For ${day(st.ms)}, ${hm(st.ms)} UTC.` : "",
        picture: seen ? `Clouds: satellite picture of ${when(seen.valid, st.ms)} UTC.` : "",
      };
    }
    /** Why the model has nothing for the moment, in a sentence. */
    const whyNot = ({ why, edge }) => (why === "before" ? `The model's ${edge === D.CLOUDS ? "clouds" : "hours"} begin on ${day(edge || D.FIRST)}, ${new Date(edge || D.FIRST).getUTCFullYear()}.` : why === "after" ? `The forecast ends on ${day(edge)}, ${hm(edge)} UTC.`
      : why === "none" || why === "absent" ? "The model's file for this hour is missing." : why === "refused" ? "NOAA's archive refused the request." : why === "bad" ? "What came from NOAA's archive could not be read." : "NOAA's archive does not answer.");
    /** Says so to the page where something of it changed. */
    function tell() {
      const i = info(), k = i ? JSON.stringify([i.mode, i.level.key, i.color, i.pressure, i.clouds, i.seen, i.loading, i.say, i.from, Math.floor(i.ms / MIN), i.still]) : "";
      if (k !== st.told) { st.told = k; root.dispatchEvent(new CustomEvent("hso-weather")); }
    }

    // ── the pointer ──
    const COMPASS = { N: "north", NNE: "north-northeast", NE: "northeast", ENE: "east-northeast", E: "east", ESE: "east-southeast", SE: "southeast", SSE: "south-southeast", S: "south", SSW: "south-southwest", SW: "southwest", WSW: "west-southwest", W: "west", WNW: "west-northwest", NW: "northwest", NNW: "north-northwest" };
    /** What the model has at a place at the moment, only what is there: { speed, from (°), temp (°C), cloud (%), and with the lines on pressure (hPa, at sea level) }. */
    function point(lat, lon) {
      const get = (want) => { const e = find(want, st.ms); return e && e.pairs.map(([a, b]) => { const p = D.at(a, e.nx, e.ny, lat, lon); return b ? p + (D.at(b, e.nx, e.ny, lat, lon) - p) * partOf(e) : p; }); };
      const w = get(`wind@${st.level}`), t = get(`temp@${st.level}`), c = get("cloud"), p = st.pressure && get("pressure"), out = {};
      if (w) Object.assign(out, { speed: Math.hypot(...w), from: D.windOf(...w).from });
      if (t) out.temp = t[0] - 273.15;
      if (c) out.cloud = clamp(c[0], 0, 100);
      if (p) out.pressure = p[0] / 100;
      return out;
    }
    function words(lat, lon) {
      const p = point(lat, lon), out = [];
      if (p.speed !== undefined) out.push(p.speed < 0.5 ? "Calm" : `${Math.round(p.speed)} m/s (${Math.round(3.6 * p.speed)} km/h) from the ${COMPASS[D.pointOf(p.from)]}`);
      if (p.temp !== undefined) out.push(`${String(Math.round(toDeg(p.temp))).replace(/^-0$/, "0").replace("-", "−")} °${own.deg}`);
      if (p.cloud !== undefined) out.push(`${Math.round(p.cloud)} % cloud`);
      if (p.pressure !== undefined) out.push(`${Math.round(p.pressure).toLocaleString("en-US")} hPa`);
      return out.join(" · ");
    }
    let tipAt = null, tipTimer = 0;
    /** The line at the pointer, at (x, y) of the figure. stay: it goes away by itself (a finger leaves no pointer behind). */
    function show(g, x, y, stay) {
      if (!own.tip || !on() || !D || st.paused || !g) return away();
      clearTimeout(tipTimer);
      if (!st.asked) { st.asked = true; pump(); }
      tipAt = { g, x, y };
      if (!tip) { tip = document.createElement("p"); tip.className = "wx-tip"; tip.setAttribute("aria-hidden", "true"); o.stage.appendChild(tip); }
      const s = words(g.lat, g.lon);
      tip.hidden = !s;
      if (!s) return;
      if (tip.textContent !== s) tip.textContent = s;
      seat(tip, x, y, o);
      if (stay) tipTimer = setTimeout(away, 6000);
    }
    function away() { clearTimeout(tipTimer); tipAt = null; if (tip) tip.hidden = true; }

    function set(p) {
      const before = st.mode;
      for (const [k, list] of [["mode", MODES], ["level", LEVELS.map(l => l.key)], ["color", COLORS], ["clouds", ["model", "satellite"]]]) if (list.includes(p[k])) st[k] = p[k];
      if (p.pressure !== undefined) st.pressure = !!p.pressure;
      if (p.own) setOwn(p.own);
      if (st.tipped && !own.tip) { away(); st.asked = false; }   // switched off: what only the line needed is not loaded any more
      st.tipped = own.tip;
      for (const w of lit.keys()) if (!on() || !wants().all.includes(w)) lit.delete(w);
      if (!on()) { for (const f of flying.values()) f.ac.abort(); flying.clear(); stopPicture(); clearTimeout(st.timer); hide(); away(); }
      if (before !== st.mode && W && !hasWind()) hide();
      if (on() || before !== "off") o.request();
      rest(); tell();
    }
    /** Another view is on, or views are only being passed: nothing is asked for and nothing moves. */
    function pause(p) { if (st.paused === p) return; st.paused = p; rest(); if (p) { for (const f of flying.values()) f.ac.abort(); flying.clear(); stopPicture(); clearTimeout(st.timer); hide(); away(); } else if (on()) o.request(); }

    return {
      get on() { return on(); }, get state() { return st; },
      /** Whether the ground has the colors of a quantity now: the aurora over it then covers them (js/now-light.js). */
      get colored() { return on() && !st.paused && hasWind() && !inked(); },
      set, pause, begin, ground, wind: (view, dpr) => { const g = on() ? windy(view, dpr) : (hide(), null); if (tipAt) { const { g: at, x, y } = tipAt; if (tip && !tip.hidden) { const s = words(at.lat, at.lon); if (s) tip.textContent = s; else tip.hidden = true; } } return g; },
      point, words, show, away, info,
      /** For the checks and the measurements. */
      get inside() { return { data, held, flying, failed, pics, G, W, windCv, topCv, view: V }; },
    };
  }

  root.WeatherLayer = { load, layer, seat, LIMIT, LEVELS, COLORS, MODES, scale, own, setOwn, setRange, rangeOf, usualRange, toDeg, fromDeg, scaleOf, toRGB, when, day, hm };
})(typeof window === "undefined" ? globalThis : window);

/* Natural events on the LEO view's globe (2026-12-31): earthquakes from USGS, and volcanoes, severe storms, wildfires and icebergs from NASA's EONET. What is asked for and when,
 * which of them stand at the time shown, their marks, and the small card at a mark. The card in the column and the View panel's rows are js/nature-card.js.
 * Under them lie the boundaries of the tectonic plates (js/plates.js), one more kind ("plates") with a switch of its own.
 *
 *   NatureLayer.layer({ request (draw again), stage (the figure's element), covers: () => the page's boxes over it [x0, y0, x1, y1], floor(width): the top of what lies along its lower edge,
 *                       look({ lat, lon }): the globe turns there }) → {
 *     on, set({ on, kinds }), pause(on),
 *     begin(ms)                once a redraw: the moment on screen; asks for what is missing
 *     ground(ctx, view)        the plates' boundaries, on the map and under everything else
 *     draw(ctx, view, taken)   the storms' tracks and the marks; their boxes join `taken`
 *     wants(view)              the names for js/globe-names.js (through js/now-light.js, over: later); names(ctx, view, taken) places them where the view has no such names
 *     hit(x, y, touch), over(id), open(id, turn), close(), seat(view)
 *     info()                   what the card, the key and the picture's words say
 *   }
 *
 * What is asked for, only while the layer is on, the globe is on the screen and the time shown is of the last day or later
 *   - earthquake.usgs.gov: one file, magnitude 4.5 and up of the past day, again after 15 minutes.
 *   - eonet.gsfc.nasa.gov: the open events of the kinds that are switched on, again after an hour. One request at a time.
 *   - After a failure: 1 minute, then twice as long each time, 30 minutes at most. A refusal: 30 minutes. What came before stays, with its time. Where the server names a
 *     later time (Retry-After, js/now-rules.js), nothing at all is asked of it before that.
 *
 * Which of them are drawn
 *   - They are events of now. At a time of the last day: only what had happened by then, each at its last position by then. Ahead of now: those known now, and the card says so.
 *     Earlier than a day ago nothing is drawn, and the card says why.
 *   - EONET keeps events open for a long time. So each kind has a limit for the age of its last position (days, below), and the date is said.
 *   - The plates are no events. They are of a model of 2003, kept on this site, and are drawn whatever the time is, as long as the layer is on.
 *   - Wildfires: the LARGEST by area. EONET gives hectares for some and acres for others, so they are compared in km². Prescribed fires are left out.
 *
 * The marks differ by shape: a diamond that grows with the magnitude, a mountain, the storm sign of weather maps (it turns the other way in the south, and is filled from 64 kt on),
 * a flame, a block of ice over a line of water. Every text from outside is cleaned here and goes into the page as text or onto the canvas, never as markup.
 */
(function (root) {
  "use strict";
  const MIN = 60e3, HOUR = 3600e3, DAY = 864e5, TAU = 2 * Math.PI;
  const USGS = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson", EONET = "https://eonet.gsfc.nasa.gov/api/v3/events";
  const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, sans-serif';
  const LARGEST = 10, SOON = 5 * MIN;                        // wildfires drawn; how far from now a time still is the present
  /** days: the greatest age of a last position. cat: EONET's name of the kind. */
  const KINDS = [
    { key: "quakes", name: "Earthquakes", one: "Earthquake", color: "#ffa07d", fresh: 15 * MIN },
    { key: "volcanoes", name: "Volcanoes", one: "Volcano", color: "#ff7f66", cat: "volcanoes", days: 60, fresh: HOUR },
    { key: "storms", name: "Severe storms", one: "Severe storm", color: "#f2f2fa", cat: "severeStorms", days: 5, fresh: HOUR },
    { key: "fires", name: "Wildfires", one: "Wildfire", color: "#ffbe5c", cat: "wildfires", days: 14, fresh: HOUR },
    { key: "ice", name: "Icebergs", one: "Iceberg", color: "#a9dcff", cat: "seaLakeIce", days: 30, fresh: HOUR },
  ];
  /** The plates: the color is js/plates.js's. */
  const PLATES = { key: "plates", name: "Tectonic plates", one: "Plate boundary", color: "#e9b9a6" }, PLATES_FILE = "assets/data/plates.json";
  const KIND = Object.fromEntries([...KINDS, PLATES].map(k => [k.key, k])), EVENTS = KINDS.map(k => k.key), ALL = [...EVENTS, PLATES.key];   // (EVENTS are asked for and have marks; ALL can be switched)
  const tag = root.document && root.document.currentScript, PARTS = tag && tag.dataset.with ? tag.dataset.with.split(" ") : [];
  /** Who EONET has an event from, by its short name there. */
  const SOURCES = { SIVolcano: "Smithsonian Global Volcanism Program", JTWC: "Joint Typhoon Warning Center", NOAA_NHC: "NOAA National Hurricane Center", NATICE: "U.S. National Ice Center", BYU_ICE: "BYU Antarctic Iceberg Tracking",
    GDACS: "GDACS", IRWIN: "IRWIN (U.S. wildland fires)", EO: "NASA Earth Observatory", AVO: "Alaska Volcano Observatory", InciWeb: "InciWeb", CALFIRE: "CAL FIRE", CEMS: "Copernicus EMS", AU_BOM: "Australian Bureau of Meteorology", ReliefWeb: "ReliefWeb" };
  const sourceName = (id) => (Object.hasOwn(SOURCES, id) ? SOURCES[id] : id);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // ───────────────────────── what came from outside ─────────────────────────
  /** A text as one line of plain characters. */
  const clean = (s, most = 120) => (typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, " ").replace(/\s+/g, " ").trim().slice(0, most) : "");
  /** An address that may stand in a link: http or https, and of `host` where one is named; else "". */
  function link(s, host) {
    try { const u = new URL(String(s)); return /^https?:$/.test(u.protocol) && !u.username && !u.password && (!host || u.hostname === host) ? u.href : ""; } catch (e) { return ""; }
  }
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  /** [longitude, latitude] → { lat, lon }, or null where that is no place. */
  function place(c) {
    if (!Array.isArray(c)) return null;
    const lon = num(c[0]), lat = num(c[1]);
    return lon === null || lat === null || Math.abs(lat) > 90 || Math.abs(lon) > 360 ? null : { lat, lon: Math.abs(lon) <= 180 ? lon : ((lon + 540) % 360 + 360) % 360 - 180 };
  }
  /** The middle of an area's outline. */
  function middle(ring) {
    const p = (Array.isArray(ring) ? ring : []).map(place).filter(Boolean); if (!p.length) return null;
    const s = p.reduce((a, q) => { const c = Math.cos(q.lat * TAU / 360); return [a[0] + c * Math.cos(q.lon * TAU / 360), a[1] + c * Math.sin(q.lon * TAU / 360), a[2] + Math.sin(q.lat * TAU / 360)]; }, [0, 0, 0]);
    return { lat: Math.atan2(s[2], Math.hypot(s[0], s[1])) * 360 / TAU, lon: Math.atan2(s[1], s[0]) * 360 / TAU };
  }
  const bad = (what) => Object.assign(new Error(what), { why: "bad" });
  /** USGS's GeoJSON → { quakes: [event] }. Explosions, quarry blasts and ice quakes are no earthquakes. */
  function parseQuakes(j) {
    if (!j || !Array.isArray(j.features)) throw bad("no list of earthquakes");
    const out = [];
    for (const f of j.features) {
      const q = f && f.properties, c = f && f.geometry && f.geometry.coordinates, at = place(c), mag = q ? num(q.mag) : null, t = q ? num(q.time) : null;
      if (!at || mag === null || t === null || q.type !== "earthquake" || mag < 4.45) continue;
      out.push({ id: `quakes ${clean(f.id, 40)}`, kind: "quakes", name: clean(q.place) || "Place not named", t, ...at, size: mag, depth: num(c[2]), reviewed: q.status !== "automatic", url: link(q.url, "earthquake.usgs.gov"), points: [{ t, ...at, size: mag }], from: [] });
    }
    if (j.features.length && !out.length) throw bad("no earthquake in it could be read");
    return { quakes: out };
  }
  /** Square kilometers, or null. */
  const AREA = { "NM^2": 3.429904, acres: 0.0040468564224, hectare: 0.01, hectares: 0.01, "km^2": 1 };
  /** A name without what every one of its kind has in it. */
  const SHORT = {
    volcanoes: (s) => s.replace(/,.*$/, "").replace(/\s+Volcano$/i, ""),
    storms: (s) => s.replace(/^.*\b(?:Storm|Cyclone|Typhoon|Hurricane|Depression|Low)\s+/i, ""),
    fires: (s) => s, ice: (s) => s.replace(/^Iceberg\s+/i, ""),
  };
  /** EONET's answer → { volcanoes: [event], … }, for the kinds asked for. */
  function parseEonet(j, kinds) {
    if (!j || !Array.isArray(j.events)) throw bad("no list of events");
    const out = Object.fromEntries(kinds.map(k => [k, []])); let read = 0;
    for (const e of j.events) {
      const cats = (e && Array.isArray(e.categories) ? e.categories : []).map(c => c && c.id), K = KINDS.find(k => k.cat && kinds.includes(k.key) && cats.includes(k.cat)), title = clean(e && e.title);
      if (!K || !title) continue;
      const points = (Array.isArray(e.geometry) ? e.geometry : []).map((g) => {
        const at = g && (g.type === "Point" ? place(g.coordinates) : g.type === "Polygon" ? middle(g.coordinates && g.coordinates[0]) : null), t = g ? Date.parse(g.date) : NaN, v = g ? num(g.magnitudeValue) : null, unit = g ? clean(g.magnitudeUnit, 12) : "";
        return at && Number.isFinite(t) ? { t, ...at, value: v, unit, size: v === null ? null : K.key === "storms" ? (unit === "kts" ? v : null) : Object.hasOwn(AREA, unit) ? v * AREA[unit] : null } : null;
      }).filter(Boolean).sort((a, b) => a.t - b.t);
      if (!points.length) continue;
      read++;
      if (K.key === "fires" && /^prescribed\b/i.test(title)) continue;
      const name = K.key === "fires" ? title.replace(/^Wildfire\s+(?:in\s+)?/i, "").replace(/\s+\d{5,}$/, "") : title, closed = Date.parse(e.closed);
      out[K.key].push({ id: `${K.key} ${clean(e.id, 40)}`, kind: K.key, name, short: SHORT[K.key](name), points, closed: Number.isFinite(closed) ? closed : null,
        from: (Array.isArray(e.sources) ? e.sources : []).map(s => ({ id: clean(s && s.id, 30), url: link(s && s.url) })).filter(s => s.id).slice(0, 4) });
    }
    if (j.events.length && !read) throw bad("no event in it could be read");
    return out;
  }

  // ───────────────────────── which of them stand at a time ─────────────────────────
  /** What the time shown is to events of now: { T: the time they are taken for, or null where none are, ahead, then }. */
  function standsFor(ms, now) {
    if (!ms || ms < now - DAY - SOON) return { T: null, ahead: false, then: false };
    return ms > now + SOON ? { T: now, ahead: true, then: false } : { T: Math.max(ms, now - DAY), ahead: false, then: now - ms > SOON };
  }
  /** Those of a kind at the time T: { list: [{ e: the event, p: its last position by then, track: the positions up to it }], left: how many wildfires are not among the largest }. */
  function at(kind, events, T) {
    const K = KIND[kind], out = [];
    if (T === null) return { list: out, left: 0 };
    for (const e of events) {
      const track = e.points.filter(p => p.t <= T), p = track[track.length - 1];
      if (!p || (e.closed && e.closed <= T) || T - p.t > (K.days || 1) * DAY) continue;
      out.push({ e, p, track });
    }
    if (kind === "storms") out.sort((a, b) => b.p.t - a.p.t); else if (kind !== "volcanoes") out.sort((a, b) => (b.p.size ?? -1) - (a.p.size ?? -1) || b.p.t - a.p.t); else out.sort((a, b) => b.p.t - a.p.t);
    return kind === "fires" ? { list: out.slice(0, LARGEST), left: Math.max(0, out.length - LARGEST) } : { list: out, left: 0 };
  }
  /** An open storm without a new position for a day and a half: its mark is fainter, and its name has the date. */
  const stale = (x, T) => x.e.kind === "storms" && T - x.p.t > 36 * HOUR;

  // ───────────────────────── words ─────────────────────────
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = (ms, year) => { const d = new Date(ms); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}${year ? `, ${d.getUTCFullYear()}` : ""}`; }, hm = (ms) => new Date(ms).toISOString().slice(11, 16), stamp = (ms) => `${day(ms)}, ${hm(ms)} UTC`;
  const count = (n) => n.toLocaleString("en-US"), area = (v) => (v >= 10 ? count(Math.round(v)) : v.toFixed(1));
  const ago = (ms) => { const m = Math.max(0, Math.round(ms / MIN)); return m < 90 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const UNIT = { "NM^2": "square nautical miles", acres: "acres", hectare: "ha", hectares: "ha" };
  /** The name beside a mark. */
  const label = ({ e, p }, old) => (e.kind === "quakes" ? `M ${e.size.toFixed(1)}` : e.kind === "fires" ? (p.size === null ? "" : `${area(p.size)} km²`) : `${e.short}${old ? `, ${day(p.t)}` : ""}`);
  /** What the small card says: { kind, title, sub, lines, links: [{ text, url }], by }. live: the time shown is now. */
  function about({ e, p, track }, T, live) {
    const K = KIND[e.kind], lines = [], since = live ? `, ${ago(T - p.t)}` : "";
    if (e.kind === "quakes") {
      if (e.depth !== null) lines.push(`Depth ${Math.round(e.depth)} km.`);
      lines.push(`${stamp(e.t)}${since}.`);
      if (!e.reviewed) lines.push("Found by computer. Not reviewed yet.");
      return { kind: K.key, title: `Magnitude ${e.size.toFixed(1)}`, sub: e.name, lines, links: e.url ? [{ text: "This earthquake at USGS", url: e.url }] : [], by: "Data: USGS." };
    }
    if (e.kind === "storms") {
      if (p.size !== null) lines.push(`Sustained wind ${Math.round(p.size)} kt (${Math.round(p.size * 1.852)} km/h).`);
      lines.push(`Last position: ${stamp(p.t)}${since}.`);
      const top = Math.max(...track.map(q => q.size ?? 0));
      if (track.length > 1) lines.push(`Track since ${day(track[0].t)}.${p.size !== null && top > p.size ? ` Highest wind so far ${Math.round(top)} kt.` : ""}`);
    } else {
      if (p.size !== null) lines.push(`Area ${area(p.size)} km²${UNIT[p.unit] ? ` (${count(Math.round(p.value))} ${UNIT[p.unit]})` : ""}.`);
      lines.push(e.kind === "ice" ? `Position of ${day(p.t, true)}.` : e.kind === "volcanoes" ? `Activity reported on ${day(p.t, true)}.` : `Reported on ${day(p.t, true)}.`);
      if (e.kind === "volcanoes") lines.push("EONET lists it as open. It may be quiet now.");
    }
    return { kind: K.key, title: e.name, sub: e.kind === "volcanoes" && /volcano/i.test(e.name) || e.kind === "ice" && /iceberg/i.test(e.name) ? "" : K.one, lines,
      links: e.from.filter(s => s.url).map(s => ({ text: sourceName(s.id), url: s.url })), by: `${e.from.some(s => !s.url) || !e.from.length ? `Source: ${e.from.map(s => sourceName(s.id)).join(", ") || "not named"}. ` : ""}Through NASA's EONET.` };
  }
  /** km: to the nearest boundary of the model, over the ground. Said to ten kilometers, for the lines are no better than that. */
  const nearWords = ({ km, plates: p }) => (km > 300 || !p ? "" : `${km < 10 ? "Less than 10 km" : `About ${Math.round(km / 10) * 10} km`} from the boundary of the ${p[0]} and ${p[1]} plates on this map.`);
  const WHY = { none: "does not answer", slow: "does not answer", busy: "has an error of its own", refused: "refused the request", bad: "sent something that could not be read" };

  // ───────────────────────── the marks ─────────────────────────
  // in a box from −10 to 10; [path, how it is painted: "fill", "line", "soft" (a line with a faint ground) or "hole"]
  const SHAPES = {
    quakes: [["M0-9.2 9.2 0 0 9.2-9.2 0Z", "soft"]],
    volcanoes: [["M-9.4 7.4-3.4-6.2-1.3-3.4H1.3L3.4-6.2 9.4 7.4Z", "fill"]],
    storms: [["M-4.7.6C-5.2-5.6.4-9.6 8-9 4.6-7.6 2.8-5.9 2.4-3.6L0 0ZM4.7-.6C5.2 5.6-.4 9.6-8 9-4.6 7.6-2.8 5.9-2.4 3.6L0 0Z", "fill"], ["M-4.8 0a4.8 4.8 0 1 0 9.6 0a4.8 4.8 0 1 0-9.6 0Z", "fill"]],
    fires: [["M.6-9.6C1.6-5.4 6.8-3 6.8 2.4 6.8 6.4 3.8 9 0 9-3.8 9-6.8 6.4-6.8 2.6-6.8.2-5.6-1.7-4.3-3.3-3.9-1.6-3.1-.6-2-.3-2.9-3.8-1.6-7.3.6-9.6Z", "fill"]],
    ice: [["M-7.6 2.6-6.2-4.4-.6-7.2 6-5.4 8 2.6Z", "fill"], ["M-9.2 6.4H9.2", "line"]],
    plates: [["M-10 4H10", "line"], ["M-7.6 4-3.9-4.2-.2 4ZM1.2 4 4.9-4.2 8.6 4Z", "fill"]], edge: [["M-10 4-3.6-2.6 2.8 2.6 10-4", "line"]],   // (the two lines of the plates: where one goes under, and elsewhere)
  };
  const HOLE = ["M-2.3 0a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0Z", "hole"], DARK = "rgba(5,5,8,0.82)";
  const parts = (kind, open) => (kind === "storms" && open ? [...SHAPES.storms, HOLE] : SHAPES[kind]);
  /** The sign of a kind as markup, for the cards and the key: nothing in it is from outside. */
  const svg = (kind, color = (KIND[kind] || PLATES).color) => `<svg class="nat-sg" viewBox="-11 -11 22 22" aria-hidden="true">${parts(kind).map(([d, how]) => `<path d="${d}" ${how === "fill" ? `fill="${color}"` : `fill="${how === "soft" ? `${color}40` : "none"}" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"`}/>`).join("")}</svg>`;
  /** Half the size of a mark [px]: an earthquake's grows by 1.55 for each magnitude. */
  const sizeOf = (kind, size, big) => big * (kind === "quakes" ? clamp(4.4 * 1.55 ** (size - 4.5), 4, 24) : kind === "storms" ? 9 : 6.2);
  const paths = new Map(), pathOf = (d) => { let p = paths.get(d); if (!p) paths.set(d, p = new Path2D(d)); return p; };
  function mark(ctx, m) {
    const k = m.r / 10, color = KIND[m.x.e.kind].color;
    ctx.save(); ctx.translate(m.q[0], m.q[1]); ctx.scale(m.x.e.kind === "storms" && m.x.p.lat < 0 ? -k : k, k); ctx.lineJoin = ctx.lineCap = "round"; ctx.globalAlpha *= m.old ? 0.6 : 1;
    const list = parts(m.x.e.kind, m.open);
    for (const [d, how] of list) if (how !== "hole") { ctx.strokeStyle = DARK; ctx.lineWidth = (how === "fill" ? 2.6 : 4) / k; ctx.stroke(pathOf(d)); }
    for (const [d, how] of list) {
      if (how === "fill" || how === "hole") { ctx.fillStyle = how === "hole" ? "#0b0b10" : color; ctx.fill(pathOf(d)); continue; }
      if (how === "soft") { ctx.fillStyle = "rgba(5,5,8,0.5)"; ctx.fill(pathOf(d)); ctx.fillStyle = `${color}${m.lit ? "a0" : "40"}`; ctx.fill(pathOf(d)); }   // (dark under it: it is seen over the weather's colors too)
      ctx.strokeStyle = color; ctx.lineWidth = 1.7 / k; ctx.stroke(pathOf(d));
    }
    if (m.lit && list[0][1] !== "soft") { ctx.strokeStyle = "#fff"; ctx.lineWidth = 1 / k; ctx.stroke(pathOf(list[0][0])); }
    ctx.restore();
  }

  // ───────────────────────── the layer ─────────────────────────
  function layer(o) {
    const st = { on: false, kinds: new Set(ALL), paused: false, ms: 0, told: "", timer: 0, version: 0, picked: null, over: null, back: null, focus: false, box: null }, S = {}, flying = new Set();
    const { retryAfter, restLeft } = root.NowRules || require("./now-rules.js"), rests = new Map(), hostOf = (k) => (k === "quakes" ? USGS : EONET);   // rests: a server → { until: the time that it named, why }
    for (const k of EVENTS) S[k] = { events: null, at: 0, why: null, fails: 0, until: 0 };
    let marks = [], card = null, side = 0, shown = { key: "" };
    const doc = root.document, chosen = () => ALL.filter(k => st.kinds.has(k)), events = () => EVENTS.filter(k => st.kinds.has(k));

    // ── what is asked for ──
    const old = (k, now) => !S[k].events || now - S[k].at >= KIND[k].fresh, held = (k, now) => { const r = rests.get(hostOf(k)); return r && restLeft(r.until, now) ? r : null; };
    const due = (k, now) => st.kinds.has(k) && now >= S[k].until && !held(k, now) && old(k, now);
    function pump() {
      const now = Date.now();
      if (!st.on || st.paused || doc.hidden || standsFor(st.ms, now).T === null) return;
      if (!flying.has(USGS) && due("quakes", now)) ask(["quakes"], USGS, USGS, parseQuakes);
      // (the fires by themselves: in summer there are hundreds, and they need fewer days)
      const rest = ["volcanoes", "storms", "ice"].filter(k => due(k, now)), kinds = rest.length ? rest : due("fires", now) ? ["fires"] : [];
      if (kinds.length && !flying.has(EONET)) ask(kinds, EONET, `${EONET}?status=open&category=${kinds.map(k => KIND[k].cat).join(",")}&days=${Math.max(...kinds.map(k => KIND[k].days))}`, (j) => parseEonet(j, kinds));
      clearTimeout(st.timer);
      const next = Math.min(...events().map(k => Math.max(S[k].until, (held(k, now) || S[k]).until, S[k].events ? S[k].at + KIND[k].fresh : 0)).filter(t => t > now));
      if (Number.isFinite(next)) st.timer = setTimeout(() => o.request(), Math.min(next - now + 200, 2 ** 31 - 1));
    }
    async function ask(kinds, host, url, parse) {
      flying.add(host); tell();
      let why = null;
      try {
        const r = await root.fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(25e3) });
        if (!r.ok) throw Object.assign(new Error(`status ${r.status}`), { why: [401, 403, 429].includes(r.status) ? "refused" : "busy", named: retryAfter(r.headers, Date.now()) });
        let j; try { j = await r.json(); } catch (e) { throw e.name === "TimeoutError" || e.name === "AbortError" ? e : bad(e.message); }
        const got = parse(j);
        for (const k of kinds) S[k] = { events: got[k], at: Date.now(), why: null, fails: 0, until: 0 };
        st.version++;
      } catch (e) {
        why = e.why || (e.name === "TimeoutError" || e.name === "AbortError" ? "slow" : "none");
        if (why === "bad") console.warn("[nature]", e.message);
        if (e.named) { const t = Date.now(), r = rests.get(host); rests.set(host, { until: t + Math.max(r ? restLeft(r.until, t) : 0, e.named), why }); }
        for (const k of kinds) { const s = S[k]; s.why = why; s.fails++; s.until = Date.now() + (why === "refused" ? 30 * MIN : Math.min(30 * MIN, MIN * 2 ** (s.fails - 1))); }
      }
      flying.delete(host);
      tell(); o.request();
    }

    // ── which stand now ──
    /** { is: standsFor(), quakes: at(), … }, worked out again when the time or an answer changes. */
    function now() {
      const n = Date.now(), is = standsFor(st.ms, n), key = [st.version, events(), is.T === null ? "" : Math.floor(is.T / 1e4)].join("|");
      if (shown.key !== key) { shown = { key }; for (const k of EVENTS) shown[k] = st.kinds.has(k) && S[k].events ? at(k, S[k].events, is.T) : { list: [], left: 0 }; }
      shown.is = is;
      return shown;
    }
    const find = (id) => { const n = now(); for (const k of EVENTS) { const x = n[k].list.find(x => x.e.id === id); if (x) return x; } return null; };

    // ── the tectonic plates ──
    /** model: js/plates.js's, once it and its file are here. They are this site's own: a failure is tried again after a minute, at the next redraw. */
    const plates = { model: null, coming: false, bad: false, until: 0 };
    const script = (src) => new Promise((ok, no) => { const s = doc.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error(src)); }; doc.head.appendChild(s); });
    async function needPlates() {
      if (plates.model || plates.coming || Date.now() < plates.until) return;
      plates.coming = true; tell();
      try {
        if (!root.Plates) await Promise.all(PARTS.map(script));
        const r = await root.fetch(PLATES_FILE, { signal: AbortSignal.timeout(25e3) }); if (!r.ok) throw new Error(`status ${r.status}`);
        plates.model = root.Plates.of(await r.json()); plates.bad = false;
      } catch (e) { console.warn("[nature] no tectonic plates:", e.message); plates.bad = true; plates.until = Date.now() + MIN; setTimeout(() => o.request(), MIN + 200); }
      plates.coming = false; tell(); o.request();
    }
    const plated = () => st.on && st.kinds.has("plates");
    function ground(ctx, V) { if (!plated()) return; needPlates(); if (plates.model) plates.model.paint(ctx, V); }
    /** For an earthquake's card: how far it is from the nearest boundary, where that is near. */
    function beside(x) {
      if (!plated() || !plates.model || x.e.kind !== "quakes") return "";
      return nearWords(plates.model.near(x.p.lat, x.p.lon));
    }

    // ── drawing ──
    function begin(ms) { st.ms = ms; if (st.on) pump(); }
    function draw(ctx, V, taken) {
      marks = [];
      if (!st.on) return;
      const n = now(), T = n.is.T, big = V.W > 1650 ? 1.25 : 1;
      if (T === null) return;
      for (const k of ["ice", "fires", "volcanoes", "storms", "quakes"]) for (const x of n[k].list) {   // (the greatest earthquake first, the smaller ones over it)
        const q = V.at(x.p.lat, x.p.lon);
        if (k === "storms") track(ctx, V, x, stale(x, T), big);
        if (q[2] <= 0.02 || q[0] < -30 || q[0] > V.W + 30 || q[1] < -30 || q[1] > V.H + 30) continue;   // behind the globe, or off the figure
        marks.push({ id: x.e.id, x, q, r: sizeOf(k, x.p.size, big), old: stale(x, T), open: k === "storms" && !(x.p.size >= 64), lit: x.e.id === st.over || x.e.id === st.picked });
      }
      for (const m of marks) { mark(ctx, m); taken.push([m.q[0] - m.r - 1, m.q[1] - m.r - 1, 2 * m.r + 2, 2 * m.r + 2]); }
      if (st.picked && !find(st.picked)) close();
      if (st.picked && st.box && !card.hidden) taken.push(st.box);   // (no name goes under the card)
    }
    /** The way a storm has come: a line over the ground, with a dot at each day's first position. */
    function track(ctx, V, { track: l }, old, big) {
      if (l.length < 2) return;
      ctx.save(); ctx.beginPath(); ctx.lineJoin = ctx.lineCap = "round"; ctx.globalAlpha *= old ? 0.5 : 0.85;
      const dots = new Path2D(); let pen = false, was = null;
      for (const p of l) {
        const q = V.at(p.lat, p.lon), d = Math.floor(p.t / DAY);
        if (q[2] <= 0.02) { pen = false; continue; }
        if (pen) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]);
        pen = true;
        if (was !== null && d !== was) { dots.moveTo(q[0] + 1.9 * big, q[1]); dots.arc(q[0], q[1], 1.9 * big, 0, TAU); }
        was = d;
      }
      ctx.strokeStyle = "rgba(5,5,8,0.6)"; ctx.lineWidth = 3.4 * big; ctx.stroke();
      ctx.strokeStyle = "rgba(242,242,250,0.85)"; ctx.lineWidth = 1.2 * big; ctx.stroke();
      ctx.fillStyle = "#f2f2fa"; ctx.fill(dots); ctx.restore();
    }
    /** The names, the most important first: the one pointed at, storms, earthquakes from magnitude 5.5 on, volcanoes, fires, icebergs; small earthquakes once the globe is drawn larger. */
    function wants(V) { return [...eventNames(V), ...plateNames(V)]; }
    /** The plates' names, after all others: each at one of its places inside the plate that is free. In italics and without a ground of their own, like the names of seas on a map. */
    function plateNames(V) {
      if (!plated() || !plates.model) return [];
      const cap = { left: V.W < 700 ? 6 : 18 };
      return plates.model.names(V).map(p => ({ key: `plate ${p.code}`, text: p.text, size: p.size, font: p.font, color: "rgba(246,232,226,0.82)", bare: true, places: p.places, wide: p.width, cap }));
    }
    function eventNames(V) {
      if (!marks.length) return [];
      const boxes = o.covers(), under = (m) => boxes.some(b => m.q[0] > b[0] && m.q[0] < b[2] && m.q[1] > b[1] && m.q[1] < b[3]);   // (no name for a mark that lies under a button or a card)
      const rank = (m) => (m.lit ? 0 : { storms: 1, quakes: m.x.p.size >= 5.5 ? 2 : 6, volcanoes: 3, fires: 4, ice: 5 }[m.x.e.kind]), size = V.W > 1650 ? 12.5 : 10.5;
      return marks.filter(m => (m.lit || rank(m) < 6 || V.zoom > 2) && m.id !== st.picked && !under(m)).map(m => ({ m, rank: rank(m), text: label(m.x, m.old) })).filter(w => w.text).sort((a, b) => a.rank - b.rank || (b.m.x.p.size ?? 0) - (a.m.x.p.size ?? 0)).slice(0, V.W < 700 ? 8 : 20)
        .map(({ m, text }) => ({ key: `nature ${m.id}`, code: m.id, text, lat: m.x.p.lat, lon: m.x.p.lon, lift: 1, off: m.r + 4, font: `600 ${size}px ${FONT}`, size, bright: true, color: m.old ? "rgba(242,242,250,0.6)" : "rgba(242,242,250,0.94)", soon: m.lit }));
    }
    /** The same where the view has no names of its own that ride on the globe: beside the mark where there is room, else not at all. */
    function names(ctx, V, taken) {
      for (const w of wants(V)) {
        if (w.bare && w.cap.left <= 0) continue;
        const p = w.bare ? null : V.at(w.lat, w.lon); ctx.font = w.font;
        const wide = ctx.measureText(w.text).width, h = w.size + 1;
        const s = (w.bare ? w.places.slice().sort((a, b) => a.cost - b.cost).map(s => { const q = V.at(s.lat, s.lon); return [q[0] + s.dx - wide / 2, q[1] + s.dy - h / 2]; }) : [[p[0] + w.off, p[1] - h / 2], [p[0] - w.off - wide, p[1] - h / 2], [p[0] - wide / 2, p[1] - w.off - h], [p[0] - wide / 2, p[1] + w.off]])
          .find(([x, y]) => x > 4 && y > 4 && x + wide < V.W - 4 && y + h < V.H - 4 && !taken.some(t => x < t[0] + t[2] && x + wide > t[0] && y < t[1] + t[3] && y + h > t[1]));
        if (!s) continue;
        if (w.bare) w.cap.left--;
        ctx.save(); ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.lineJoin = "round"; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(5,5,8,0.75)"; ctx.strokeText(w.text, s[0], s[1] + h / 2); ctx.fillStyle = w.color; ctx.fillText(w.text, s[0], s[1] + h / 2); ctx.restore();
        taken.push([s[0] - 2, s[1] - 1, wide + 4, h + 2]);
      }
    }
    /** The mark at (x, y), the nearest: { id, name, d } or null. A finger may be 22 px away. */
    function hit(x, y, touch) {
      let best = null;
      if (st.on) for (const m of marks) { const d = Math.hypot(m.q[0] - x, m.q[1] - y); if (d < Math.max(m.r + 3, touch ? 22 : 9) && (!best || d <= best.d)) best = { id: m.id, name: m.x.e.kind === "quakes" ? `Magnitude ${m.x.e.size.toFixed(1)}, ${m.x.e.name}` : m.x.e.name, d }; }
      return best;
    }
    function over(id) { if (st.over === (id || null)) return; st.over = id || null; if (st.on) o.request(); }

    // ── the small card at a mark ──
    const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
    function build() {
      card = el("section", "nat-card"); card.hidden = true; card.setAttribute("aria-label", "A natural event"); card.tabIndex = -1;
      for (const e of ["pointerdown", "wheel", "click"]) card.addEventListener(e, (ev) => ev.stopPropagation(), { passive: true });   // not the globe's
      o.stage.appendChild(card);
    }
    /** Its words, set as text. */
    function fill(x) {
      const n = now(), a = about(x, n.is.T, !n.is.then && !n.is.ahead), fault = beside(x); if (fault) a.lines.push(fault);
      const key = JSON.stringify(a);
      if (card.dataset.key === key) return;
      const had = card.contains(doc.activeElement);
      card.dataset.key = key;
      const head = el("p", "nat-h"), sign = el("i"), off = el("button", "nat-x"); sign.innerHTML = svg(a.kind);
      off.type = "button"; off.setAttribute("aria-label", "Close"); off.title = "Close (Esc)"; off.innerHTML = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg>'; off.addEventListener("click", close);
      head.append(sign, el("b", "", a.title), off);
      const by = el("p", "nat-by");
      a.links.forEach((l, i) => { const s = el("a", "", l.text); s.href = l.url; s.target = "_blank"; s.rel = "noopener noreferrer"; if (i) by.append(" · "); by.append(s); });
      card.replaceChildren(head, ...(a.sub ? [el("p", "nat-s", a.sub)] : []), ...a.lines.map(t => el("p", "", t.replace(/(\d) (?=(?:h|min|days|km|kt|acres|ha)\b)/g, "$1\u00a0"))),   // (a number keeps its unit)
         ...(a.links.length ? [by] : []), el("p", "nat-c", a.by));
      if (had) card.querySelector(".nat-x").focus({ preventScroll: true });
    }
    /** Opens an event's card. turn: the globe turns to it where it is not in front (from the list of the events). */
    function open(id, turn) {
      const x = find(id); if (!x) return false;
      if (!card) build();
      if (o.opened) o.opened();                             // (one card is open at a time)
      st.back = doc.activeElement && doc.activeElement.closest && doc.activeElement.closest("[data-natgo]") ? doc.activeElement.dataset.natgo : null;
      st.picked = id; st.focus = !!st.back; side = 0; card.dataset.key = ""; fill(x);
      if (turn) { const m = marks.find(m => m.id === id), hid = m && o.covers().some(b => m.q[0] > b[0] && m.q[0] < b[2] && m.q[1] > b[1] && m.q[1] < b[3]); if (!m || hid || m.q[2] < 0.3) o.look({ lat: x.p.lat, lon: x.p.lon }); }
      o.request(); tell();
      return true;
    }
    function close() {
      if (!st.picked) return;
      const had = card && card.contains(doc.activeElement), to = had && st.back && [...doc.querySelectorAll("[data-natgo]")].find(b => b.dataset.natgo === st.back && b.offsetParent);
      st.picked = null; if (card) card.hidden = true;
      if (to) to.focus({ preventScroll: true });
      o.request(); tell();
    }
    /** Beside its mark, once a frame: at the side where nothing of the page is under it, and there as long as that is so. With the mark behind the globe it waits. */
    function seat(V) {
      if (!card || !st.picked) return;
      const m = marks.find(m => m.id === st.picked);
      if (!m || V.passing || !st.on) { card.hidden = true; return; }
      fill(m.x);
      const came = card.hidden; card.hidden = false;
      const w = card.offsetWidth, h = card.offsetHeight, [x, y] = m.q, gap = m.r + 9, boxes = o.covers(), W = V.W, H = Math.max(120, Math.min(V.H, o.floor(V.W)));
      const spots = [[x + gap, y - 26], [x - gap - w, y - 26], [x - w / 2, y + gap], [x - w / 2, y - gap - h]].map(([a, b], i) => (i < 2 ? [a, clamp(b, 8, Math.max(8, H - h - 8))] : [clamp(a, 8, Math.max(8, W - w - 8)), b]));
      const cost = ([a, b]) => Math.max(0, 8 - a) + Math.max(0, a + w - W + 8) + Math.max(0, 8 - b) + Math.max(0, b + h - H + 8) + boxes.reduce((s, q) => s + Math.sqrt(Math.max(0, Math.min(a + w, q[2]) - Math.max(a, q[0])) * Math.max(0, Math.min(b + h, q[3]) - Math.max(b, q[1]))), 0);
      if (cost(spots[side]) > 0) { const c = spots.map(cost); side = c.indexOf(Math.min(...c)); }
      const a = Math.round(clamp(spots[side][0], 8, Math.max(8, W - w - 8))), b = Math.round(clamp(spots[side][1], 8, Math.max(8, H - h - 8)));
      card.style.transform = `translate(${a}px, ${b}px)`;
      if (came || !st.box || Math.abs(st.box[0] - a) + Math.abs(st.box[1] - b) > 1) { st.box = [a, b, w, h]; if (!V.moving) o.request(); }
      if (came && st.focus) { st.focus = false; card.querySelector(".nat-x").focus({ preventScroll: true }); }   // (opened from the list, which can be done with the keyboard)
    }
    if (doc) {
      doc.addEventListener("keydown", (e) => { if (e.key === "Escape" && st.picked && card && !card.hidden && !doc.querySelector("dialog[open]")) { e.stopPropagation(); close(); } }, true);   // (before the page's own Esc: one key closes one thing)
      doc.addEventListener("visibilitychange", () => { if (!doc.hidden && st.on && !st.paused) o.request(); });
    }

    // ── words for the card in the column ──
    const plural = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
    function says(k, n) {
      if (k === "plates") return { say: !st.kinds.has(k) ? "" : plates.model ? "A model published in 2003, not measured today." : plates.bad ? "The file of the plates did not load." : "Loading.", bad: plates.bad && !plates.model };
      const s = S[k], who = k === "quakes" ? "USGS" : "EONET", T = n.is.T, { list, left } = n[k], t = Date.now(), why = s.why || (old(k, t) && held(k, t) || s).why;   // (held back with the kind that was refused)
      if (!st.kinds.has(k)) return { say: "", bad: false };
      if (T === null) return { say: "", bad: false };
      if (!s.events) return { say: why ? `${who} ${WHY[why]}.` : "Loading.", bad: !!why };
      const late = why ? ` ${who} ${WHY[why]} now. This is as of ${stamp(s.at)}.` : "", first = list.length && Math.min(...list.map(x => x.p.t)), last = list.length && Math.max(...list.map(x => x.p.t)), days = list.length ? (day(first) === day(last) ? day(last) : `${day(first)} to ${day(last)}`) : "";
      const text = {
        quakes: () => (list.length ? `${count(list.length)} of magnitude 4.5 and up since ${stamp(Math.max(s.at - DAY, T - DAY))}.` : `None of magnitude 4.5 and up since ${stamp(Math.max(s.at - DAY, T - DAY))}.`),
        volcanoes: () => (list.length ? `${count(list.length)} with activity reported, ${days}.` : `EONET lists none of the last ${KIND.volcanoes.days} days.`),
        storms: () => (list.length ? `${count(list.length)}. Last ${list.length === 1 ? "position" : "positions"}: ${days}.` : "EONET lists none now."),
        fires: () => (list.length ? `${left ? `The ${LARGEST} largest. ${plural(left, "smaller one")} left out.` : `${count(list.length)}.`} Reported ${days}.` : `EONET lists none of the last ${KIND.fires.days} days.`),
        ice: () => (list.length ? `${count(list.length)}. Last ${list.length === 1 ? "position" : "positions"}: ${days}.` : `EONET lists none with a position of the last ${KIND.ice.days} days.`),
      }[k]();
      return { say: text + late, bad: !!why };
    }
    /** What the present state is, for the card, the key and the picture's words; null while the layer is off. */
    function info() {
      if (!st.on) return null;
      const n = now(), { T, ahead, then } = n.is, kinds = Object.fromEntries(ALL.map(k => [k, { on: st.kinds.has(k), n: n[k] ? n[k].list.length : 0, left: n[k] ? n[k].left : 0, ...says(k, n) }]));
      const from = new Set(), none = !events().length; for (const k of EVENTS) for (const x of n[k].list) for (const s of x.e.from) from.add(s.id);
      return {
        kinds, picked: st.picked, loading: flying.size > 0,
        say: none ? (st.kinds.size ? "" : "No kind is switched on.") : T === null ? `These are events of now. None are drawn for ${day(st.ms, true)}, ${hm(st.ms)} UTC.` : ahead ? `The time shown lies ahead. These are the events known now, ${stamp(T)}.` : then ? `Only what had happened by ${stamp(T)}.` : "",
        seen: [...new Set(marks.map(m => m.x.e.kind)), ...(plated() && plates.model ? ["plates"] : [])], sources: [...from].map(sourceName).sort(),
        list: EVENTS.flatMap(k => n[k].list.map(x => ({ id: x.e.id, kind: k, text: k === "quakes" ? `M ${x.e.size.toFixed(1)}  ${x.e.name}` : k === "fires" && x.p.size !== null ? `${x.e.name}, ${area(x.p.size)} km²` : x.e.name }))),
      };
    }
    /** Where the camera sees most of them from, between 40° south and 40° north ({ lat, lon }); null where there is none. A mark near the edge of the globe counts
     *  little, and one further down than `foot` (in radii of the globe, from its middle), where something lies over the globe, not at all. */
    function middle(foot = 1) {
      const n = now(), v = (la, lo) => { la *= Math.PI / 180; lo *= Math.PI / 180; return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]; };
      const all = EVENTS.flatMap(k => n[k].list.map(x => v(x.p.lat, x.p.lon)));
      let best = null;
      if (all.length) for (let lat = -40; lat <= 40; lat += 10) for (let lon = -180; lon < 180; lon += 10) {
        const c = v(lat, lon), up = v(lat + 90, lon), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        const sum = all.reduce((s, m) => s + (-dot(up, m) > foot ? 0 : Math.max(0, dot(c, m) - 0.25)), 0);
        if (!best || sum > best.sum + 1e-9) best = { lat, lon, sum };
      }
      return best && { lat: best.lat, lon: best.lon };
    }
    /** Says so to the page where something of it changed. */
    let tellSoon = 0;
    function tell() {
      const i = info(), k = i ? JSON.stringify([i.kinds, i.say, i.seen, i.picked, i.loading, i.list.map(x => x.id)]) : "";
      if (k !== st.told) { st.told = k; root.dispatchEvent(new CustomEvent("hso-nature")); }
    }
    /** After the marks of a frame: which kinds are on the globe may have changed. */
    function after() { if (st.on && !tellSoon) tellSoon = setTimeout(() => { tellSoon = 0; tell(); }, 200); }

    function set(p) {
      const was = [st.on, chosen()].join();
      if (Array.isArray(p.kinds)) st.kinds = new Set(p.kinds.filter(k => ALL.includes(k)));
      if (p.on !== undefined) st.on = !!p.on;
      if (was === [st.on, chosen()].join()) return;
      if (!st.on) { clearTimeout(st.timer); marks = []; st.over = null; st.picked = null; if (card) card.hidden = true; }
      if (st.picked && !find(st.picked)) close();
      o.request(); tell();
    }
    /** Another view is on, or views are only being passed: nothing is asked for, and the card waits. */
    function pause(p) { if (st.paused === p) return; st.paused = p; if (p) { clearTimeout(st.timer); if (card) card.hidden = true; st.over = null; } else if (st.on) o.request(); }

    return {
      get on() { return st.on; }, set, pause, begin, ground, draw: (ctx, V, taken) => { draw(ctx, V, taken); after(); }, wants, names, hit, over, open, close, seat, info, middle,
      get picked() { return st.picked; },
      /** For the checks: what is drawn, and where. */
      get marks() { return marks.map(m => ({ id: m.id, kind: m.x.e.kind, x: m.q[0], y: m.q[1], depth: m.q[2], r: m.r, lat: m.x.p.lat, lon: m.x.p.lon, name: m.x.e.name, old: m.old, open: m.open })); },
      get inside() { return { S, st, flying, card, plates }; },
    };
  }

  root.NatureLayer = { layer, KINDS, EVENTS, ALL, PLATES, nearWords, USGS, EONET, LARGEST, parseQuakes, parseEonet, standsFor, at, about, label, svg, sizeOf, sourceName, link, clean, place };
  if (typeof module !== "undefined" && module.exports) module.exports = root.NatureLayer;
})(typeof window !== "undefined" ? window : globalThis);

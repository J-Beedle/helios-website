/* A magnetometer's window over the LEO view, and the strip under a camera's keogram (2026-12-22). The record is drawn as Helios draws its figures: a white
 * ground, a black frame round each subplot, ticks inside the frames, numbers at 8 and names at 9 points. The values are js/ground.js's.
 *
 *   Components: the change of the field along geographic north, east and down (X, Y, Z, in Helios's colors for them), one scale for the three; in
 *               gray the quiet day itself at the same hours.
 *   Meridian:   the change along north at the stations near this magnetic longitude, from north to south, as chains of magnetometers are
 *               commonly shown.
 *   The strip:  the change along north at the magnetometer within 100 km of the camera, on the hours of the keogram above it.
 *
 * Whose data they are is said here, where they are shown, and what each provider asks for (read 2026-12-22): INTERMAGNET's conditions,
 * CC BY-NC 4.0 unless noted, with thanks to INTERMAGNET and to the institute that runs the station (intermagnet.org/data_conditions.html); THEMIS's data
 * policy; CARISMA's data use requirements; GIMA's note with its data.
 */
(function (root) {
  "use strict";
  const D0 = root.GroundData || (typeof require !== "undefined" ? require("./ground-data.js") : null);
  const { BY_CODE, GRADE_SAYS, gradesSay, zerosSay, listed, azimuth, dipole, lineOf, dayStart, isoDay, dayText, signed } = D0;
  const MIN = 60e3, HOUR = 3600e3, DAY = 864e5;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const setText = (e, t) => { if (e.textContent !== t) e.textContent = t; };

  // ───────────────────────── credit ─────────────────────────
  const TERMS = "https://intermagnet.org/data_conditions.html", USGS_HOME = "https://www.usgs.gov/programs/geomagnetism", GMAG_RULES = "https://themis.epss.ucla.edu/roadrules.shtml";
  /** INTERMAGNET institutes with conditions of their own, by its page of 2026-12-22: the French bureau (BCMT) and Geoscience Australia. */
  const OWN_TERMS = [["CLF CZT DMC DRV PAF", "under the terms of the Bureau Central de Magnétisme Terrestre", "http://www.bcmt.fr/termsofuse.html", "BCMT's terms"],
                     ["CSY MAW MCQ", "CC BY 4.0, Commonwealth of Australia (Geoscience Australia)", "https://dx.doi.org/10.26186/144644", "Geoscience Australia's terms"]];
  const termsOf = (code) => { const t = OWN_TERMS.find(r => r[0].split(" ").includes(code)); return t ? { says: t[1], url: t[2], name: t[3] } : { says: "CC BY-NC 4.0", url: TERMS, name: "INTERMAGNET's terms" }; };
  /** The sentences the networks of CDAWeb's magnetometers ask for. */
  const THANKS = {
    CARISMA: "Thanks to I.R. Mann, D.K. Milling and the rest of the CARISMA team for use of GMAG data. CARISMA is operated by the University of Alberta, funded by the Canadian Space Agency.",
    THEMIS: "Thanks to S. Mende and C. T. Russell for use of the GMAG data and NSF for support through grant AGS-1004814.",
    GIMA: "Data provided by the Geophysical Institute Magnetometer Array operated by the Geophysical Institute, University of Alaska. More information about this dataset is available at https://www.gi.alaska.edu/monitors/magnetometer.",
  };
  const netOf = (s) => (s.cda ? s.by.split(",")[0] : "");
  /** Whose the data on show are. list: [{ s, src }] of the stations, `by`: the institute as the data name it. */
  function creditSays(list, by) {
    const ours = list.filter(r => r.src === "bgs").map(r => r.s), odd = ours.filter(s => termsOf(s.code).url !== TERMS), nets = [...new Set(list.map(r => netOf(r.s)).filter(Boolean))];
    if (list.length === 1) {
      const { s, src } = list[0];
      return s.cda ? `Data: ${netOf(s)}, through NASA CDAWeb. ${THANKS[netOf(s)]}` : src === "usgs" ? "Data: U.S. Geological Survey, public domain."
        : `Data: INTERMAGNET (${termsOf(s.code).says}), from the British Geological Survey's server.${by ? ` Thanks to the institute that runs the station, ${by.replace(/\.$/, "")}, and to INTERMAGNET.` : ""}`;
    }
    const who = [...new Set(list.map(r => r.s.by).filter(Boolean))].map(s => s.replace(/\.$/, "")).join("; ");
    return `Data: ${[ours.length ? `INTERMAGNET (CC BY-NC 4.0${odd.map(s => `; ${s.code}: ${termsOf(s.code).says}`).join("")}), from the British Geological Survey's server` : "",
      list.some(r => r.src === "usgs") ? "the USGS service (public domain)" : "", nets.length ? `${listed(nets)}, through NASA CDAWeb` : ""].filter(Boolean).join("; ")}. Thanks to the institutes that run the stations: ${who}.${nets.map(n => ` ${THANKS[n]}`).join("")}`;
  }

  // ───────────────────────── the captions ─────────────────────────
  /** How the data of CDAWeb's magnetometers were turned. list: [{ code, axes }] of the stations drawn, `alone`: just one is. */
  function turnedSays(list, alone) {
    const a = list.filter(r => r.axes), good = a.filter(r => r.axes.ok), bad = a.filter(r => !r.axes.ok);
    if (alone && bad.length) return "The axes of its data do not fit magnetic north, so the record is shown as it came. ";
    if (!good.length) return "";
    const most = Math.max(...good.map(r => r.axes.about)), to = most <= 5 ? "a few degrees" : `about ${most}°`;
    return `${alone ? "The data have" : `At ${listed(good.map(r => r.code))} the data have`} axes of their own, called magnetic north and east. They are turned so that the quiet day's field points to the magnetic north of IGRF-14. Directions are good to ${to}. `;
  }
  /** The minutes left out because their samples jump (GroundData.SPREAD). list: [{ code, n }]. */
  function cutSays(list, alone) {
    const a = list.filter(r => r.n), min = (n) => `${n} minute${n === 1 ? " is" : "s are"}`;
    return !a.length ? "" : alone ? ` ${min(a[0].n)} left out: the samples in ${a[0].n === 1 ? "it" : "them"} jump by thousands of nT.` : ` Left out because the samples jump by thousands of nT: ${listed(a.map(r => `${r.n} min at ${r.code}`))}.`;
  }

  // ───────────────────────── the figure ─────────────────────────
  const FONT = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif', PART = [["North", "ΔX", "#001af2"], ["East", "ΔY", "#008000"], ["Down", "ΔZ", "#d90d0d"]], GRAY = "#8a8a8a";
  const num = (v) => (Math.abs(v) < 0.5 ? "0" : `${v < 0 ? "−" : ""}${Math.abs(Math.round(v)).toLocaleString("en-US")}`);
  /** Round ticks: about n on a 1-2-5 step, two at least. */
  function ticksOf(lo, hi, n) {
    const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
    for (let step = [1, 2, 5, 10].find(k => k * mag >= raw * 0.999) * mag; ; step /= 2) { const out = []; for (let k = Math.ceil(lo / step); k * step <= hi; k++) out.push(k * step); if (out.length >= 2) return out; }
  }
  /** Hour ticks: the smallest step whose HH:MM labels keep apart at this width, and the minor ticks between. */
  function hoursOf(a, b, w) {
    const [step, parts] = [[0.25, 3], [0.5, 6], [1, 6], [2, 4], [3, 3], [4, 4], [6, 6]].find(([s]) => w / ((b - a) / HOUR / s) >= 42) || [12, 6], major = [], minor = [];
    for (let k = Math.ceil(a / (step * HOUR / parts) - 1e-9); k * step * HOUR / parts <= b + 1; k++) (k % parts ? minor : major).push(k * step * HOUR / parts);
    return { major, minor };
  }
  /** Three subplots of one scale: each one's middle and the nT they all span, from the record's own range. Never under 40 nT. */
  function panelScale(rec) {
    const r = [0, 1, 2].map(c => { let lo = 0, hi = 0; for (let i = 0; i < rec.n; i++) for (const a of [rec.v, rec.w]) { const x = a[3 * i + c]; if (x < lo) lo = x; if (x > hi) hi = x; } return [lo, hi]; });
    return { span: Math.max(40, ...r.map(([lo, hi]) => (hi - lo) * 1.12)), mid: r.map(([lo, hi]) => (lo + hi) / 2) };
  }
  function sized(cv, W, H) {
    const dpr = Math.min(root.devicePixelRatio || 1, 2), w = Math.round(W * dpr), h = Math.round(H * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.setLineDash([]);
    return g;
  }
  function text(g, str, x, y, size, color = "#000", align = "left", weight = 400) { g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = "middle"; g.fillText(str, x, y); }
  function rule(g, x0, y0, x1, y1, w, color, dash = []) { g.setLineDash(dash); g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]); }
  /** One line through part `c` of `a` (three values a minute from rec.t0 on), broken at every gap; X: ms → px, Y: nT → px. */
  function trace(g, rec, a, c, X, Y, color, width) {
    g.beginPath();
    for (let i = 0, pen = false; i < rec.n; i++) {
      const v = a[3 * i + c]; if (!Number.isFinite(v)) { pen = false; continue; }
      const x = X(rec.t0 + i * MIN), y = Y(v);
      if (pen) g.lineTo(x, y); else { g.moveTo(x, y); if (!Number.isFinite(a[3 * i + 3 + c])) g.lineTo(x + 0.6, y); }   // (a value alone between gaps is a dot)
      pen = true;
    }
    g.strokeStyle = color; g.lineWidth = width; g.lineJoin = "round"; g.stroke(); g.lineJoin = "miter";
  }
  /** The frame of a subplot, with its hour ticks inside the lower edge. */
  function framed(g, x, y, w, h, T, X) {
    for (const [list, len, lw] of [[T.major, 5, 0.7], [T.minor, 3, 0.5]]) for (const t of list) rule(g, X(t), y + h, X(t), y + h - len, lw, "#000");
    g.strokeStyle = "#000"; g.lineWidth = 1; g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w) - 1, Math.round(h) - 1);
  }
  /** What both views of the window share: the hours outside the time bar in gray, the hour labels, the day, and the moment on screen. P: the plot
   *  { x, y, w, h } over all subplots; o: { bar: the time bar's [first, last], ms, canJump }. */
  function timed(g, P, h, T, X, o) {
    for (const t of T.major) text(g, t === h[1] && dayStart(t) === t ? "24:00" : hhmm(t), X(t), P.y + P.h + 9, 9, "#000", "center");
    text(g, `Time: ${isoDay((h[0] + h[1]) / 2)} (UT)`, P.x + P.w / 2, P.y + P.h + 24, 11, "#000", "center");
    if (o.ms < h[0] || o.ms > h[1]) return;
    const x = X(o.ms);
    rule(g, x, P.y, x, P.y + P.h, 1, "rgba(0,0,0,0.7)");
    text(g, hhmm(o.ms), clamp(x, P.x + 14, P.x + P.w - 14), P.y - 7, 9, "#000", "center", 600);
  }
  function outside(g, P, h, X, o) {
    for (const [a, b] of [[h[0], Math.min(o.bar[0], h[1])], [Math.max(o.bar[1], h[0]), h[1]]]) if (b > a) { g.fillStyle = "rgba(0,0,0,0.06)"; g.fillRect(X(a), P.y, X(b) - X(a), P.h); }
  }
  /** The three parts of a record. o: as timed(). Returns the plot's { x, w }. */
  function drawParts(cv, W, H, rec, h, o) {
    const g = sized(cv, W, H), left = W < 420 ? 62 : 74, P = { x: left, y: 16, w: W - left - 60, h: H - 16 - 34 }, gap = 6, ph = (P.h - 2 * gap) / 3, sc = panelScale(rec);
    const X = (t) => P.x + (t - h[0]) / (h[1] - h[0]) * P.w, T = hoursOf(h[0], h[1], P.w);
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    PART.forEach(([name, sign, color], c) => {
      const y0 = P.y + c * (ph + gap), Y = (v) => y0 + ph / 2 - (v - sc.mid[c]) / sc.span * ph;
      outside(g, { x: P.x, y: y0, w: P.w, h: ph }, h, X, o);
      g.save(); g.beginPath(); g.rect(P.x, y0, P.w, ph); g.clip();
      if (Y(0) > y0 && Y(0) < y0 + ph) rule(g, P.x, Y(0), P.x + P.w, Y(0), 0.5, "rgba(128,128,128,0.55)", [3, 3]);
      trace(g, rec, rec.w, c, X, Y, GRAY, 0.9);
      g.globalAlpha = rec.left ? 0.5 : 1;                  // faint: data that no arrow is drawn from
      trace(g, rec, rec.v, c, X, Y, color, 1.1);
      g.restore();
      for (const v of ticksOf(sc.mid[c] - sc.span / 2, sc.mid[c] + sc.span / 2, 3)) { const y = Y(v); rule(g, P.x, y, P.x + 3, y, 0.7, "#000"); text(g, num(v), P.x - 4, clamp(y, y0 + 4, y0 + ph - 4), 8, "#000", "right"); }
      framed(g, P.x, y0, P.w, ph, T, X);
      text(g, `(${"abc"[c]})`, P.x + P.w - 13, y0 + 9, 10, "#000", "center");
      text(g, name, P.x - 32, y0 + ph / 2 - 6, 9, "#000", "right"); text(g, "nT", P.x - 32, y0 + ph / 2 + 6, 9, "#000", "right");
      text(g, sign, P.x + P.w + 7, y0 + ph / 2 - 6, 9, color, "left", 600); text(g, "quiet day", P.x + P.w + 7, y0 + ph / 2 + 6, 9, "#6e6e6e", "left", 600);
    });
    timed(g, P, h, T, X, o);
    return P;
  }
  /** The change along north at the stations of a meridian, one trace a station in one frame, with a bar for the scale. rows: [{ code, lat (magnetic), rec, own: the
   *  window's station, why: what to say without a value }]. */
  function drawLine(cv, W, H, rows, h, o) {
    const g = sized(cv, W, H), P = { x: 52, y: 16, w: W - 52 - 48, h: H - 16 - 34 }, rh = P.h / rows.length, X = (t) => P.x + (t - h[0]) / (h[1] - h[0]) * P.w, T = hoursOf(h[0], h[1], P.w);
    let most = 0; for (const r of rows) if (!r.rec.left) for (let i = 0; i < r.rec.n; i++) { const v = Math.abs(r.rec.v[3 * i]); if (v > most) most = v; }
    const k = Math.min(rh * 1.25, 70) / Math.max(100, most), bar = [2000, 1000, 500, 200, 100, 50].find(x => x * k <= Math.min(rh * 1.1, 60)) || 50;
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    outside(g, P, h, X, o);
    rows.forEach((r, i) => {
      let lo = 0, hi = 0; const bare = !r.rec.got || r.rec.left; if (!bare) for (let j = 0; j < r.rec.n; j++) { const v = r.rec.v[3 * j]; if (v < lo) lo = v; if (v > hi) hi = v; }
      const zero = P.y + rh * (i + 0.5) + clamp((hi + lo) / 2 * k, -rh * 0.32, rh * 0.32);   // (a record that only falls sits high in its row)
      rule(g, P.x, zero, P.x + P.w, zero, 0.5, "rgba(128,128,128,0.55)", [3, 3]);
      g.save(); g.beginPath(); g.rect(P.x, P.y, P.w, P.h); g.clip();
      if (!bare) trace(g, r.rec, r.rec.v, 0, X, (v) => zero - v * k, r.own ? PART[0][2] : "#000", r.own ? 1.4 : 0.9);
      g.restore();
      text(g, r.code, P.x - 6, zero - 5, 9, r.own ? PART[0][2] : "#000", "right", 600); text(g, `${Math.abs(r.lat).toFixed(1)}°`, P.x - 6, zero + 5, 8, "#000", "right");
      if (bare) text(g, r.why, P.x + 8, zero - 7, 9, "#555");
    });
    const x = P.x + P.w + 22, y = P.y + 8;
    rule(g, x, y, x, y + bar * k, 1.2, "#000"); rule(g, x - 3, y, x + 3, y, 1.2, "#000"); rule(g, x - 3, y + bar * k, x + 3, y + bar * k, 1.2, "#000");
    text(g, `${num(bar)} nT`, x, y + bar * k + 9, 9, "#000", "center");
    framed(g, P.x, P.y, P.w, P.h, T, X);
    timed(g, P, h, T, X, o);
    return P;
  }
  /** The strip under a keogram: the change along north on the hours [a, b], in a frame at x with the keogram's width w. */
  function drawStrip(cv, W, H, x, w, rec, a, b, ms) {
    const g = sized(cv, W, H), top = 5, h = H - 10, X = (t) => x + (t - a) / (b - a) * w;
    let lo = 0, hi = 0; for (let i = 0; i < rec.n; i++) { const v = rec.v[3 * i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    const span = Math.max(60, (hi - lo) * 1.2), mid = (lo + hi) / 2, Y = (v) => top + h / 2 - (v - mid) / span * h;
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    g.save(); g.beginPath(); g.rect(x, top, w, h); g.clip();
    rule(g, x, Y(0), x + w, Y(0), 0.5, "rgba(128,128,128,0.55)", [3, 3]);
    g.globalAlpha = rec.left ? 0.5 : 1; trace(g, rec, rec.v, 0, X, Y, PART[0][2], 1.1); g.globalAlpha = 1;
    for (const v of ticksOf(mid - span / 2, mid + span / 2, 3)) {       // (numbers inside the frame: the keogram's margin is too narrow for them)
      const y = Y(v); if (y < top + 5 || y > top + h - 5) continue;
      rule(g, x, y, x + 3, y, 0.7, "#000"); g.font = `8px ${FONT}`; const tw = g.measureText(num(v)).width; g.fillStyle = "rgba(255,255,255,0.8)"; g.fillRect(x + 4, y - 5, tw + 3, 10); text(g, num(v), x + 5, y, 8);
    }
    if (ms >= a && ms <= b) rule(g, X(ms), top, X(ms), top + h, 1, "rgba(0,0,0,0.7)");
    g.restore();
    framed(g, x, top, w, h, hoursOf(a, b, w), X);
  }

  // ───────────────────────── the window ─────────────────────────
  let openWin = null;
  /** Opens the record of station `code` over `host`, one at a time. o: { layer; now(): the instant on screen, ms; span(): the time bar's
   *  [first, last]; scrub(ms): move the time; jump(ms): move the page's time (outside the time bar) }. */
  function open(host, code, o) {
    const s = BY_CODE.get(code), L = o.layer;
    if (!s || !L) return null;
    const was = openWin && openWin._state, place = openWin ? ["left", "top", "right"].map(k => openWin.el.style[k]) : null, from = openWin && openWin.el.contains(document.activeElement) ? openWin.back : document.activeElement;
    if (openWin) openWin.close();
    const el = document.createElement("div");
    el.className = "kw gw"; el.tabIndex = -1;
    el.setAttribute("role", "dialog"); el.setAttribute("aria-label", `Magnetometer ${code}, ${s.name}`);
    el.innerHTML = `
      <div class="kw-h">
        <div class="kw-id"><p class="kw-t"><i class="gw-sq"></i><b>${esc(code)}</b><span>${esc(s.name)}</span></p><p class="kw-co"></p></div>
        <div class="gw-seg" role="group" aria-label="What to draw"><button type="button" data-view="parts" title="The change of the field along geographic north, east and down">Components</button><button type="button" data-view="line" title="The change along north at the stations near this magnetic longitude, from north to south">Meridian</button></div>
        <div class="gw-seg" role="group" aria-label="Hours"><button type="button" data-hours="bar" title="The hours of the time bar">Hours</button><button type="button" data-hours="day" title="The whole UT day">Day</button></div>
        <button class="kw-x" type="button" title="Close" aria-label="Close">×</button>
      </div>
      <div class="kw-k gw-k"><canvas role="img"></canvas><div class="kw-empty" hidden><p class="kw-et"></p></div></div>
      <div class="kw-foot"><p class="gw-now"></p><p class="gw-cap"></p>
        <p class="kw-links"><a class="gw-l-day" target="_blank" rel="noopener">This day's values</a><a class="gw-l-terms" target="_blank" rel="noopener"></a></p><p class="gw-by"></p></div>`;
    host.appendChild(el);
    if (place && (place[0] || place[1] || place[2])) ["left", "top", "right"].forEach((k, i) => { el.style[k] = place[i]; });
    else {                                                 // beside an open keogram window, when there is room
      const K = root.Keogram && root.Keogram.current, r = K && K.el.getBoundingClientRect(), hr = host.getBoundingClientRect(), w = el.offsetWidth;
      if (r) { const left = r.left - hr.left - w - 10; if (left > 6) { el.style.left = `${left}px`; el.style.right = "auto"; el.style.top = `${Math.max(0, r.top - hr.top)}px`; } else { el.style.top = `${Math.min(r.top - hr.top + 44, Math.max(0, hr.height - 200))}px`; } }
    }
    el.focus({ preventScroll: true });
    const $ = (q) => el.querySelector(q), cv = $("canvas"), empty = $(".kw-empty");
    const st = { view: was ? was.view : "parts", hours: was ? was.hours : "bar", closed: false, lastSent: 0, key: "", drag: false, plot: { x: 0, w: 1 } };
    const rowsOf = (ms) => lineOf(s, L.running(), dipole(ms));
    const follow = () => L.follow(st.view === "line" ? rowsOf(o.now()).map(r => r.s).sort((a, b) => (a === s ? -1 : b === s ? 1 : 0)) : [s]);
    /** The hours drawn, ms: the time bar's, or the UT day of the moment. */
    const hours = (ms) => { if (st.hours === "day") { const d = dayStart(ms); return [d, d + DAY]; } const sp = o.span(); return [sp[0], sp[1]]; };

    function render(ms) {
      const h = hours(ms), W = cv.clientWidth || el.clientWidth || 560, H = cv.clientHeight || 300, c = L.changeAt(s, ms), rec = L.record(s, h[0], h[1]), q = rec.quiet, view = { bar: o.span(), ms };
      const line = st.view === "line", rows = line ? rowsOf(ms).map(r => ({ s: r.s, code: r.s.code, lat: r.lat, own: r.s === s, rec: L.record(r.s, h[0], h[1]) })) : [{ s, code, rec }];
      for (const b of el.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", String(b.dataset.view === st.view));
      for (const b of el.querySelectorAll("[data-hours]")) b.setAttribute("aria-pressed", String(b.dataset.hours === st.hours));
      setText($(".kw-co"), `${L.coords(s)} · ${L.magLat(s, ms).replace(" magnetic (dipole)", " dipole")} · ${isoDay(ms)} UT`);
      const nothing = !line && !rec.got;
      empty.hidden = !nothing; cv.hidden = nothing;
      if (nothing) { empty.classList.toggle("busy", !!c.busy); setText($(".kw-et"), c.busy ? `Loading ${code}…` : c.why || "No values in these hours."); }
      else if (line) { for (const r of rows) { const x = L.changeAt(r.s, ms); r.why = x.n == null ? x.why : "No values in these hours."; } st.plot = drawLine(cv, W, H, rows, h, view); }
      else st.plot = drawParts(cv, W, H, rec, h, view);
      cv.classList.toggle("scrub", !!o.scrub);
      $(".gw-sq").classList.toggle("off", c.n == null);
      const now = c.n != null ? `${hhmm(c.at)} UT${c.late ? " (newest)" : ""}: north ${signed(c.n)}, east ${signed(c.e)}, down ${Number.isFinite(c.d) ? signed(c.d) : "—"} nT. Horizontal: ${Math.round(Math.hypot(c.n, c.e))} nT toward ${Math.round(azimuth(c.n, c.e))}°.` : `${hhmm(ms)} UT: ${c.why.charAt(0).toLowerCase()}${c.why.slice(1)}`;
      setText($(".gw-now"), now);
      const what = line ? `Change along geographic north at ${rows.length} stations near this magnetic longitude, in order of dipole latitude.` : "Change of the field along geographic north, east and down.";
      if (cv.getAttribute("aria-label") !== `${what} ${now}`) cv.setAttribute("aria-label", `${what} ${now}`);
      const state = line ? gradesSay(rows.map(r => ({ code: r.code, grade: r.rec.grade }))) : GRADE_SAYS[rec.grade];
      setText($(".gw-cap"), `${what} One-minute means. ${state ? `${state} ` : ""}${turnedSays(rows.map(r => ({ code: r.code, axes: (r.rec.quiet.level || {}).axes })), !line)}`
        + (line ? zerosSay(rows.filter(r => r.rec.quiet.level).map(r => ({ code: r.code, day: r.rec.quiet.day, says: r.rec.quiet.says })))
          : q.list ? "The list of quiet days did not arrive." : q.level ? `Zero is the median of ${dayText(q.day)}, ${q.says}, whose horizontal field moved by ${Math.round(q.level.range)} nT.${L.farZero(q.day)}` : q.wait ? "Loading its quiet day…" : "")
        + cutSays(rows.map(r => ({ code: r.code, n: r.rec.cut })), !line) + (rows.some(r => r.s.cda) ? ` ${line ? "At CDAWeb's magnetometers the" : "The"} zero can be off by some tens of nT.` : "")
        + (st.hours === "day" && !nothing ? ` Gray hours lie outside the time bar.${o.jump ? " A click there moves the page's time." : ""}` : ""));
      const A = $(".gw-l-day"), url = L.dayURL(s, ms), T = $(".gw-l-terms"), own = termsOf(code), usgs = L.sourceOf(s) === "usgs";
      if (A.getAttribute("href") !== url) A.setAttribute("href", url);
      setText(A, s.cda ? "About this data set" : "This day's values");
      T.setAttribute("href", s.cda ? GMAG_RULES : usgs ? USGS_HOME : own.url); setText(T, s.cda ? "Rules for these data" : usgs ? "USGS Geomagnetism Program" : own.name);
      setText($(".gw-by"), creditSays(rows.map(r => ({ s: r.s, src: L.sourceOf(r.s) })), /^[A-Z]{2,8}$/.test(rec.by) ? s.by || rec.by : rec.by || s.by));
    }
    let raf = 0;
    const tick = () => {
      if (st.closed) return;
      if (!el.isConnected || !L.on) { close(); return; }
      const ms = o.now(), key = [Math.floor(ms / 1000), L.version, cv.clientWidth, cv.clientHeight, st.view, st.hours, hours(ms).join()].join("|");
      if (key !== st.key) { st.key = key; render(ms); }
      raf = requestAnimationFrame(tick);
    };

    // a click or a drag moves the time, 20 times a second at most; a release outside the time bar moves the page's
    const timeAt = (e) => { const r = cv.getBoundingClientRect(), h = hours(o.now()); return Math.min(h[1] - 1000, h[0] + clamp((e.clientX - r.left - st.plot.x) / st.plot.w, 0, 1) * (h[1] - h[0])); };
    const inside = (t) => { const sp = o.span(); return t >= sp[0] && t <= sp[1]; }, held = (t) => { const sp = o.span(); return clamp(t, sp[0], sp[1]); };
    cv.addEventListener("pointerdown", (e) => { if (!o.scrub || e.button !== 0) return; st.drag = true; cv.setPointerCapture(e.pointerId); const t = timeAt(e); if (inside(t)) { st.lastSent = performance.now(); o.scrub(t); } e.preventDefault(); });
    cv.addEventListener("pointermove", (e) => { if (!st.drag || performance.now() - st.lastSent <= 50) return; st.lastSent = performance.now(); o.scrub(held(timeAt(e))); });
    const release = (e) => { if (!st.drag) return; st.drag = false; if (e.type === "pointercancel") return; const t = timeAt(e); if (!inside(t) && o.jump) o.jump(t); else o.scrub(held(t)); };
    cv.addEventListener("pointerup", release); cv.addEventListener("pointercancel", release);
    // the window moves by its header
    const head = $(".kw-h");
    let move = null;
    head.addEventListener("pointerdown", (e) => { if (e.button !== 0 || e.target.closest("button")) return; const r = el.getBoundingClientRect(); move = { dx: e.clientX - r.left, dy: e.clientY - r.top, hr: host.getBoundingClientRect() }; head.setPointerCapture(e.pointerId); });
    head.addEventListener("pointermove", (e) => { if (!move) return; const { hr } = move; el.style.left = `${clamp(e.clientX - hr.left - move.dx, 0, Math.max(0, hr.width - el.offsetWidth))}px`; el.style.top = `${clamp(e.clientY - hr.top - move.dy, 0, Math.max(0, hr.height - 60))}px`; el.style.right = "auto"; });
    for (const k of ["pointerup", "pointercancel"]) head.addEventListener(k, () => { move = null; });
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.classList.contains("kw-x")) { close(); return; }
      if (b.dataset.view) st.view = b.dataset.view;
      if (b.dataset.hours) st.hours = b.dataset.hours;
      follow();
    });
    el.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
    function close() {
      if (st.closed) return;
      st.closed = true; cancelAnimationFrame(raf); L.follow([]);
      const had = el.contains(document.activeElement);
      el.remove();
      if (had && from && from.isConnected && from.focus) from.focus({ preventScroll: true });
      if (openWin === win) openWin = null;
    }
    const win = { close, el, code, back: from, _state: st };
    openWin = win;
    follow(); tick();
    return win;
  }

  // ───────────────────────── the strip under a keogram ─────────────────────────
  const STRIP_H = 72;
  /** Puts the strip into an open keogram window, under the keogram. kw: what Keogram.open returned; site: the camera's { code, lat, lon }; o: as open()'s, with
   *  openRecord(code). js/keogram.js is not changed for it: the network and the hours on show are read from its window. */
  function underKeogram(kw, site, o) {
    const K = root.Keogram, L = o.layer, after = kw && kw.el.querySelector(".kw-k"), keo = after && after.querySelector("canvas");
    if (!K || !L || !keo) return;
    const el = document.createElement("div"); el.className = "kw-g"; el.hidden = true;
    el.innerHTML = `<canvas role="img"></canvas><p><span></span><button type="button">Record</button></p>`;
    after.after(el);
    const cv = el.querySelector("canvas"), says = el.querySelector("span");
    let key = "", code = "";
    el.querySelector("button").addEventListener("click", () => o.openRecord(code));
    const tick = () => {
      if (!kw.el.isConnected) { L.beside(null); return; }
      requestAnimationFrame(tick);
      const ms = o.now(), chip = kw.el.querySelector(".kw-chip.on"), day = kw._state.days.get(`${chip ? chip.dataset.net : ""}|${site.code}|${isoDay(ms)}`), k = [Math.floor(ms / 1000), L.version, keo.clientWidth, chip && chip.dataset.net, day && day.state, day && day.at, kw._state.night].join("|");
      if (k === key) return;
      key = k;
      const near = L.beside(site, ms), on = !!(near && day && day.state === "ready" && keo.clientWidth);
      if (el.hidden === on) el.hidden = !on;
      if (!on) return;
      const W = keo.clientWidth, plot = K._test.plotRect(W, 196), win = K._test.nightWindow(day.has, kw._state.night), d = dayStart(ms), a = d + win.t0 * 1000, b = d + win.t1 * 1000, c = L.changeAt(near.s, ms), q = L.quietOf(near.s);
      code = near.s.code;
      drawStrip(cv, W, STRIP_H, plot.x, plot.w, L.record(near.s, a, b), a, b, ms);
      setText(says, `Magnetometer ${code}, ${near.km < 1 ? "beside the camera" : `${Math.round(near.km)} km away`}. Change along north in nT${q.level ? `, from the quiet day ${dayText(q.day)}` : ""}. ${c.n != null ? `${hhmm(c.at)} UT: ${signed(c.n)} nT.` : c.why}`);
      cv.setAttribute("aria-label", says.textContent);
    };
    tick();
  }

  const api = {
    open, underKeogram, TERMS, USGS_HOME,
    /** Checks: the window open now, or null. */
    get current() { return openWin; },
    _test: { termsOf, THANKS, netOf, creditSays, turnedSays, cutSays, panelScale, ticksOf, hoursOf, num },
  };
  root.GroundWindow = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

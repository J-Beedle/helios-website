/* The strip of time under the present's globe (app.html?t=now, js/now-globe.js): the last 24 hours, the wind on its way from L1,
 * and the next three days, side by side, each on a scale of its own.
 *
 * A figure in the format of the data windows (js/hso.js), on the page's dark ground: two rows with a frame, ticks inside it, numbers and names
 * at the left, and one axis of time for both. Its three parts have three scales of time; where one ends, the frames stand open between two
 * slanted strokes, the sign of a broken axis.
 *
 *   Head   what each part is: measured, measured at L1 and on its way, NOAA's forecast
 *   Events the last day's list, each by the sign of its kind (js/now-events.js) and in words where there is room; the word "Events" is a button for their key
 *   Row 1  Kp, 0 to 9: observed filled, forecast open, in NOAA's colors from G1 (dotted line), and NOAA's levels on the right-hand axis. The
 *          running three hours: what NOAA's estimate has reached filled, and open up to the last full three hours' value, which holds until then
 *   Row 2  B_z at Earth on an axis that is even about 0, southward in red, as in the data windows; at the right, where no B_z is known,
 *          the CMEs that may arrive, each with the hours its band allows
 *   Row 3  the nights of the place asked about, where there is one
 *   Marks  the last look at this page, the present in green
 *
 * It is a slider: dragged, clicked, played or moved with the keys it sets the time of the globe. Near the present it holds on to it.
 *
 * Under a lens without the readings (js/lens.js) it is one thin line: the same span of time, the present, the time shown, and a few hours and days under it. No charts, no events. And one scale from end to end: the
 * part in the middle is the wind on its way from L1, which is not there then. (The line had it all the same: played, it stood still for four seconds at the present and then ran through three days of weather in six.)
 *
 *   NowStrip.create(host) → { el, draw(), stop(), busy(), height }
 *     host.state()  js/now-state.js's m          host.data()    the feeds' answers      host.kpAt(ms)  { kp, what } or null
 *     host.blocks() js/now-rules.js's kpBlocks   host.clock(ms) the reader's own clock, "" where that is UTC
 *     host.shown()  the time the globe shows     host.moved()   it is off the present   host.looked()  the last visit, or NaN
 *     host.place()  the place asked about        host.go(ms)    show that time          host.home()    back to the present
 *     host.redraw() draw the globe again         host.open(e)   what that event is       host.signs(button) the key of the signs
 *     host.thin()   the line, not the charts
 *
 * A mark says its line of the list while the pointer or the keyboard is on it. A click on it opens what the event is (host.open) and leaves the time as it is; the
 * list has a button that goes to the event's moment, as its number on the keyboard does (show), and the time's flag then begins with its name. A finger has the height of
 * the row and of the head over it, and 22 px to either side; between two marks the nearer one counts, and the list has its neighbor beside it.
 * The time under the pointer says Kp and B_z with their units, and a dot marks each on its row.
 *
 * The scale and what is drawn on it (scale, rows, bzAxis, xAt, tAt, bars, means, marks, ticks) are plain functions, for tools/conditions_check.js.
 */
(function (root) {
  "use strict";
  const R = root.NowRules || require("./now-rules.js"), W = root.NowWords || require("./now-words.js"), A = root.AURORA_NOW || require("./aurora-now.js"), E = root.NowEvents || require("./now-events.js");
  const MIN = 60e3, H = 3600e3, DAY = 24 * H, TAU = 2 * Math.PI;
  const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, sans-serif';
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const INK = "rgba(232,233,237,0.94)", SOFT = "rgba(212,212,220,0.82)", FAINT = "rgba(212,212,220,0.72)", AMBER = "#ffc44d", GREEN = "#5fd08a", NIGHT = "#9fd0ff";
  /** The frames and their ticks; B_z where it is southward (red, as in the data windows, lighter for the dark ground); what lies behind a text over a drawing. */
  const FRAME = "rgba(226,227,234,0.62)", SOUTH = "#ff7466", CHIP = "rgba(8,8,11,0.86)";
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ───────────────────────── the scale ─────────────────────────
  /** Three parts on a strip `width` px wide at the present t: { t, width, phone, parts: [past, next, days] }, each part { key, a, b (ms), x0,
   *  x1 (px) }. ahead: how far ahead the wind is measured [ms]; under ten minutes the middle part is the next hour. thin: the line alone, between the play button and the way back to now; it has two parts on one scale, [past, days]. */
  function scale(t, ahead, width, thin = false) {
    const phone = width < 700;
    if (thin) { const a = phone ? 56 : 60, b = width - (phone ? 74 : 132), x = a + (b - a) / 4; return { t, width, phone, thin, parts: [{ key: "past", a: t - DAY, b: t, x0: a, x1: x }, { key: "days", a: t, b: t + 3 * DAY, x0: x, x1: b }] }; }
    const x0 = phone ? 64 : 88, gap = phone ? 11 : 18, room = width - (phone ? 22 : 38) - x0 - 2 * gap;
    const mid = ahead > 10 * MIN ? ahead : 60 * MIN, w = [phone ? 0.44 : 0.48, phone ? 0.21 : 0.19], at = [t - DAY, t, t + mid, t + 3 * DAY];
    const x1 = x0 + room * w[0], x2 = x1 + gap, x3 = x2 + room * w[1], x4 = x3 + gap;
    return { t, width, phone, thin, parts: [{ key: "past", a: at[0], b: at[1], x0, x1 }, { key: "next", a: at[1], b: at[2], x0: x2, x1: x3 }, { key: "days", a: at[2], b: at[3], x0: x4, x1: x0 + room + 2 * gap }] };
  }
  const last = (Z) => Z.parts[Z.parts.length - 1];
  const inPart = (p, ms) => p.x0 + (ms - p.a) / (p.b - p.a) * (p.x1 - p.x0);
  /** Where a time stands on the strip [px]; a time outside it at its end. */
  function xAt(Z, ms) { const p = Z.parts.find(q => ms <= q.b) || last(Z); return inPart(p, clamp(ms, p.a, p.b)); }
  /** Where a CME's line stands in the three days [px]; null where its hour is not in them: past, still in the middle part, or later. */
  const cmeAt = (Z, x) => { const p = Z.parts[2]; return x.arrival < p.a || x.arrival > p.b ? null : inPart(p, x.arrival); };
  /** The time at a place on the strip [ms]. */
  function tAt(Z, x) { const p = Z.parts.find(q => x <= q.x1 + (Z.thin ? 0 : 6)) || last(Z); return p.a + clamp((x - p.x0) / (p.x1 - p.x0), 0, 1) * (p.b - p.a); }
  /** Kp as bars [{ a, b (ms), k, observed, full (what of it is reached) }]. blocks: js/now-rules.js's kpBlocks, the one that has ended and the
   *  one that runs with them; own: the present's Kp (kpNow), to which the running one stands open; forecast: [{ t, k }]. */
  function bars(blocks, own, forecast, t) {
    const B = 3 * H, run = Math.floor(t / B) * B, out = [];
    for (const q of blocks) if (!q.running) out.push({ a: q.t, b: q.t + B, k: q.k, full: q.k, observed: true });
    const r = blocks.find(q => q.running);
    if (r || own) out.push({ a: run, b: t, k: own ? own.kp : r.k, full: r ? Math.min(r.k, own ? own.kp : r.k) : 0, observed: true });
    for (const q of forecast || []) if (q.t + B > t) out.push({ a: Math.max(q.t, t), b: q.t + B, k: q.k, full: 0, observed: false });
    return out;
  }
  /** The mean B_z for each pixel of a part, null where nothing was measured. rows: sorted by arrival. */
  function means(rows, p) {
    const n = Math.max(1, Math.round(p.x1 - p.x0)), step = (p.b - p.a) / n, out = [];
    let i = 0;
    for (let k = 0; k < n; k++) {
      const a = p.a + k * step, b = a + Math.max(step, MIN);
      while (i < rows.length && rows[i].arr < a) i++;
      let sum = 0, m = 0;
      for (let j = i; j < rows.length && rows[j].arr < b; j++) if (isFinite(rows[j].bz)) { sum += rows[j].bz; m++; }
      out.push(m ? sum / m : null);
    }
    return out;
  }
  /** The runs of a row of values that are drawn as one line: [[index, value], …]; a gap of up to `gap` pixels is crossed. */
  function runs(values, gap) {
    const out = [];
    let run = [], empty = 0;
    values.forEach((v, i) => {
      if (v !== null) { if (empty > gap && run.length) { out.push(run); run = []; } empty = 0; run.push([i, v]); } else empty++;
    });
    if (run.length) out.push(run);
    return out.filter(r => r.length > 1);
  }

  /** The marks of the last day's list [{ e, no, at: its time's place, x: its sign's middle [px] }], the newest first: side by side where they crowd. */
  function marks(Z, events) {
    const P = Z.parts[0], a = P.x0 + 8, b = P.x1 - 8, gap = Math.min(21, (b - a) / Math.max(1, events.length - 1));
    let x = b + gap;
    const out = events.map((e, i) => { const at = clamp(xAt(Z, e.t), P.x0 + 1, P.x1 - 1); x = Math.min(at, x - gap); return { e, no: i + 1, at, x }; });
    x = a - gap;
    for (let i = out.length - 1; i >= 0; i--) x = out[i].x = Math.max(out[i].x, x + gap);   // and back from the left edge, where several would lie on one another
    return out;
  }
  /** The middle of the marks' signs [px from the top], and their radius. */
  const MARK_Y = 30, MARK_R = 9;
  /** The mark nearest (x, y), or null: under the pointer, or for a finger in the row and the head over it (44 px high), within 22 px to a side. */
  const markAt = (Z, events, x, y, finger = false) => marks(Z, events).filter(q => (finger ? Math.abs(q.x - x) <= 22 && y <= MARK_Y + 16 : Math.hypot(q.x - x, MARK_Y - y) <= MARK_R + 2)).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0] || null;

  // ───────────────────────── the axes ─────────────────────────
  /** The rows of a strip `h` px high, top to bottom [px]: the head's middle, Kp's frame, B_z's right under it (stacked frames share an edge, as in the
   *  data windows), and the middle of the clock's line. place: with the nights of a place under them. */
  function rows(h, place) {
    const kp0 = MARK_Y + 12, foot = Math.round(h - (place ? 31 : 23)), kp1 = Math.round(kp0 + (foot - kp0) * 0.47);
    return { head: 10, kp0, kp1, bz0: kp1, foot, zero: (kp1 + foot) / 2, clock: h - 10 };
  }
  /** Kp's axis: a little room over the 9, and the ticks that a row `h` px high has room for. */
  const KP_TOP = 9.8, kpTicks = (h) => (h / KP_TOP * 2 >= 9.2 ? [0, 3, 5, 7, 9] : [0, 5, 9]);
  /** B_z's axis, even about 0: { top: its end [nT], ticks }. It reaches 12 nT at least, and past the strongest field of the rows from `since` on. h: the row [px]. */
  function bzAxis(list, since, h) {
    const most = list.reduce((a, r) => (r.arr >= since && isFinite(r.bz) ? Math.max(a, Math.abs(r.bz)) : a), 0), top = Math.max(12, most * 1.12);
    let step = [10, 20, 50, 100, 200].filter(x => x <= top).pop();
    if (Math.floor(top / step) > 1 && step / top * h / 2 < 10.5) step *= Math.floor(top / step);   // (no room between the numbers: the outermost alone)
    const n = Math.floor(top / step), ticks = [];
    for (let k = -n; k <= n; k++) ticks.push(k * step || 0);
    return { top, ticks };
  }
  /** The ticks of time of the three parts: [{ t, x, long, forms: the texts it can have, the longest first, first: what it is placed before (0: the days) }]. Hours in
   *  the last day, minutes in the next hour, days and noons in the three days. The first hour of a part that comes before any midnight has its day with it. */
  function ticks(Z) {
    const [P, N, D] = Z.parts, out = [], hh = (t) => R.hm(t), per = (p, ms) => ms / (p.b - p.a) * (p.x1 - p.x0);
    const add = (p, t, long, forms = null, first = 1) => out.push({ t, x: inPart(p, t), long, forms, first });
    if (Z.thin) {                                              // (each day at its first hour, and the hours between where there is room)
      const by = [3, 6, 12].map(h => h * H).find(h => per(P, h) >= 50) || DAY, small = [1, 3, 6, 12].map(h => h * H).find(h => per(P, h) >= 9) || DAY;
      for (let t = Math.ceil(P.a / small) * small; t < N.b; t += small) { const p = t <= P.b ? P : N, day = t % DAY === 0; add(p, t, t % by === 0, day ? (Z.phone ? [R.day(t)] : [`${DOW[new Date(t).getUTCDay()]} ${R.day(t)}`, R.day(t)]) : t % by ? null : [hh(t)], day ? 0 : 1); }
      return out;
    }
    const midnight = (p) => Math.ceil(p.a / DAY) * DAY;
    { const by = (per(P, 3 * H) >= 46 ? 3 : 6) * H, small = per(P, H) >= 5 ? H : by, day0 = midnight(P), seen = P.x1 - inPart(P, day0) > 60 && inPart(P, day0) - P.x0 > 18;
      let dated = seen;
      for (let t = Math.ceil(P.a / small) * small; t < P.b; t += small) {
        if (t % by) { add(P, t, false); continue; }
        if (t % DAY === 0) { add(P, t, true, seen ? [R.day(t)] : null, 0); continue; }
        const s = Z.phone ? hh(t).slice(0, 2) : hh(t);
        add(P, t, true, dated ? [s] : [`${R.day(t)} ${hh(t)}`, s], dated ? 1 : 0); dated = true;
      } }
    { const by = [5, 10, 15, 20, 30, 60].map(x => x * MIN).find(x => per(N, x) >= 46) || 60 * MIN, small = by / (by === 15 * MIN || by === 30 * MIN ? 3 : by === 5 * MIN ? 5 : 2);
      for (let t = Math.ceil(N.a / small) * small; t < N.b; t += small) add(N, t, t % by === 0, t % by ? null : t % DAY === 0 ? [R.day(t), hh(t)] : [hh(t)], 2); }
    { const wide = per(D, DAY), small = wide / 8 >= 5 ? 3 * H : wide / 4 >= 5 ? 6 * H : 12 * H, day0 = midnight(D);
      for (let t = Math.ceil(D.a / small) * small; t < D.b; t += small) {
        const noon = t % DAY === 12 * H, name = DOW[new Date(t).getUTCDay()];
        if (t % DAY === 0) add(D, t, true, Z.phone ? null : [`${name} ${R.day(t)}`, R.day(t)], 0);
        else if (Z.phone) add(D, t, false, noon ? [name] : null);                               // (a phone: the day's name over its middle)
        else add(D, t, false, noon && wide >= 96 ? (t < day0 ? [`${R.day(t)} 12:00`, "12:00"] : ["12:00"]) : null);
      } }
    return out;
  }

  // ───────────────────────── the drawing ─────────────────────────
  /** Larger letters on a wide screen, to be read across a room. */
  const bigness = (width) => (width > 1650 ? 1.22 : 1);
  /** Everything on the strip. c: a 2-D context in CSS px; Z: the scale; q: { m, h: the height, data, blocks, kpAt, clock, place, looked, moved, shown, hover (px or null), mark (the one under the pointer or with the keyboard on it, or null), keys: it has the keyboard,
   *  picked (the number of the mark whose time is shown, or 0) }. */
  function paint(c, Z, q) {
    const { m } = q, [P, N, D] = Z.parts, phone = Z.phone, said = W.strip(m), Y = rows(q.h, !!q.place), { head, kp0, kp1, bz0, foot, zero } = Y, kpH = kp1 - kp0, bzH = foot - bz0;
    const font = (size, weight = 500) => { c.font = `${weight} ${size}px ${FONT}`; };
    const text = (s, x, y, { color = SOFT, align = "left", size = 10.5, weight = 500 } = {}) => { font(size, weight); c.fillStyle = color; c.textAlign = align; c.textBaseline = "middle"; c.fillText(s, x, y); };
    const width = (s, size = 10.5, weight = 500) => { font(size, weight); return c.measureText(s).width; };
    /** The first of a text's forms that has room, else none. */
    const fit = (forms, room, size, weight) => (forms || []).find(s => width(s, size, weight) <= room) || "";
    const line = (x0, y0, x1, y1, color, w = 1, dash = []) => { c.strokeStyle = color; c.lineWidth = w; c.setLineDash(dash); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.setLineDash([]); };
    const box = (x, y, w, h, color, alpha = 1) => { c.globalAlpha = alpha; c.fillStyle = color; c.fillRect(x, y, w, h); c.globalAlpha = 1; };
    /** A text over a drawing, on a dark ground of its own. */
    const onChip = (s, x, y, o = {}) => { const w = width(s, o.size, o.weight), left = o.align === "center" ? x - w / 2 : o.align === "right" ? x - w : x; c.fillStyle = CHIP; c.beginPath(); c.roundRect(left - 3, y - 6.5, w + 6, 13, 3); c.fill(); text(s, x, y, o); };
    const note = (s, x, y) => { if (s) onChip(s, x, y, { color: INK }); };   // what is missing, where it would stand
    const crisp = (v) => Math.round(v) + 0.5;

    // ── the flags: the time on the globe, or the one under the pointer ──
    const free = (w) => { const left = P.x0 - (phone ? 16 : 40), right = Z.width - w - (q.moved ? 112 : 4); return (x) => (right > left ? clamp(x - w / 2, left, right) : left); };   // clear of the play button and of the way back to now
    const flag = (forms, x, on, ms) => { const s = fit(forms, Z.width - P.x0 - (q.moved ? 130 : 0), 10.5, 600) || forms[forms.length - 1], w = width(s, 10.5, 600) + 14; return { x, w, s, on, ms, bx: free(w)(x) }; };
    const flagOf = (ms, on) => { const t = W.stripAt(m, ms, q.kpAt(ms), q.clock); const chosen = on && q.picked && m.events[q.picked - 1], name = chosen ? W.eventShort(chosen) : "", forms = [...(phone ? [] : [t.flag]), t.short, ...t.less];
      return flag(name ? [...forms.map(s => `${name} · ${s}`), `${name} · ${t.short.split(" · ")[0]}`] : forms, xAt(Z, ms), on, ms); };
    const flags = [q.moved && flagOf(q.shown, true), q.mark ? flag([`${W.eventLine(q.mark.e)} · ${q.keys ? "Enter" : "click"} for what it is`, W.eventLine(q.mark.e), q.mark.e.text, W.eventShort(q.mark.e)], q.mark.at, false, NaN) : q.hover !== null && flagOf(tAt(Z, q.hover), false)].filter(Boolean);
    const hidden = (a, b) => flags.some(g => g.bx < b + 6 && g.bx + g.w > a - 6) || (q.moved && b > Z.width - 112);

    // ── the heads: what each part is. One that a flag would half cover is left out ──
    let pastEnd = P.x0;
    for (const [forms, p] of [[said.past, P], [said.next, N], [said.days, D]]) {
      const s = fit(forms, (p === D ? Z.width - 4 : p.x1) - p.x0, 11, 600) || forms[forms.length - 1], w = width(s, 11, 600);
      if (p === P) pastEnd = p.x0 + w;
      if (!hidden(p.x0, p.x0 + w)) text(s, p.x0, head, { color: INK, size: 11, weight: 600 });
    }
    box(N.x0, kp0, N.x1 - N.x0, foot - kp0, "rgba(240,240,250,0.05)");   // the wind on its way, a little lighter

    // ── Kp ──
    const yKp = (k) => kp1 - k / KP_TOP * kpH, all = bars(q.blocks, m.kpHours, q.data.kpFc, m.t);
    for (const b of all) for (const p of Z.parts) {
      const a = Math.max(b.a, p.a), e = Math.min(b.b, p.b);
      if (!(e > a)) continue;
      const x = inPart(p, a), w = Math.max(1, inPart(p, e) - x - 1.5), y = Math.min(yKp(b.k), kp1 - 1.5), g = R.kpG(b.k), color = g ? q.color(g) : "#cdcdd5", open = g ? 0.20 : 0.12, mid = b.full > 0 ? yKp(b.full) : kp1;
      box(x, y, w, mid - y, color, open);
      box(x, mid, w, kp1 - mid, color, g ? 0.66 : 0.52);
      box(x, y, w, b.observed ? 1.6 : 1.4, color, b.observed || g ? 1 : 0.75);
    }
    const g1 = crisp(yKp(4.67));                               // (5−, NOAA's G1: the bars from there on have its colors)
    for (const p of Z.parts) line(p.x0, g1, p.x1, g1, "rgba(240,240,250,0.34)", 1, [2, 3]);
    // storm hours by the names of their levels: each level in the last day, the highest of each storm in the three days, where its bars are narrow
    for (const p of [P, D]) {
      const own = all.filter(b => Math.min(b.b, p.b) > Math.max(b.a, p.a)).sort((a, b) => a.a - b.a), storms = [];
      for (const b of own) { const g = R.kpG(b.k), last = storms[storms.length - 1]; if (!g) continue; if (last && b.a <= last.end + MIN && (p === D || phone || R.kpG(last.b.k) === g)) { last.end = b.b; if (b.k > last.b.k) last.b = b; } else storms.push({ b, end: b.b }); }
      let was = -Infinity;
      for (const { b } of storms) {
        const s = `G${R.kpG(b.k)}`, x = clamp((inPart(p, Math.max(b.a, p.a)) + inPart(p, Math.min(b.b, p.b))) / 2, p.x0 + 14, p.x1 - 12), y = yKp(b.k);
        if (x - was < 24) continue;
        was = x;
        if (y - 7 >= kp0 + 6) text(s, x, y - 7, { color: "#fff", align: "center", weight: 700 }); else onChip(s, x, y + 10, { color: "#fff", align: "center", weight: 700 });
      }
    }
    if (!all.some(b => b.observed)) note(fit(said.kp, P.x1 - P.x0 - 12), P.x0 + 7, kp0 + 10);
    if (!(q.data.kpFc || []).length) note(fit(said.fc, D.x1 - D.x0 - 12), D.x0 + 7, kp0 + 10);
    else if (!phone && all.some(b => !b.observed && b.a < N.b)) onChip(said.ahead, N.x0 + 7, kp0 + 9, { color: SOFT, size: 10 });   // (Kp is a forecast there; the wind under it is measured)
    // where NOAA's forecast ends before the strip does, the strip says so
    const last = (q.data.kpFc || []).reduce((t, b) => Math.max(t, b.t + 3 * H), -Infinity);
    if (last > D.a && last < D.b - 3 * H) { const x = xAt(Z, last) + 5, s = said.end[0]; if (x + width(s, 10) < D.x1 - 6) text(s, x, kp1 - 9, { color: FAINT, size: 10 }); else line(x - 3, kp1 - 9, x - 3, kp1, "rgba(240,240,250,0.4)"); }

    // ── B_z at Earth ──
    const axis = bzAxis(m.rows, P.a, bzH), yBz = (v) => zero - v / axis.top * bzH / 2, drawn = [];
    for (const p of [P, N]) line(p.x0, crisp(zero), p.x1, crisp(zero), "rgba(240,240,250,0.36)", 1, [3, 3]);
    for (const p of [P, N]) {
      const v = means(m.rows, p), step = (p.b - p.a) / v.length, X = (i) => p.x0 + i + 0.5, lines = runs(v, Math.max(3, 10 * MIN / step));
      drawn.push({ p, v });
      for (const run of lines) {
        c.beginPath(); c.moveTo(X(run[0][0]), zero);
        for (const [i, bz] of run) c.lineTo(X(i), yBz(Math.min(bz, 0)));
        c.lineTo(X(run[run.length - 1][0]), zero); c.closePath(); c.fillStyle = "rgba(255,96,82,0.26)"; c.fill();
        // the line once in white, and once more in red under 0
        for (const south of [false, true]) {
          c.save(); c.beginPath(); c.rect(p.x0, south ? zero : bz0, p.x1 - p.x0, bzH / 2); c.clip();
          c.beginPath(); run.forEach(([i, bz], k) => (k ? c.lineTo(X(i), yBz(bz)) : c.moveTo(X(i), yBz(bz))));
          c.strokeStyle = south ? SOUTH : "#fff"; c.lineWidth = 1.2; c.lineJoin = "round"; c.stroke(); c.restore();
        }
      }
    }
    // what is missing of it is said where it would stand
    const some = drawn.map(({ v }) => v.some(x => x !== null)), why = said.wind || (m.rows.length && !some[0] && !some[1] ? said.bz : null);
    if (why) { const p = some[0] ? N : P; note(fit(why, p.x1 - p.x0 - 12), p.x0 + 7, bz0 + 11); }

    // ── the CMEs that may arrive: the band of each, a line at its middle ──
    const heads = (forms) => text(fit(forms, D.x1 - D.x0 - 12, 10), D.x0 + 7, bz0 + 9.5, { color: FAINT, size: 10 }), low = bz0 + 17, mid = (low + foot - 3) / 2;
    if (m.cmes.length) {
      const a = xAt(Z, Math.max(Math.min(...m.cmes.map(x => x.from)), D.a)), b = xAt(Z, clamp(Math.max(...m.cmes.map(x => x.to)), D.a, D.b));
      // named beside the bands, in the longest form that has room there; else in the line over them
      const beside = said.cmes.map(s => (b + 7 + width(s) < D.x1 - 6 ? { s, x: b + 7, align: "left" } : a - 7 - width(s) > D.x0 + 4 ? { s, x: a - 7, align: "right" } : null)).find(Boolean);
      for (const x of m.cmes.slice(0, 3)) {
        const l = xAt(Z, Math.max(x.from, D.a)), r = Math.max(l + 2, xAt(Z, clamp(x.to, D.a, D.b))), fill = c.createLinearGradient(l, 0, r, 0);
        // a band that goes on past the strip fades out there, so the strip's end is not taken for its own
        const fade = x.to > D.b ? Math.min(1, 34 / (r - l)) : 0;
        fill.addColorStop(0, "rgba(255,196,77,0.24)"); fill.addColorStop(1 - fade, "rgba(255,196,77,0.24)"); fill.addColorStop(1, `rgba(255,196,77,${fade ? 0 : 0.24})`);
        c.fillStyle = fill; c.fillRect(l, low, r - l, foot - 3 - low);
        const at = cmeAt(Z, x);
        if (at !== null) box(at - 0.75, low, 1.5, foot - 3 - low, AMBER);
      }
      heads(beside ? said.cmeHead : said.cmeAll);
      if (beside) text(beside.s, beside.x, mid, { color: "#f2f2fa", align: beside.align });
    } else heads(said.cmeHead), text(fit(said.cmes, D.x1 - D.x0 - 12), D.x0 + 7, mid);

    // ── the frames, open at the breaks of the scale of time, and their ticks ──
    const yk0 = crisp(kp0), yk1 = crisp(kp1), yf = crisp(foot), T = ticks(Z);
    for (const p of Z.parts) {
      for (const y of [yk0, yk1, yf]) line(p.x0, y, p.x1, y, FRAME);
      for (const y of [kp1, foot]) for (const k of T) if (k.x > p.x0 + 0.5 && k.x < p.x1 - 0.5) line(crisp(k.x), y, crisp(k.x), y - (k.long ? 5 : 3), FRAME);
    }
    line(crisp(P.x0), yk0, crisp(P.x0), yf, FRAME); line(crisp(D.x1), yk0, crisp(D.x1), yf, FRAME);
    for (const x of [P.x1, N.x0, N.x1, D.x0]) for (const y of [yk0, yf]) line(x - 2.5, y + 4.5, x + 2.5, y - 4.5, "rgba(236,237,243,0.9)", 1.2);
    // a number hangs inside its own row where its tick is at the row's edge, as in the data windows
    const hang = (y, a, b) => clamp(y, a + 5, b - 5), num = (s, x, y, align, color = SOFT) => text(s, x, y, { size: 10, align, color });
    const levels = { 5: "G1", 7: "G3", 9: "G5" };
    for (const k of kpTicks(kpH)) {
      const y = yKp(k), at = hang(y, kp0, kp1);
      if (k) { line(P.x0, crisp(y), P.x0 + 4, crisp(y), FRAME); line(D.x1 - 4, crisp(y), D.x1, crisp(y), FRAME); }
      num(String(k), P.x0 - 5, at, "right");
      if (phone) { if (levels[k]) num(levels[k], D.x1 + 4, at, "left"); }
      else { num(String(k), D.x1 + 5, at, "left"); if (levels[k]) num(levels[k], D.x1 + 15, at, "left"); }
    }
    for (const v of axis.ticks) { const y = yBz(v); line(P.x0, crisp(y), P.x0 + 4, crisp(y), FRAME); num(R.minus(v, 0), P.x0 - 5, hang(y, bz0, foot), "right"); }
    // the names of the rows, and the two sides of B_z
    const name = P.x0 - (phone ? 27 : 30), o = { align: "right", color: INK, size: 11 };
    text("Kp", name, (kp0 + kp1) / 2, o);
    { const far = Math.max(phone ? 13 : 0, Math.min(bzH / 2 - 6, 20)), two = !phone && far >= 18, unit = two ? "GSM" : "(nT)", y = two ? zero - 6 : zero;   // (its frame, GSM, stands in the title where two lines have room; else in the strip's words and in About the data)
      const w = width(unit, phone ? 10 : 11) + (phone ? 2 : 4);
      text(unit, name, y, phone ? { ...o, size: 10 } : o); text("z", name - w, y + 3.5, { ...o, size: 10 }); text("B", name - w - width("z", 10) - 0.5, y, o); if (two) text("(nT)", name, zero + 7, o);
      text("north", name, zero - far - (two ? 1 : 0), { align: "right", size: 10 }); text("south", name, zero + far + (two ? 1 : 0), { align: "right", size: 10 }); }

    // ── the nights at the place asked about ──
    if (q.place) {
      const y = foot + 5;
      text("dark", P.x0 - 5, y + 1, { color: NIGHT, align: "right", size: 10 });
      for (const p of Z.parts) {
        box(p.x0, y, p.x1 - p.x0, 3, "rgba(240,240,250,0.10)");
        let from = null;
        for (let x = p.x0; x <= p.x1 + 1; x++) {
          const dark = x <= p.x1 && A.sunHeight(q.place.lat, q.place.lon, tAt(Z, x)) < A.DARK;
          if (dark && from === null) from = x;
          if (!dark && from !== null) { box(from, y, x - from, 3, NIGHT); from = null; }
        }
      }
    }

    const now = nowX(Z);
    text("UTC", P.x0 - 13, Y.clock, { color: FAINT, align: "right", size: 10 });
    clock(Z, T, Y.clock, text, width);

    // ── the last day's marks, each by its sign, and in words where there is room: the heaviest first, then the shortest names of those left ──
    const list = marks(Z, m.events), words = [];
    const clear = (a, b, no) => !list.some(k => k.no !== no && k.x + 19 > a && k.x - 19 < b) && !words.some(k => k.b + 12 > a && k.a - 12 < b);
    /** A mark's words beside it: at the right, else at the left. They stand nearer to it than to any other mark. */
    const say = (k, s, end) => { const w = width(s, 10.5); for (const a of [k.x + 14, k.x - 14 - w]) if (a >= P.x0 + 2 && a + w <= end && clear(a, a + w, k.no)) { words.push({ a, b: a + w, s, no: k.no }); return true; } return false; };
    const heavy = list.slice().sort((a, b) => (b.e.w || 0) - (a.e.w || 0));
    for (const name of [W.eventShort, E.tag]) for (const k of heavy) if (!words.some(w => w.no === k.no) && name(k.e)) say(k, name(k.e), P.x1 - 4);
    for (const w of words) text(w.s, w.a, MARK_Y + 0.5, { color: INK });
    for (const { x, at, no, e } of list) {
      const y = MARK_Y, on = (q.mark && q.mark.no === no) || q.picked === no || (q.open && q.open === e);
      c.strokeStyle = on ? "rgba(255,255,255,0.9)" : "rgba(240,240,250,0.34)"; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y + MARK_R); c.lineTo(at, kp0 + 4); c.lineTo(at, foot); c.stroke();
      E.draw(c, E.sign(e), E.level(e), x, y, MARK_R, q.color);
      if (on) { c.beginPath(); c.arc(x, y, MARK_R + 1.6, 0, TAU); c.strokeStyle = "#fff"; c.lineWidth = 1.6; c.stroke(); }
    }
    // ── when this page was last looked at ──
    if (isFinite(q.looked) && q.looked > P.a) {
      const x = crisp(xAt(Z, q.looked)), w = width("you looked", 10) / 2;
      line(x, kp0, x, foot, "rgba(240,240,250,0.55)", 1, [3, 3]);
      if (x - w > pastEnd + 14 && x + w < P.x1 && !hidden(x - w, x + w)) { text("you looked", x, head, { align: "center", size: 10 }); if (clear(x - 2, x + 2, 0) && !list.some(k => Math.abs(k.x - x) < 12)) line(x, head + 7, x, kp0, "rgba(240,240,250,0.55)", 1, [3, 3]); }
    }
    // ── the present ──
    line(now, kp0 - 4, now, foot + 4, GREEN, 1.5);
    // ── the time on the globe, or the one under the pointer, and a dot at the value on each row ──
    for (const { x, w, s, on, ms, bx } of flags) {
      const over = words.some(k => x > k.a - 3 && x < k.a + width(k.s) + 3) || list.some(k => Math.abs(k.x - x) < MARK_R + 3);   // (an event's sign or its words: the line begins under them)
      line(x, over ? kp0 - 1 : head + 9, x, foot + 3, on ? "#fff" : "rgba(255,255,255,0.6)", on ? 1.6 : 1);
      c.beginPath(); c.roundRect(bx, head - 9, w, 18, 5); c.fillStyle = on ? "#f0f0fa" : "rgba(38,38,45,0.98)"; c.fill();
      text(s, bx + w / 2, head + 0.5, { color: on ? "#0b0b0e" : INK, align: "center", weight: 600 });
      const k = isFinite(ms) && q.kpAt(ms), d = isFinite(ms) && drawn.find(({ p }) => ms >= p.a && ms <= p.b), bz = d ? d.v[clamp(Math.floor((x - d.p.x0)), 0, d.v.length - 1)] : null;
      for (const y of [k ? yKp(k.kp) : NaN, bz !== null ? yBz(bz) : NaN]) if (isFinite(y)) { c.beginPath(); c.arc(x, y, 3.2, 0, TAU); c.fillStyle = "#fff"; c.fill(); c.strokeStyle = "rgba(5,5,7,0.9)"; c.lineWidth = 1.4; c.stroke(); }
      if (on) { c.beginPath(); c.arc(x, foot + 3, 4.5, 0, TAU); c.fillStyle = "#fff"; c.fill(); }
    }
  }
  /** The line of the clock, its middle at y: the present first, then the days, then the hours, each where it lies on no other. */
  function clock(Z, T, y, text, width) {
    const nowText = `now ${R.hm(Z.t)}`, taken = [];
    const put = (s, x, size, weight, gap = 5) => { const w = width(s, size, weight), at = clamp(x, Z.parts[0].x0 - 8 + w / 2, Z.width - 2 - w / 2), a = at - w / 2, b = at + w / 2; if (Math.abs(at - x) > w / 2 || taken.some(q => a < q[1] + gap && b > q[0] - gap)) return null; taken.push([a, b]); return at; };
    text(nowText, put(nowText, nowX(Z), 10.5, 600), y, { color: GREEN, align: "center", weight: 600 });
    taken[0][0] -= 5; taken[0][1] += 5;
    for (const k of T.filter(k => k.forms).sort((a, b) => a.first - b.first || a.t - b.t)) for (const s of k.forms) { const at = put(s, k.x, 10, 500); if (at !== null) { text(s, at, y, { align: "center", size: 10 }); break; } }
  }
  /** The thin line, on one scale of time; the last day stronger than what is to come. The present in green, the time shown as a white knob with its
   *  flag. q: { m, h, clock, moved, shown, hover } as paint's. */
  function paintLine(c, Z, q) {
    const [P, D] = Z.parts, y = q.h - 25, now = nowX(Z), T = ticks(Z), flagY = y - 18;
    const text = (s, x, at, { color = SOFT, align = "left", size = 10.5, weight = 500 } = {}) => { c.font = `${weight} ${size}px ${FONT}`; c.fillStyle = color; c.textAlign = align; c.textBaseline = "middle"; c.fillText(s, x, at); };
    const width = (s, size = 10.5, weight = 500) => { c.font = `${weight} ${size}px ${FONT}`; return c.measureText(s).width; };
    const line = (x0, y0, x1, y1, color, w = 1) => { c.strokeStyle = color; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }, crisp = (v) => Math.round(v) + 0.5;
    const knob = (x, r, color) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = color; c.fill(); c.strokeStyle = "rgba(5,5,7,0.9)"; c.lineWidth = 2; c.stroke(); };
    line(P.x0, y, P.x1, y, "rgba(226,227,234,0.72)", 3); line(D.x0, y, D.x1, y, "rgba(226,227,234,0.34)", 3);
    for (const k of T) if (k.long) line(crisp(k.x), y + 4, crisp(k.x), y + 7, FRAME);
    clock(Z, T, q.h - 10, text, width);
    line(now, y - 7, now, y + 7, GREEN, 2);
    const flag = (ms, on) => {
      const t = W.lineAt(q.m, ms, q.clock), room = D.x1 + 10 - P.x0 + 10, s = [t.flag, t.short, ...t.less].find(x => width(x, 10.5, 600) + 14 <= Math.min(room, Z.phone ? 190 : room)) || t.less[t.less.length - 1] || t.short, w = width(s, 10.5, 600) + 14, x = xAt(Z, ms), bx = clamp(x - w / 2, P.x0 - 10, D.x1 + 10 - w);
      if (on) knob(x, 6.5, "#fff"); else line(x, y - 6, x, y + 6, "rgba(255,255,255,0.7)", 1.4);
      c.beginPath(); c.roundRect(bx, flagY - 8, w, 17, 5); c.fillStyle = on ? "#f0f0fa" : "rgba(38,38,45,0.98)"; c.fill();
      text(s, bx + w / 2, flagY + 1, { color: on ? "#0b0b0e" : INK, align: "center", weight: 600 });
    };
    if (q.hover !== null) flag(tAt(Z, q.hover), false);
    if (q.moved) flag(q.shown, true); else knob(now, 5.5, GREEN);
  }
  /** The green line stands in the gap between the last day and the wind on its way. */
  const nowX = (Z) => (Z.parts[0].x1 + Z.parts[1].x0) / 2;

  // ───────────────────────── the slider ─────────────────────────
  const HTML = `<button type="button" class="ng-play" aria-label="Play the last day and the forecast" title="Play the last day and the forecast"><svg viewBox="0 0 12 12" aria-hidden="true"><path class="p" d="M3 1.8v8.4L10 6z"/><path class="q" d="M2.6 2h2.4v8H2.6zM7 2h2.4v8H7z"/></svg></button>`
    + `<div class="ng-track" role="slider" tabindex="0" aria-label="Time: the last day, the present and the next three days" aria-valuemin="${-24 * 60}" aria-valuemax="${3 * 24 * 60}" aria-valuenow="0" aria-describedby="ng-about"><canvas aria-hidden="true"></canvas></div><p class="ng-about" id="ng-about"></p>`
    + `<button type="button" class="ng-back" aria-label="Back to now">Back to now</button>`
    + `<button type="button" class="ng-events" aria-haspopup="dialog" aria-expanded="false" title="What do these marks mean?" aria-label="Events: what do these marks mean?">Events<i aria-hidden="true">?</i></button><div class="ng-marks" role="group" aria-label="Events of the last 24 hours, the newest first"></div>`;
  /** How long the thin line plays [ms]: its four days go by as quickly on a phone as on a wide screen, since a storm has to be followed on both. */
  const THIN_PLAY = 22e3;
  function create(host) {
    const el = document.createElement("div");
    el.className = "ng-strip"; el.setAttribute("role", "group"); el.setAttribute("aria-label", "Time"); el.dataset.sceneClear = "";
    el.innerHTML = HTML;
    const [play, track, about, back, events, buttons] = el.children, cv = track.firstChild;
    let Z = null, hover = null, mark = null, picked = null, held = null, pressed = null, finger = null, dragging = false, playing = null, moving = 0, spokeNow = false;

    function draw() {
      if (!cv.clientWidth) return;                             // (another view is in front)
      const big = bigness(cv.clientWidth), w = cv.clientWidth / big, h = cv.clientHeight / big, d = Math.min(root.devicePixelRatio || 1, root.HsoDevice && root.HsoDevice.hand ? 2 : 3) * big;   // (a phone: two pixels a point, as its globe)
      if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
      const c = cv.getContext("2d"), m = host.state(), moved = host.moved(), shown = moved ? host.shown() : m.t;
      c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h);
      const thin = host.thin();
      Z = scale(m.t, m.ahead, w, thin);
      const on = moved && picked ? m.events.indexOf(E.again(m.events, picked)) + 1 : 0, list = thin ? [] : marks(Z, m.events), key = keyed();
      setButtons(list, big);
      { const s = thin && Z.phone ? "Now" : "Back to now"; if (back.textContent !== s) back.textContent = s; }
      if (thin) paintLine(c, Z, { m, h, clock: host.clock, moved, shown, hover: dragging || playing ? null : hover });
      else paint(c, Z, { m, h, picked: on, open: host.opened(), keys: !mark && key > 0, data: host.data(), blocks: host.blocks(), kpAt: host.kpAt, clock: host.clock, color: host.color, place: host.place(), looked: host.looked(), moved, shown, hover: dragging || playing ? null : hover, mark: dragging || playing ? null : mark ? list[mark.no - 1] || null : key ? list[key - 1] || null : null });
      el.classList.toggle("off-now", moved);
      // In words for a screen reader. The present's own minute is not read out again while the slider has the focus.
      if (moved || !spokeNow || document.activeElement !== track) {
        track.setAttribute("aria-valuetext", (thin ? W.lineAt(m, shown, host.clock) : W.stripAt(m, shown, host.kpAt(shown), host.clock)).spoken);
        track.setAttribute("aria-valuenow", String(Math.round((shown - m.t) / MIN)));
      }
      spokeNow = !moved;
      const all = thin ? W.LINE_ABOUT : W.stripAbout(m);
      if (about.textContent !== all) about.textContent = all;
    }

    /** Shows a time. The camera pictures of it are asked for once the strip rests (busy). */
    function go(ms) {
      picked = null;
      clearTimeout(moving);
      moving = setTimeout(() => { moving = 0; host.redraw(); }, 450);
      host.go(ms);
    }
    function home() { stop(); picked = null; host.home(); }
    /** The number of the mark that has the keyboard, or 0. */
    const keyed = () => { const b = document.activeElement; return b && b.parentNode === buttons && b.matches(":focus-visible") ? +b.dataset.no : 0; };
    /** The marks for the keyboard and for a screen reader: a button over each, one stop of the Tab key for all of them. The pointer goes through them to the strip, which tells
     *  a click on a mark from the time being dragged. */
    let stop1 = 1;
    function setButtons(list, big) {
      while (buttons.children.length > list.length) buttons.lastChild.remove();
      while (buttons.children.length < list.length) { const b = document.createElement("button"); b.type = "button"; b.dataset.no = String(buttons.children.length + 1); buttons.append(b); }
      if (stop1 > list.length) stop1 = 1;
      list.forEach(({ e, x, no }, i) => {
        const b = buttons.children[i], says = `${W.eventLine(e).replace(" · ", ", ")}. What it is`, at = `left: ${(x * big).toFixed(1)}px; top: ${(MARK_Y * big + cv.offsetTop).toFixed(1)}px`;
        if (b.getAttribute("aria-label") !== says) b.setAttribute("aria-label", says);
        if (b.dataset.at !== at) { b.dataset.at = at; b.style.cssText = at; }
        b.tabIndex = no === stop1 ? 0 : -1;
      });
      const right = `${((Z.parts[0].x0 - 3) * big).toFixed(1)}px`, top = `${(MARK_Y * big + cv.offsetTop).toFixed(1)}px`;
      if (events.dataset.at !== right + top) { events.dataset.at = right + top; events.style.cssText = `left: ${right}; top: ${top}; font-size: ${10 * big}px`; }
    }
    buttons.addEventListener("click", (e) => { const b = e.target.closest("button"), q = b && host.state().events[b.dataset.no - 1]; if (q) host.open(q); });
    buttons.addEventListener("keydown", (e) => {
      const n = buttons.children.length, no = +e.target.dataset.no, to = { ArrowLeft: no + 1, ArrowDown: no + 1, ArrowRight: no - 1, ArrowUp: no - 1, Home: n, End: 1 }[e.key];   // (the newest is the last at the right)
      if (!to) return;
      e.preventDefault(); stop1 = clamp(to, 1, n); buttons.children[stop1 - 1].focus({ preventScroll: true }); draw();
    });
    for (const k of ["focusin", "focusout"]) buttons.addEventListener(k, () => requestAnimationFrame(draw));
    events.addEventListener("click", () => host.signs(events));

    /** Goes to the time of a line of the last day's list, and says it there. */
    function pick(e) { stop(); go(clamp(e.look ?? e.t, Z.parts[0].a, Z.t)); picked = e; draw(); }
    function stop() {
      if (!playing) return;
      playing = null; play.classList.remove("on"); play.setAttribute("aria-label", "Play the last day and the forecast");
      host.redraw();
    }
    /** Runs over the whole strip at one pace, about 24 seconds, and ends at the present. */
    function start() {
      if (playing) return stop();
      if (!Z) return;
      const me = playing = {}, first = Z.parts[0].x0;
      play.classList.add("on"); play.setAttribute("aria-label", "Pause");
      let x = host.moved() ? xAt(Z, host.shown()) : first, was = performance.now(), on = Z;
      if (x >= last(Z).x1 - 2) x = first;
      const step = (t) => {
        if (playing !== me) return;
        if (Z.thin !== on.thin || Z.width !== on.width) x = xAt(Z, host.shown());   // (another lens, or the window: it runs on from the time it has come to)
        on = Z;
        x += clamp(t - was, 0, 60) * (Z.thin ? (last(Z).x1 - first) / THIN_PLAY : Z.phone ? 0.026 : 0.055); was = t;
        for (let i = 1; i < Z.parts.length; i++) if (x > Z.parts[i - 1].x1 && x < Z.parts[i].x0) x = Z.parts[i].x0;
        if (x >= last(Z).x1) return home();
        go(tAt(Z, x));
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }

    /** The pointer's place on the strip, and the time there; close to the green line it is the present. */
    const pointer = (e) => (e.clientX - track.getBoundingClientRect().left) / bigness(cv.clientWidth);
    const under = (e) => (host.thin() ? null : markAt(Z, host.state().events, pointer(e), (e.clientY - cv.getBoundingClientRect().top) / bigness(cv.clientWidth), e.pointerType === "touch"));
    const timeAt = (x) => (Math.abs(x - nowX(Z)) < (Z.thin ? 5 : 9) ? host.state().t : tAt(Z, x));
    track.addEventListener("pointerdown", (e) => {
      if (e.button || !Z) return;
      e.preventDefault(); track.classList.add("held"); track.setPointerCapture(e.pointerId);
      const q = under(e);
      if (e.pointerType === "touch") { finger = [e.clientX, e.clientY]; pressed = q && q.e; held = pointer(e); return; }   // (a finger decides with its first move, or when it is lifted)
      if (q) { pressed = q.e; held = pointer(e); return; }      // (on a mark: what the event is, unless the pointer is dragged from here)
      take(); go(timeAt(pointer(e)));
    });
    /** The time is dragged from here on. */
    const take = () => { track.focus({ preventScroll: true }); stop(); dragging = true; hover = mark = pressed = null; };
    track.addEventListener("pointermove", (e) => {
      if (!Z) return;
      const x = pointer(e);
      if (finger) {                                             // sideways it takes the time; up or down it moves the sheet the strip lies in on a phone (js/now-globe.js, sheetMoves), and the time stays
        const dx = Math.abs(e.clientX - finger[0]), dy = Math.abs(e.clientY - finger[1]);
        if (Math.hypot(dx, dy) < 7) return;
        finger = null; pressed = null;
        if (dy > dx) return;
        take();
      }
      if (!e.buttons) pressed = null;                           // (a long press ends without a click)
      if (pressed) { if (Math.abs(x - held) < 4) return; take(); }
      if (dragging) return go(timeAt(x));
      hover = e.pointerType === "touch" || x < Z.parts[0].x0 - 8 ? null : x;
      mark = hover === null ? null : under(e); track.classList.toggle("on-mark", !!mark);
      draw();
    });
    const release = () => { if (!dragging) return; dragging = false; if (Math.abs(host.shown() - host.state().t) < 2 * MIN) home(); else { const was = picked; go(host.shown()); picked = was; draw(); } };
    track.addEventListener("pointerup", (e) => { if (finger && !pressed) { take(); go(timeAt(pointer(e))); } finger = null; if (!pressed) release(); });
    // (it opens on the click, not when the finger is lifted: on a phone the part comes up under the finger, and the click would then fall on a button in it)
    track.addEventListener("click", () => { const e = pressed; pressed = null; if (e) { hover = mark = null; host.open(e); } });
    track.addEventListener("pointercancel", () => { finger = pressed = null; release(); });
    track.addEventListener("pointerleave", () => { if (hover !== null) { hover = mark = null; draw(); } });
    const KEYS = { ArrowLeft: -15 * MIN, ArrowDown: -15 * MIN, ArrowRight: 15 * MIN, ArrowUp: 15 * MIN, PageDown: -2 * H, PageUp: 2 * H };
    track.addEventListener("keydown", (e) => {
      track.classList.remove("held");
      const by = KEYS[e.key] && (e.shiftKey && Math.abs(KEYS[e.key]) < H ? Math.sign(KEYS[e.key]) * 3 * H : KEYS[e.key]);
      if (e.key === " " || e.key === "Enter") start();
      else if (/^[1-9]$/.test(e.key) && !host.thin() && !e.metaKey && !e.ctrlKey && !e.altKey && Z && host.state().events[e.key - 1]) pick(host.state().events[e.key - 1]);
      else if (e.key === "Home") home();
      else if (e.key === "End") { const b = host.thin() ? null : (host.data().kpFc || []).slice(-1)[0], t = host.state().t; stop(); go(clamp(b ? b.t + 1.5 * H : t + 3 * DAY, t, t + 3 * DAY)); }   // the last hours of NOAA's forecast; on the thin line its end
      else if (by) {
        const t = host.state().t, to = clamp(host.shown() + by, t - DAY, t + 3 * DAY);
        stop();
        if (Math.abs(to - t) < MIN) home(); else go(to);
      } else return;
      e.preventDefault();
    });
    el.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
    play.addEventListener("click", start); back.addEventListener("click", () => { home(); track.focus({ preventScroll: true }); });
    new ResizeObserver(draw).observe(track);
    return { el, track, draw, stop, home, show: pick, /** The event whose moment is shown, or null. */ get picked() { return host.moved() ? picked : null; }, /** The keyboard on the mark of an event; false where it has none. */ focus(e) { const l = host.state().events, i = l.indexOf(E.again(l, e)); if (i < 0) return false; stop1 = i + 1; draw(); buttons.children[i].focus({ preventScroll: true }); return true; },
      /** The time is being moved: no picture of it is asked for yet. */ busy: () => !!moving || !!playing || dragging, get held() { return !!playing || dragging; }, get height() { return el.clientHeight; } };
  }

  const api = { scale, rows, kpTicks, bzAxis, ticks, xAt, cmeAt, tAt, bars, means, runs, marks, markAt, MARK_Y, nowX, bigness, create };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.NowStrip = api;
})(typeof window !== "undefined" ? window : globalThis);

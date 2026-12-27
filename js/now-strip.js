/* The strip of time under the present's globe (app.html?t=now, js/now-globe.js): the last 24 hours, the wind on its way from L1,
 * and the next three days, side by side, each on a scale of its own.
 *
 *   Row 1  Kp: observed filled, forecast open, in NOAA's colors from G1 (dotted line). The running three hours: what NOAA's estimate
 *          has reached filled, and open up to the last full three hours' value, which holds until then
 *   Row 2  B_z at Earth, its southward part filled; on the right the CMEs that may arrive, each with the day its band allows
 *   Row 3  the nights of the place asked about, where there is one
 *   Marks  the last day's list by its numbers, the last look at this page, the present in green
 *
 * It is a slider: dragged, clicked, played or moved with the keys it sets the time of the globe. Near the present it holds on to it.
 *
 *   NowStrip.create(host) → { el, draw(), stop(), busy(), height }
 *     host.state()  js/now-state.js's m          host.data()    the feeds' answers      host.kpAt(ms)  { kp, what } or null
 *     host.blocks() js/now-rules.js's kpBlocks   host.clock(ms) the reader's own clock, "" where that is UTC
 *     host.shown()  the time the globe shows     host.moved()   it is off the present   host.looked()  the last visit, or NaN
 *     host.place()  the place asked about        host.go(ms)    show that time          host.home()    back to the present
 *     host.redraw() draw the globe again
 *
 * A numbered mark says its line of the list while the pointer is on it, and a click on it goes to that time.
 *
 * The scale and what is drawn on it (scale, xAt, tAt, bars, means, marks) are plain functions, for tools/conditions_check.js.
 */
(function (root) {
  "use strict";
  const R = root.NowRules || require("./now-rules.js"), W = root.NowWords || require("./now-words.js"), A = root.AURORA_NOW || require("./aurora-now.js");
  const MIN = 60e3, H = 3600e3, DAY = 24 * H, TAU = 2 * Math.PI;
  const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, sans-serif';
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const INK = "rgba(232,233,237,0.92)", SOFT = "rgba(205,205,213,0.72)", FAINT = "rgba(205,205,213,0.6)", AMBER = "#ffc44d", GREEN = "#5fd08a", NIGHT = "#9fd0ff";
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ───────────────────────── the scale ─────────────────────────
  /** Three parts on a strip `width` px wide at the present t: { t, width, phone, parts: [past, next, days] }, each part { key, a, b (ms), x0,
   *  x1 (px) }. ahead: how far ahead the wind is measured [ms]; under ten minutes the middle part is the next hour. */
  function scale(t, ahead, width) {
    const phone = width < 700, x0 = phone ? 40 : 62, gap = phone ? 7 : 12, room = width - (phone ? 10 : 18) - x0 - 2 * gap;
    const mid = ahead > 10 * MIN ? ahead : 60 * MIN, w = [phone ? 0.44 : 0.50, phone ? 0.20 : 0.17], at = [t - DAY, t, t + mid, t + 3 * DAY];
    const x1 = x0 + room * w[0], x2 = x1 + gap, x3 = x2 + room * w[1], x4 = x3 + gap;
    return { t, width, phone, parts: [{ key: "past", a: at[0], b: at[1], x0, x1 }, { key: "next", a: at[1], b: at[2], x0: x2, x1: x3 }, { key: "days", a: at[2], b: at[3], x0: x4, x1: x0 + room + 2 * gap }] };
  }
  const inPart = (p, ms) => p.x0 + (ms - p.a) / (p.b - p.a) * (p.x1 - p.x0);
  /** Where a time stands on the strip [px]; a time outside it at its end. */
  function xAt(Z, ms) { const p = Z.parts.find(q => ms <= q.b) || Z.parts[2]; return inPart(p, clamp(ms, p.a, p.b)); }
  /** Where a CME's line stands in the three days [px]; null where its hour is not in them: past, still in the middle part, or later. */
  const cmeAt = (Z, x) => { const p = Z.parts[2]; return x.arrival < p.a || x.arrival > p.b ? null : inPart(p, x.arrival); };
  /** The time at a place on the strip [ms]. */
  function tAt(Z, x) { const p = Z.parts.find(q => x <= q.x1 + 6) || Z.parts[2]; return p.a + clamp((x - p.x0) / (p.x1 - p.x0), 0, 1) * (p.b - p.a); }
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

  /** The numbered marks of the last day's list [{ e, no, at: its time's place, x: its circle's middle [px] }], the newest first: side by side where they crowd. */
  function marks(Z, events) {
    const P = Z.parts[0], a = P.x0 + 8, b = P.x1 - 8, gap = Math.min(17, (b - a) / Math.max(1, events.length - 1));
    let x = b + gap;
    const out = events.map((e, i) => { const at = clamp(xAt(Z, e.t), P.x0 + 1, P.x1 - 1); x = Math.min(at, x - gap); return { e, no: i + 1, at, x }; });
    x = a - gap;
    for (let i = out.length - 1; i >= 0; i--) x = out[i].x = Math.max(out[i].x, x + gap);   // and back from the left edge, where several would lie on one another
    return out;
  }
  /** The middle of the marks' circles [px from the top], and their radius. */
  const MARK_Y = 29, MARK_R = 7.5;
  /** The mark nearest (x, y) within `reach` px, or null. */
  const markAt = (Z, events, x, y, reach = 9) => marks(Z, events).filter(q => Math.hypot(q.x - x, MARK_Y - y) <= reach).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0] || null;

  // ───────────────────────── the drawing ─────────────────────────
  /** Larger letters on a wide screen, to be read across a room. */
  const bigness = (width) => (width > 1650 ? 1.22 : 1);
  /** Everything on the strip. c: a 2-D context in CSS px; Z: the scale; q: { m, data, blocks, kpAt, clock, place, looked, moved, shown, hover (px or null), mark (the one under the pointer, or null) }. */
  function paint(c, Z, q) {
    const { m } = q, [P, N, D] = Z.parts, phone = Z.phone, said = W.strip(m);
    // the rows, top to bottom [px]
    const head = 10, kp0 = MARK_Y - 5, kpH = phone ? 24 : 32, kp1 = kp0 + kpH, bz0 = kp1 + 9, bzH = phone ? 28 : 36, zero = bz0 + bzH / 2, foot = bz0 + bzH, clock = foot + (q.place ? 20 : 15);
    const font = (size, weight = 500) => { c.font = `${weight} ${size}px ${FONT}`; };
    const text = (s, x, y, { color = SOFT, align = "left", size = 10.5, weight = 500 } = {}) => { font(size, weight); c.fillStyle = color; c.textAlign = align; c.textBaseline = "middle"; c.fillText(s, x, y); };
    const width = (s) => { font(10.5); return c.measureText(s).width; };
    /** The first of a text's forms that has room, else its shortest. */
    const fit = (forms, room) => forms.find(s => width(s) <= room) || forms[forms.length - 1];
    const line = (x0, y0, x1, y1, color, w = 1, dash = []) => { c.strokeStyle = color; c.lineWidth = w; c.setLineDash(dash); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.setLineDash([]); };
    const box = (x, y, w, h, color, alpha = 1) => { c.globalAlpha = alpha; c.fillStyle = color; c.fillRect(x, y, w, h); c.globalAlpha = 1; };

    // the flags: the time on the globe, or the one under the pointer. A head they would half cover is left out
    const flagOf = (ms, on) => {
      const said = W.stripAt(m, ms, q.kpAt(ms), q.clock), s = phone ? said.short : said.flag;
      font(10.5, 600);
      const x = xAt(Z, ms), w = c.measureText(s).width + 14, left = P.x0 - (phone ? 2 : 20), right = Z.width - w - (q.moved ? 112 : 4);   // clear of the play button and of the way back to now
      return { x, w, s, on, bx: right > left ? clamp(x - w / 2, left, right) : left };
    };
    const markFlag = ({ e, no, at }) => { const s = `${no}  ${e.text}`; font(10.5, 600); const w = c.measureText(s).width + 14, left = P.x0 - 20; return { x: at, w, s, on: false, bx: clamp(at - w / 2, left, Math.max(left, Z.width - w - (q.moved ? 112 : 4))) }; };
    const flags = [q.moved && flagOf(q.shown, true), q.mark ? markFlag(q.mark) : q.hover !== null && flagOf(tAt(Z, q.hover), false)].filter(Boolean);
    const title = (forms, p) => { const s = fit(forms, p.x1 - p.x0), w = width(s); if (!flags.some(g => g.bx < p.x0 + w + 6 && g.bx + g.w > p.x0 - 6) && !(q.moved && p.x0 + w > Z.width - 112)) text(s, p.x0, head); };
    title(said.past, P); title(said.next, N); title(said.days, D);
    box(N.x0, kp0 - 2, N.x1 - N.x0, foot - kp0 + 4, "rgba(240,240,250,0.055)");   // the wind on its way, a little lighter

    // ── Kp ──
    const yKp = (k) => kp1 - Math.max(1.5, k / 9 * kpH);
    text("Kp", P.x0 - 8, (kp0 + kp1) / 2, { align: "right" });
    for (const b of bars(q.blocks, m.kpHours, q.data.kpFc, m.t)) for (const p of Z.parts) {
      const a = Math.max(b.a, p.a), e = Math.min(b.b, p.b);
      if (!(e > a)) continue;
      const x = inPart(p, a), w = Math.max(1, inPart(p, e) - x - 1.5), y = yKp(b.k), g = R.kpG(b.k), color = g ? q.color(g) : "#cdcdd5", open = g ? 0.20 : 0.12, mid = b.full > 0 ? yKp(b.full) : kp1;
      box(x, y, w, mid - y, color, open);
      box(x, mid, w, kp1 - mid, color, g ? 0.66 : 0.52);
      box(x, y, w, b.observed ? 1.6 : 1.4, color, b.observed || g ? 1 : 0.62);
    }
    const g1 = Math.round(yKp(4.67)) + 0.5;
    for (const p of Z.parts) { box(p.x0, kp1 + 0.5, p.x1 - p.x0, 1, "rgba(240,240,250,0.14)"); line(p.x0, g1, p.x1, g1, "rgba(240,240,250,0.20)", 1, [2, 4]); }
    text("G1", phone ? D.x1 - 1 : D.x1 + 4, phone ? g1 - 7 : g1, { color: FAINT, align: phone ? "right" : "left", size: 9 });
    // where NOAA's forecast ends before the strip does, the strip says so
    const last = (q.data.kpFc || []).reduce((t, b) => Math.max(t, b.t + 3 * H), -Infinity);
    if (last > D.a && last < D.b - 3 * H) { const x = xAt(Z, last) + 5, s = said.end[0]; if (x + width(s) < D.x1) text(s, x, kp1 - 7, { color: FAINT, size: 9.5 }); else line(x - 3, kp1 - 9, x - 3, kp1, "rgba(240,240,250,0.4)"); }
    const top = m.kpNext;
    if (top && R.kpG(top.k)) {                                  // the forecast's highest storm level, by name
      const y = yKp(top.k), over = y - 7 >= kp0 + 1;
      text(`G${R.kpG(top.k)}`, clamp(xAt(Z, top.t + 1.5 * H), D.x0 + 10, D.x1 - 14), over ? y - 7 : y + 9, { color: over ? q.color(R.kpG(top.k)) : "#fff", align: "center", weight: 700 });
    }

    // ── B_z at Earth ──
    text("B", P.x0 - 13, zero, { align: "right" }); text("z", P.x0 - 8, zero + 4, { align: "right", size: 8 });
    const most = Math.max(8, ...m.rows.map(r => (isFinite(r.bz) ? Math.abs(r.bz) : 0))), yBz = (v) => zero - v / (most * 1.06) * bzH / 2;
    if (m.rows.length) {
      if (!phone) text(`${Math.round(most)} nT`, P.x0 - 26, bz0 + 3, { color: "rgba(205,205,213,0.5)", align: "right", size: 9 });
      for (const p of [P, N]) {
        line(p.x0, Math.round(zero) + 0.5, p.x1, Math.round(zero) + 0.5, "rgba(240,240,250,0.24)");
        const v = means(m.rows, p), step = (p.b - p.a) / v.length, X = (i) => p.x0 + i + 0.5;
        for (const run of runs(v, Math.max(3, 10 * MIN / step))) {
          c.beginPath(); c.moveTo(X(run[0][0]), zero);
          for (const [i, bz] of run) c.lineTo(X(i), yBz(Math.min(bz, 0)));
          c.lineTo(X(run[run.length - 1][0]), zero); c.closePath(); c.fillStyle = "rgba(255,196,77,0.34)"; c.fill();
          c.beginPath(); run.forEach(([i, bz], k) => (k ? c.lineTo(X(i), yBz(bz)) : c.moveTo(X(i), yBz(bz))));
          c.strokeStyle = p === N ? "rgba(255,255,255,0.72)" : "rgba(255,255,255,0.95)"; c.lineWidth = 1.2; c.lineJoin = "round"; c.stroke();
        }
      }
      if (said.wind) {                                          // over the line or under it, on the side it leaves free
        const s = fit(said.wind, N.x1 - N.x0 - 8), w = width(s), v = means(m.rows, N).slice(0, Math.ceil(w) + 12).filter(isFinite), y = Math.max(0, ...v) > Math.max(0, ...v.map(b => -b)) ? foot - 5 : bz0 + 5;
        c.strokeStyle = "rgba(14,14,17,0.9)"; c.lineWidth = 3; c.lineJoin = "round"; c.textAlign = "left"; c.textBaseline = "middle"; c.strokeText(s, N.x0 + 6, y); text(s, N.x0 + 6, y, { color: AMBER });
      }
    } else text(fit(said.wind, P.x1 - P.x0), P.x0, zero);

    // ── the CMEs that may arrive: the band of each, a line at its middle ──
    if (m.cmes.length) {
      const a = xAt(Z, Math.max(Math.min(...m.cmes.map(x => x.from)), D.a)), b = xAt(Z, clamp(Math.max(...m.cmes.map(x => x.to)), D.a, D.b));
      // named beside the bands, in the longest form that has room there; else over them, and the lines stop short of the words
      const spot = (s) => (a - 7 - width(s) > D.x0 ? { s, x: a - 7, align: "right" } : b + 7 + width(s) < D.x1 ? { s, x: b + 7, align: "left" } : null);
      const forms = phone ? said.cmes.slice(1) : said.cmes, beside = forms.map(spot).find(Boolean), name = beside || { s: forms[0], x: D.x1, align: "right" };
      const from = beside ? D.x1 : name.x - width(name.s) - 3;
      for (const x of m.cmes.slice(0, 3)) {
        const l = xAt(Z, Math.max(x.from, D.a)), r = Math.max(l + 2, xAt(Z, clamp(x.to, D.a, D.b))), fill = c.createLinearGradient(l, 0, r, 0);
        // a band that goes on past the strip fades out there, so the strip's end is not taken for its own
        const fade = x.to > D.b ? Math.min(1, 34 / (r - l)) : 0;
        fill.addColorStop(0, "rgba(255,196,77,0.18)"); fill.addColorStop(1 - fade, "rgba(255,196,77,0.18)"); fill.addColorStop(1, `rgba(255,196,77,${fade ? 0 : 0.18})`);
        c.fillStyle = fill; c.fillRect(l, bz0 + 2, r - l, bzH - 4);
        const mid = cmeAt(Z, x);
        if (mid === null) continue;
        const at = mid - 0.75;
        if (at < from) box(at, bz0 + 2, 1.5, bzH - 4, AMBER);
        else for (const y of [bz0 + 2, zero + 8]) box(at, y, 1.5, bzH / 2 - 10, AMBER);
      }
      text(name.s, name.x, zero, { color: "#f2f2fa", align: name.align });
    } else text(fit(said.cmes, D.x1 - D.x0), D.x0, zero, { color: FAINT });

    // ── the nights at the place asked about ──
    if (q.place) {
      const y = foot + 4;
      text("dark", P.x0 - 7, y + 1, { color: NIGHT, align: "right", size: 9.5 });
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

    // ── the clock ──
    text("UTC", P.x0 - 8, clock, { color: FAINT, align: "right", size: 9.5 });
    const tick = (ms, s, long) => { const x = Math.round(xAt(Z, ms)); box(x, foot + (q.place ? 9 : 2), 1, long ? 5 : 3, "rgba(240,240,250,0.35)"); if (s) text(s, x + 0.5, clock, { align: "center", size: 10 }); };
    const hours = (phone ? 6 : 3) * H;
    for (let t = Math.ceil(P.a / hours) * hours; t < P.b - 40 * MIN; t += hours) {
      const x = xAt(Z, t), h = new Date(t).getUTCHours();
      if (x > P.x0 + 14 && x < P.x1 - 46) tick(t, h ? String(h).padStart(2, "0") : R.day(t), !h);
    }
    const minutes = (N.b - N.a > 80 * MIN || phone ? 30 : 20) * MIN;
    for (let t = Math.ceil(N.a / minutes) * minutes; t < N.b; t += minutes) { const x = xAt(Z, t); if (x > N.x0 + 48 && x < N.x1 - 12) tick(t, R.hm(t)); }
    for (let t = Math.ceil(D.a / DAY) * DAY; t < D.b; t += DAY) {
      tick(t, "", true);
      const noon = t + 12 * H, name = DOW[new Date(t).getUTCDay()];
      if (noon < D.b && xAt(Z, noon) < D.x1 - 14) text(phone ? name : `${name} ${R.day(t)}`, xAt(Z, noon), clock, { align: "center", size: 10 });
    }

    // ── the last day's marks, by the numbers of its list ──
    for (const { x, at, no } of marks(Z, m.events)) {
      const y = MARK_Y, on = q.mark && q.mark.no === no;
      c.strokeStyle = "rgba(240,240,250,0.26)"; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y + 7); c.lineTo(at, y + 14); c.lineTo(at, foot); c.stroke();
      c.beginPath(); c.arc(x, y, on ? MARK_R + 1.5 : MARK_R, 0, TAU); c.fillStyle = on ? "#fff" : "#e8e9ed"; c.fill(); c.strokeStyle = "rgba(0,0,0,0.7)"; c.lineWidth = 1.5; c.stroke();
      text(String(no), x, y + 0.5, { color: "#111114", align: "center", size: 9.5, weight: 700 });
    }
    // ── when this page was last looked at ──
    if (isFinite(q.looked) && q.looked > P.a) {
      const x = Math.round(xAt(Z, q.looked)) + 0.5;
      line(x, kp0 - 6, x, foot, "rgba(240,240,250,0.55)", 1, [3, 3]);
      if (x > P.x0 + 108 && x + 30 < P.x1 && !flags.some(g => g.bx < x + 32 && g.bx + g.w > x - 32)) text("you looked", x, head, { align: "center", size: 10 });
    }
    // ── the present ──
    const now = nowX(Z);
    line(now, kp0 - 5, now, foot + 3, GREEN, 1.5);
    text(`now ${R.hm(Z.t)}`, now, clock, { color: GREEN, align: "center", weight: 600 });
    // ── the time on the globe, or the one under the pointer ──
    for (const { x, w, s, on, bx } of flags) {
      line(x, kp0 - 6, x, foot + 3, on ? "#fff" : "rgba(255,255,255,0.5)", on ? 1.6 : 1);
      c.beginPath(); c.roundRect(bx, head - 9, w, 18, 5); c.fillStyle = on ? "#f0f0fa" : "rgba(30,30,36,0.97)"; c.fill();
      text(s, bx + w / 2, head + 0.5, { color: on ? "#0b0b0e" : INK, align: "center", weight: 600 });
      if (on) { c.beginPath(); c.arc(x, foot + 3, 4.5, 0, TAU); c.fillStyle = "#fff"; c.fill(); }
    }
  }
  /** The green line stands in the gap between the last day and the wind on its way. */
  const nowX = (Z) => (Z.parts[0].x1 + Z.parts[1].x0) / 2;

  // ───────────────────────── the slider ─────────────────────────
  const HTML = `<button type="button" class="ng-play" aria-label="Play the last day and the forecast" title="Play the last day and the forecast"><svg viewBox="0 0 12 12" aria-hidden="true"><path class="p" d="M3 1.8v8.4L10 6z"/><path class="q" d="M2.6 2h2.4v8H2.6zM7 2h2.4v8H7z"/></svg></button>`
    + `<div class="ng-track" role="slider" tabindex="0" aria-label="Time: the last day, the present and the next three days" aria-valuemin="${-24 * 60}" aria-valuemax="${3 * 24 * 60}" aria-valuenow="0"><canvas aria-hidden="true"></canvas></div>`
    + `<button type="button" class="ng-back">Back to now</button>`;
  function create(host) {
    const el = document.createElement("div");
    el.className = "ng-strip"; el.setAttribute("role", "group"); el.setAttribute("aria-label", "Time"); el.dataset.sceneClear = "";
    el.innerHTML = HTML;
    const [play, track, back] = el.children, cv = track.firstChild;
    let Z = null, hover = null, mark = null, held = null, dragging = false, playing = null, moving = 0, spokeNow = false;

    function draw() {
      if (!cv.clientWidth) return;                             // (another view is in front)
      const big = bigness(cv.clientWidth), w = cv.clientWidth / big, h = cv.clientHeight / big, d = Math.min(root.devicePixelRatio || 1, 3) * big;
      if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
      const c = cv.getContext("2d"), m = host.state(), moved = host.moved(), shown = moved ? host.shown() : m.t;
      c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h);
      Z = scale(m.t, m.ahead, w);
      paint(c, Z, { m, data: host.data(), blocks: host.blocks(), kpAt: host.kpAt, clock: host.clock, color: host.color, place: host.place(), looked: host.looked(), moved, shown, hover: dragging || playing ? null : hover, mark: dragging || playing || !mark ? null : marks(Z, m.events)[mark.no - 1] || null });
      el.classList.toggle("off-now", moved);
      // In words for a screen reader. The present's own minute is not read out again while the slider has the focus.
      if (moved || !spokeNow || document.activeElement !== track) {
        track.setAttribute("aria-valuetext", W.stripAt(m, shown, host.kpAt(shown), host.clock).spoken);
        track.setAttribute("aria-valuenow", String(Math.round((shown - m.t) / MIN)));
      }
      spokeNow = !moved;
    }

    /** Shows a time. The camera pictures of it are asked for once the strip rests (busy). */
    function go(ms) {
      clearTimeout(moving);
      moving = setTimeout(() => { moving = 0; host.redraw(); }, 450);
      host.go(ms);
    }
    function home() { stop(); host.home(); }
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
      let x = host.moved() ? xAt(Z, host.shown()) : first, was = performance.now();
      if (x >= Z.parts[2].x1 - 2) x = first;
      const step = (t) => {
        if (playing !== me) return;
        x += clamp(t - was, 0, 60) * (Z.phone ? 0.026 : 0.055); was = t;
        for (const i of [0, 1]) if (x > Z.parts[i].x1 && x < Z.parts[i + 1].x0) x = Z.parts[i + 1].x0;
        if (x >= Z.parts[2].x1) return home();
        go(tAt(Z, x));
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }

    /** The pointer's place on the strip, and the time there; close to the green line it is the present. */
    const pointer = (e) => (e.clientX - track.getBoundingClientRect().left) / bigness(cv.clientWidth);
    const under = (e) => markAt(Z, host.state().events, pointer(e), (e.clientY - cv.getBoundingClientRect().top) / bigness(cv.clientWidth), e.pointerType === "touch" ? 13 : 9);
    const timeAt = (x) => (Math.abs(x - nowX(Z)) < 9 ? host.state().t : tAt(Z, x));
    track.addEventListener("pointerdown", (e) => {
      if (e.button || !Z) return;
      e.preventDefault(); track.classList.add("held"); track.focus({ preventScroll: true });
      stop(); dragging = true; hover = null; mark = null; track.setPointerCapture(e.pointerId);
      const q = under(e); held = q ? pointer(e) : null;         // (on a mark: its own time, until the pointer is dragged)
      go(q ? clamp(q.e.look ?? q.e.t, Z.parts[0].a, Z.t) : timeAt(pointer(e)));
    });
    track.addEventListener("pointermove", (e) => {
      if (!Z) return;
      const x = pointer(e);
      if (dragging) { if (held !== null && Math.abs(x - held) < 4) return; held = null; return go(timeAt(x)); }
      hover = e.pointerType === "touch" || x < Z.parts[0].x0 - 8 ? null : x;
      mark = hover === null ? null : under(e); track.classList.toggle("on-mark", !!mark);
      draw();
    });
    const release = () => { if (!dragging) return; dragging = false; if (Math.abs(host.shown() - host.state().t) < 2 * MIN) home(); else go(host.shown()); };
    track.addEventListener("pointerup", release); track.addEventListener("pointercancel", release);
    track.addEventListener("pointerleave", () => { if (hover !== null) { hover = mark = null; draw(); } });
    const KEYS = { ArrowLeft: -15 * MIN, ArrowDown: -15 * MIN, ArrowRight: 15 * MIN, ArrowUp: 15 * MIN, PageDown: -2 * H, PageUp: 2 * H };
    track.addEventListener("keydown", (e) => {
      track.classList.remove("held");
      const by = KEYS[e.key] && (e.shiftKey && Math.abs(KEYS[e.key]) < H ? Math.sign(KEYS[e.key]) * 3 * H : KEYS[e.key]);
      if (e.key === " " || e.key === "Enter") start();
      else if (e.key === "Home") home();
      else if (e.key === "End") { const b = (host.data().kpFc || []).slice(-1)[0], t = host.state().t; stop(); go(clamp(b ? b.t + 1.5 * H : t + 3 * DAY, t, t + 3 * DAY)); }   // the last hours of NOAA's forecast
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
    return { el, draw, stop, /** The time is being moved: no picture of it is asked for yet. */ busy: () => !!moving || !!playing || dragging, get held() { return !!playing || dragging; }, get height() { return el.clientHeight; } };
  }

  const api = { scale, xAt, cmeAt, tAt, bars, means, runs, marks, markAt, MARK_Y, nowX, bigness, create };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.NowStrip = api;
})(typeof window !== "undefined" ? window : globalThis);

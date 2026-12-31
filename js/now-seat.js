/* Where the card of a place stands on the present's globe (app.html?t=now, js/now-globe.js), and the thin line that joins it to the place's mark.
 *
 * Beside its mark. A card that nobody has moved hangs at one side of the mark and goes along with it. It keeps that side: while the globe turns it slides along the edges of its room, and only once the
 * globe rests is another side looked for, if that is clearly better, and the card glides there. When the place turns behind the Earth the card stays where it was.
 *
 * Moved. The reader drags it by its top, with a mouse, a finger or a pen, or moves it with the arrow keys while its grip has the keyboard. From then on it stays where it was put, for the next place too, until
 * it is closed or put back (a double-click on its top; Home or Enter on the grip). It never leaves the window: in a smaller one it is moved in, and goes back out with it.
 *
 * The line runs from the mark's head to the nearest point of the card's edge, a small dot at each end, over the globe and under everything else, and takes no click. Where the place is behind the Earth the line ends at the
 * limb on the side where the place is, and fades as it turns farther away.
 *
 *   NowSeat.create(host) → { waits(p, q, seen): the card is not to be shown yet, frame(p, q, seen, V): once a frame of the globe, close(), back(), moved, side: the side of its mark where the card stands, "left" or "right" }
 *     host.body, host.card, host.grip     the page's box, the card, and the button for the keyboard
 *     host.tops                           what the card is dragged by
 *     host.sheet()                        a narrow screen: the card is a sheet at the foot, not moved and without a line
 *     host.calm()                         the reader asked for less motion
 *     host.room(left, w)                  { head, foot, edge, column }: between which heights a card at `left` may hang beside its mark, the left edge of its room, and how far the lines at the left reach [px in the body]
 *     host.tall()                         the height that shows its short part whole
 *     host.cost(box, V)                   how much of what matters a card there would hide
 *     host.redraw()                       draws the globe again
 *
 * Pure parts are exported for tools/now_seat_check.js.
 */
(function (root) {
  "use strict";
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), GAP = 22, EDGE = 6, HEAD = 11.6, REST = 300, GLIDE = 260, STEP = 12, FAR = 60;
  /** The point of a box [x, y, w, h] that is nearest to (x, y), or null where that lies in it. */
  const nearest = ([x, y, w, h], [px, py]) => { const a = clamp(px, x, x + w), b = clamp(py, y, y + h); return a === px && b === py ? null : [a, b]; };
  /** Where the line ends for a place that stands at q = [x, y, depth: 1 facing the reader, below 0 behind the Earth] on a globe of radius r about e: { at, alpha, seen }. */
  function end(q, e, r) {
    if (q[2] > 0.02) return { at: [q[0], q[1] - HEAD], alpha: 1, seen: true };
    const dx = q[0] - e[0], dy = q[1] - e[1], d = Math.hypot(dx, dy) || 1;
    return { at: [e[0] + dx / d * r, e[1] + dy / d * r], alpha: clamp(0.85 + q[2] / 0.4, 0, 0.85), seen: false };
  }
  /** A corner moved so that a card of w × h stays in a window of W × H. */
  const inside = ([x, y], w, h, W, H) => [clamp(x, EDGE, Math.max(EDGE, W - EDGE - w)), clamp(y, EDGE, Math.max(EDGE, H - EDGE - h))];

  const SVG = `<svg class="ng-link" aria-hidden="true"><g><path class="u"/><path class="l"/><circle class="a" r="2.7"/><circle class="b" r="1.5"/></g></svg>`;

  function create(host) {
    const { body, card, grip } = host;
    body.insertAdjacentHTML("beforeend", SVG);
    const link = body.querySelector(".ng-link"), g = link.firstChild, [under, line, dotCard, dotMark] = g.children;
    let wish = null;                                           // the corner where the reader put it [px in the body], or null: beside its mark
    let hung = { place: null, side: "right", seen: false };    // the place it stands for, the side of the mark, whether that was in sight since
    let at = null, last = null, was = "", still = 0, gliding = 0, held = false, turning = false, rested = false, came = null;
    const size = () => [card.offsetWidth, card.offsetHeight];

    // ───────────────────────── the line ─────────────────────────
    function draw() {
      const x = last, on = !!x && !!at && !card.hidden && !host.sheet(), [w, h] = on ? size() : [0, 0], t = on ? end(x.q, x.V.e, x.V.r) : null, p = t && t.alpha > 0.01 ? nearest([at[0], at[1], w, h], t.at) : null;
      const d = p ? Math.hypot(p[0] - t.at[0], p[1] - t.at[1]) : 0, off = t && t.seen ? 7.4 : 0;
      link.style.display = p && d > off + 4 ? "block" : "none";
      if (!p || d <= off + 4) return;
      const u = [(p[0] - t.at[0]) / d, (p[1] - t.at[1]) / d], a = [t.at[0] + u[0] * off, t.at[1] + u[1] * off], b = [p[0] - u[0] * 2.4, p[1] - u[1] * 2.4], n = (v) => v.toFixed(1), path = `M${n(a[0])} ${n(a[1])}L${n(b[0])} ${n(b[1])}`;
      under.setAttribute("d", path); line.setAttribute("d", path);
      dotCard.setAttribute("cx", n(b[0])); dotCard.setAttribute("cy", n(b[1]));
      dotMark.setAttribute("cx", n(t.at[0])); dotMark.setAttribute("cy", n(t.at[1])); dotMark.style.display = t.seen ? "" : "none";
      g.setAttribute("opacity", t.alpha.toFixed(2));
    }
    function put(xy) {
      at = xy;
      card.style.left = `${Math.round(xy[0])}px`; card.style.top = `${Math.round(xy[1])}px`;
      draw();
    }
    /** To a new place in a quarter of a second, or at once. */
    function go(xy, smooth) {
      cancelAnimationFrame(gliding); gliding = 0;
      if (!smooth || !at || host.calm() || Math.hypot(xy[0] - at[0], xy[1] - at[1]) < 2) return put(xy);
      const from = at, t0 = performance.now(), step = () => {
        const u = Math.min(1, (performance.now() - t0) / GLIDE), k = 1 - (1 - u) ** 3;
        gliding = u < 1 ? requestAnimationFrame(step) : 0;
        put([from[0] + (xy[0] - from[0]) * k, from[1] + (xy[1] - from[1]) * k]);
        if (u >= 1) host.redraw();                             // (the names on the globe keep off it)
      };
      gliding = requestAnimationFrame(step);
    }

    // ───────────────────────── beside its mark ─────────────────────────
    /** The seat at one side of the mark, slid into the room there is: { name, left, top, h, whole: nothing had to give }. */
    function seat(name, q, V) {
      const [w, h] = size(), x0 = name === "right" ? q[0] + GAP : name === "left" ? q[0] - GAP - w : q[0] - w / 2, y0 = name === "below" ? q[1] + 26 : name === "above" ? q[1] - 34 - h : q[1] - 26;
      const left = Math.round(clamp(x0, host.room(0, w).edge, Math.max(host.room(0, w).edge, V.W - 10 - w))), { head, foot } = host.room(left, w), top = Math.round(Math.max(head, Math.min(y0, foot - h)));
      return { name, left, top, head, foot, covers: q[0] > left - 8 && q[0] < left + w + 8 && q[1] > top - 4 && q[1] - 17 < top + h + 4, whole: Math.abs(left - x0) < 1 && (name === "right" || name === "left" || Math.abs(top - y0) < 1) };
    }
    function choose(q, V, keep) {
      const [w, h] = size(), seats = ["right", "left", "below", "above"].map((name, i) => { const s = seat(name, q, V); return { ...s, cost: i * 0.3 + (s.covers ? 60 : 0) + (s.whole ? 0 : 5) + clamp((host.tall() - s.foot + s.head) / 5, 0, 12) + host.cost([s.left, s.top, w, Math.min(h, s.foot - s.head)], V) }; });
      const best = seats.slice().sort((a, b) => a.cost - b.cost)[0], own = keep && seats.find(s => s.name === hung.side);
      return own && !own.covers && own.cost < best.cost + 1.5 ? own : best;
    }
    const scheduled = () => { clearTimeout(still); still = setTimeout(rest, REST); };
    const take = (s, smooth) => { hung.side = s.name; card.style.maxHeight = `${Math.max(s.foot - s.head, 120)}px`; go([s.left, s.top], smooth); };
    /** A moment after the globe has come to rest. */
    function rest() {
      still = 0; turning = false;
      if (card.hidden) { rested = true; host.redraw(); return; }
      if (!last || held || wish || host.sheet()) return;
      if (last.seen) { const to = choose(last.q, last.V, true), away = to.name !== hung.side || !at || Math.hypot(to.left - at[0], to.top - at[1]) > 2; take(to, true); if (away) host.redraw(); }
    }
    /** A place that is chosen while it lies behind the Earth: the globe turns to it, and its card comes with it into sight. Where the globe does not turn it comes a moment later. */
    function waits(p, q, seen) {
      if (seen || wish || at || host.sheet()) { came = null; return false; }
      const goes = !came || came.p !== p || Math.abs(came.q[0] - q[0]) > 0.4 || Math.abs(came.q[1] - q[1]) > 0.4;
      came = { p, q };
      if (goes) { rested = false; clearTimeout(still); still = setTimeout(rest, REST); }
      return !rested;
    }
    /** Once a frame of the globe. p: the place; q: where it stands on the figure; seen: on the side of the globe in front. */
    function frame(p, q, seen, V) {
      last = { q, seen, V };
      const w = card.offsetWidth, room = host.room(0, w), box = `${V.W}|${V.H}|${w}|${room.edge}`, is = `${box}|${room.column}`, fresh = hung.place !== p, before = hung.q, other = !!at && !was.startsWith(`${box}|`);
      if (host.sheet()) { letGo(); hung = { place: p, side: "right", seen }; card.style.left = card.style.top = card.style.maxHeight = ""; at = null; draw(); return; }
      const goes = !!before && (Math.abs(before[0] - q[0]) > 0.4 || Math.abs(before[1] - q[1]) > 0.4 || (before[2] > 0.02) !== seen);
      if (fresh) hung = { place: p, side: hung.side, seen: false };
      hung.q = q;
      if (goes || fresh || is !== was) scheduled();
      if (goes) turning = true;
      const changed = is !== was; was = is;
      if (wish) {                                              // where the reader put it
        card.style.maxHeight = `${V.H - 2 * EDGE}px`;
        if (!held && !gliding) put(inside(wish, w, card.offsetHeight, V.W, V.H));
        else draw();
        return;
      }
      if (!seen) { if (!at) take(choose([clamp(q[0], 0, V.W), clamp(q[1], 0, V.H), 0], V, false)); draw(); return; }   // behind the Earth: it stays
      if (gliding) { draw(); return; }
      const follows = hung.seen;                               // (come back from behind the Earth it waits for the globe to rest, and glides to its mark)
      if (fresh || !at || (changed && !turning)) { take(choose(q, V, !fresh), !other); hung.seen = true; return; }
      if (!follows && turning) { draw(); return; }
      hung.seen = true;
      // where its room changes at once (it comes over the cards at the right) it goes there by and by; what is left when the globe rests, it glides
      const s = seat(hung.side, q, V), d = Math.hypot(s.left - at[0], s.top - at[1]), most = (before ? Math.hypot(q[0] - before[0], q[1] - before[1]) : 0) + 9;
      if (d <= most || !turning) { take(s); return; }
      card.style.maxHeight = `${Math.max(s.foot - s.head, 120)}px`; put([at[0] + (s.left - at[0]) * most / d, at[1] + (s.top - at[1]) * most / d]);
    }

    // ───────────────────────── moved by the reader ─────────────────────────
    /** The corner as it is wished for, kept in the window. */
    const wished = (xy) => { const [w, h] = size(), W = body.clientWidth, H = body.clientHeight; return inside(xy, w, h, W, H); };
    const mark = () => { card.classList.toggle("moved", !!wish); if (host.changed) host.changed(!!wish); };
    /** Back beside its mark. */
    function back() {
      if (!wish) return;
      wish = null; mark();
      if (!last || host.sheet()) return;
      if (last.seen) { hung.seen = true; take(choose(last.q, last.V, false), true); } else go(at, false);
      host.redraw();
    }
    let letGo = () => {};                                      // ends a drag that is on: the card goes (Esc), becomes a sheet, or another view comes in front
    let tap = { t: -Infinity, x: 0, y: 0 };                     // the last press that did not move it: two in a short time put it back
    for (const top of host.tops) top.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !e.isPrimary || host.sheet() || !at || e.target.closest("a, .ng-off")) return;
      const x0 = e.clientX, y0 = e.clientY, from = at, far = e.pointerType === "mouse" ? 4 : 8;
      let on = false;
      const move = (m) => {
        const dx = m.clientX - x0, dy = m.clientY - y0;
        if (!on && Math.hypot(dx, dy) < far) return;
        if (!on) { on = held = true; cancelAnimationFrame(gliding); gliding = 0; card.classList.add("held"); }
        wish = wished([from[0] + dx, from[1] + dy]);
        put(wish);
      };
      const EV = [["pointermove", (m) => move(m)], ["pointerup", (m) => up(m)], ["pointercancel", (m) => up(m)], ["lostpointercapture", (m) => up(m)]];
      const off = letGo = () => { for (const [k, f] of EV) top.removeEventListener(k, f); if (top.hasPointerCapture(e.pointerId)) top.releasePointerCapture(e.pointerId); card.classList.remove("held"); held = false; letGo = () => {}; if (on) mark(); };
      const up = (m) => {
        off();
        if (on) { host.redraw(); return; }
        if (m.type !== "pointerup") return;
        const now = performance.now();
        if (now - tap.t < 420 && Math.hypot(m.clientX - tap.x, m.clientY - tap.y) < 12) { tap.t = -Infinity; back(); } else tap = { t: now, x: m.clientX, y: m.clientY };
      };
      top.setPointerCapture(e.pointerId);
      for (const [k, f] of EV) top.addEventListener(k, f);
    });
    grip.addEventListener("keydown", (e) => {
      const to = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (e.altKey || e.ctrlKey || e.metaKey || host.sheet() || !at) return;
      if (to) { const k = e.shiftKey ? FAR : STEP; wish = wished([at[0] + to[0] * k, at[1] + to[1] * k]); cancelAnimationFrame(gliding); gliding = 0; put(wish); mark(); clearTimeout(still); still = setTimeout(() => { still = 0; host.redraw(); }, REST); }
      else if (e.key === "Home" || e.key === "Enter" || e.key === "Backspace") back();
      else return;
      e.preventDefault(); e.stopPropagation();
    });

    // its height changes with what stands in it
    new ResizeObserver(() => requestAnimationFrame(() => { if (last && at && !card.hidden && !held && !gliding) frame(hung.place, last.q, last.seen, last.V); })).observe(card);
    return {
      frame, waits, back,
      /** The card is closed: the next one stands beside its mark again. */
      close() { letGo(); wish = null; at = last = null; hung = { place: null, side: "right", seen: false }; clearTimeout(still); still = 0; cancelAnimationFrame(gliding); gliding = 0; mark(); draw(); },
      /** Another view is in front: neither card nor line. */
      away() { letGo(); cancelAnimationFrame(gliding); gliding = 0; link.style.display = "none"; },
      get moved() { return !!wish; }, get wish() { return wish; }, set wish(v) { wish = v; mark(); },
      /** The side of its mark where it stands, for the place's name to take the other. */
      get side() { return wish && at && last ? (at[0] + card.offsetWidth / 2 < last.q[0] ? "left" : "right") : hung.side === "left" ? "left" : hung.side === "right" ? "right" : "none"; },
    };
  }
  const api = { create, nearest, end, inside, HEAD };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.NowSeat = api;
})(typeof window !== "undefined" ? window : globalThis);

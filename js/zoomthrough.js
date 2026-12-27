/* Zooming through to the next view of the HSO screen: the rules, with no drawing and no page (tools/zoom_check.js tries them).
 * js/zoomview.js asks here what a zoom step does at the end of a view's range, and makes the change.
 *
 * The views from the inside out: LEO, Magnetosphere, Moon, L1, Sun, Interstellar; Mercury, Mars and Jupiter hang off the
 * Sun view. Magnetosphere, Moon and L1 are one drawing under three framings, so zooming runs through them and only the
 * view's name changes. Every other step is a change of scene, and takes a push:
 *   - the zoom stops at the end of the view's range, and a line under the view buttons names what comes next;
 *   - PUSH more zoom in the same direction goes on. (ln, as every zoom here: 0.44 is 1.55×, 220 px of scrolling, two presses of a key);
 *   - a zoom that ran into the end counts only after PAUSE ms there, so that the stop is seen before it is passed, and a scroll never while
 *     it slows down, as a trackpad does once the fingers have left it. So one flick goes to the end of a view and stays there, and fingers
 *     that go on go through;
 *   - the same for a gesture that begins within SEEN ms of the arrival: who wants the whole of a view flicks, spins the wheel or pinches
 *     again and again until it is there, and nobody stops within 0.4 s of it;
 *   - one gesture makes one change. What is left of it is dropped, until the fingers rest or push again;
 *   - what was pushed is forgotten after FORGET ms.
 *
 * Time here is the time of the EVENTS (eventTime), not the time the page gets round to them. Browsers join the scroll events
 * that come while the page draws, and hand over a whole stretch at once after it has stood still. By the clock of the page such a scroll
 * looks like a rest and then a leap, and one flick in thirty went a view too far when a page stood still for 0.3 s. By the events' own
 * times there is no gap: Safari, Chrome and Firefox all stamp a joined event with the time of its last part. So a step of the
 * scroll covers the time since the step before it, evenly, and the rules go by the speed over WIN ms, never by the size of a step.
 *
 * Zooming in where nothing is ends before the figure is empty (deepest). Right after a zoom out of a body's view, with the pointer where it was, zooming
 * in goes back to that body, wherever the wider view has it (stays): the two views do not have it at the same place on the screen.
 *
 * The next view opens at the scale on screen, with the body it is about where it was, and glides from there to its own
 * framing (path): the scale, the body's place and the camera's turn together. The view left is drawn under it, at the same
 * scale, until the inner of the two is large enough to read (inward) or too small to (outward).
 */
(function (root) {
  "use strict";
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  // the view that zooming out leads to; what zooming in leads to depends on what is under the pointer (zoomview.js aim)
  const OUT = { leo: "mag", mag: "moon", moon: "l1", l1: "sun", sun: "interstellar", mercury: "sun", mars: "sun", jupiter: "sun" };
  const NEAR = ["mag", "moon", "l1"];                       // one drawing, from the inside out
  const NAME = { leo: "LEO", mag: "Magnetosphere", moon: "Moon", l1: "L1", sun: "Sun", interstellar: "Interstellar", mercury: "Mercury", mars: "Mars", jupiter: "Jupiter" };

  const PX = 0.002, KEY = Math.log(1.25);                   // ln of zoom for a px of scrolling, and for a press of + or −
  const PUSH = 0.44, FORGET = 900;                          // the push that goes through to the next view (ln), and how long it is kept (ms)
  const PAUSE = 600, SEEN = 450;                            // ms at the end of a view before what goes on counts; how soon after the arrival a gesture is still part of coming there
  // ms without a step that end a gesture. (Where the page is told of its beginning, it ends only with the next one.)
  const QUIET = { wheel: 180, notch: 250, pinch: 400, trackpad: Infinity, touch: Infinity, key: Infinity };
  const WIN = 150, FRAME = 1000 / 60;                       // ms the speed is taken over; what the first step of a gesture covers
  const FALLS = [[200, 0.85], [400, 0.78]];                 // it slows down when it is under 0.85 of what it was 200 ms before, or 0.78 of 400 ms before
  const SAME = 4;                                           // ms: events this near together are of one moment (Safari hands over the first of what has waited, then the rest joined)
  const ASFAST = 0.3;                                       // a step after a longer gap belongs to the scroll when it makes up for the gap: at least this much of the speed before
  const RISE = 2.5, RISE_MIN = 0.0002, LAST = 60;           // the fingers are back when it is 2.5× the slowest since the change (and 0.1 px a ms more) for 60 ms
  const BARE = { mag: 4, moon: 2, l1: 2, sun: 4 };          // × a view's own framing: as far as one can zoom in on an empty place in any case (the Moon and L1 views have the most of it)
  const REACH = { mouse: 16, touch: 34 };                   // px: how near a small body the pointer has to be (the app's click target; a pinch's middle is less sure)

  /** When an event happened (ms on performance.now()'s clock). `now`: when the page got it, taken if the event does not say. */
  function eventTime(e, now) {
    const t = e.timeStamp;
    return t > 0 && t <= now + 1 && now - t < 10e3 ? t : now;
  }

  /** What a wheel event asks for: { kind, ln }, + in. Browsers send a trackpad's scroll in px; a pinch as a wheel event with ctrlKey
   *  (100 px: 2.7×); a mouse wheel's notches as three lines (Firefox) or as 50 to 120 px each, 120 to a notch in wheelDelta. The notches
   *  do not coast, and with the Ctrl key held down they are no pinch: read as one, a notch would be a zoom of 3.3×. */
  function reading(e) {
    const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY, w = Math.abs(e.wheelDeltaY || 0);
    const notch = !!e.deltaMode || (w >= 120 && w % 120 === 0 && Math.abs(px) >= 40 && w / Math.abs(px) < 2.9);   // (a trackpad's wheelDelta is 3 to a px)
    if (notch) return { kind: "notch", ln: -px * PX };
    return e.ctrlKey ? { kind: "pinch", ln: -px * 0.01 } : { kind: "wheel", ln: -px * (e.metaKey ? 0.01 : PX) };
  }

  /** What each zoom step does. One per figure; it keeps the gesture's history. */
  function gate() {
    let last = -1e9, dir = 0, kind = "", to = null, anew = true;        // the step before
    let push = 0, pushT = -1e9;                                         // ln pushed past the end, and when
    let end = -1e9;                                                     // when the zoom last ran into an end
    /** The gesture going on: from when on it counts as a push (`from`); whether it has made its change (`lock`), when, and since then the slowest it has been and since when it has
     *  been faster again, and its speed when last asked; its slowest since it ran into the end; a scroll's last steps, [ms it began, ms it ended, ln]. */
    let g = { from: 0, lock: false, lockT: 0, low: Infinity, up: null, v: Infinity, least: Infinity, steps: [] };
    let gap = null;                                                     // a scroll's gesture before a rest that may have been none: { g, last, ln }
    /** The scroll's speed (ln per ms) over the WIN ms up to `t`; null where it had not begun by then. */
    function speed(t) {
      const a = t - WIN;
      let sum = 0;
      if (!g.steps.length || a < g.steps[0][0] - 1) return null;
      for (const [t0, t1, ln] of g.steps) if (t1 > a && t0 < t) sum += ln * (t1 > t0 ? (Math.min(t, t1) - Math.max(a, t0)) / (t1 - t0) : 1);
      return sum / WIN;
    }
    /** Its speed so far, however short it is. */
    function rate() {
      const n = g.steps.length;
      if (!n) return 0;
      const v = speed(g.steps[n - 1][1]);
      return v !== null ? v : g.steps.reduce((s, q) => s + q[2], 0) / Math.max(FRAME, g.steps[n - 1][1] - g.steps[0][0]);
    }
    /** Whether it slows down, as a trackpad's scroll does once the fingers have left it. (What went on within one long step, from a page that
     *  stood still, is not known: it is compared with the speed before that step.) */
    function slowing(t) {
      const v = speed(t), began = g.steps[g.steps.length - 1][0];
      return v !== null && FALLS.some(([ago, part]) => { const w = speed(Math.min(t - ago, began)); return w !== null && v < part * w; });
    }
    /** After a change: whether the fingers push again. `t`: the time of the last step that is complete. (Asked twice for a step, by fresh() and step().) */
    function back(t) {
      const v = speed(t), before = g.v;
      if (v === null || t - g.lockT <= WIN) return false;
      if (t === g.asked) return g.up !== null && t - g.up >= LAST;
      g.asked = t; g.v = v;
      if (v > RISE * g.low && v - g.low > RISE_MIN) { if (g.up === null) g.up = t; return t - g.up >= LAST; }
      g.up = null; g.low = Math.min(g.low, Math.max(v, before));   // (twice as slow in a row: one step can be short of what comes right behind it)
      return false;
    }
    function fresh({ t, ln, kind: k = "wheel" }) {
      const dt = Math.max(0, t - last);
      if (anew || Math.sign(ln) !== dir || k !== kind) return true;
      if (k === "wheel" && g.lock && dt > SAME && back(last)) return true;
      return dt > QUIET[k] && !(k === "wheel" && Math.abs(ln) / dt > ASFAST * rate());
    }
    function shut(t) { g.lock = true; g.lockT = t; g.low = g.v = Infinity; g.up = null; push = 0; }
    return {
      /** A pinch or a touch begins, or a key is pressed: the next step is a new gesture. */
      begin() { anew = true; },
      /** Whether a step would be the first of a gesture: what it is about is looked for again then. */
      fresh,
      /**
       * One step. t: ms, the event's own time; ln: the zoom asked for, + in, − out; room: how much of it the view can still take that way (≥ 0);
       * next: the view past that end, or null; kind: "wheel" (which may coast), "notch" (a mouse wheel's), "pinch" (a trackpad's in Chrome and
       * Firefox: a wheel event with ctrlKey), "trackpad" (Safari's, whose beginning is told), "touch" (two fingers on the screen, told too) or "key";
       * busy: a change is being drawn.
       * → { use: the zoom to apply, hint: at the end with a view beyond it, push: 0–1 of the way, go: change now, fresh: a new gesture, coasting }
       */
      step({ t, ln, room = 0, next = null, kind: k = "wheel", busy = false }) {
        const d = Math.sign(ln), size = Math.abs(ln), wheel = k === "wheel";
        t = Math.max(t, last);
        const first = fresh({ t, ln, kind: k });
        if (first) {
          gap = wheel && !anew && d === dir && k === kind && t - last > QUIET.wheel ? { g, last, ln: size } : null;
          g = { from: t - end < SEEN ? t + PAUSE : t, lock: false, lockT: 0, low: Infinity, up: null, v: Infinity, least: Infinity, steps: [] };
          if (wheel) g.steps = [[t - Math.min(FRAME, Math.max(1, t - last)), t, size]];
        } else if (wheel) {
          const q = g.steps[g.steps.length - 1];
          if (t - q[1] <= SAME) { q[1] = t; q[2] += size; } else { g.steps.push([last, t, size]); gap = null; }
          if (gap) {                                        // all that had waited came at once, its first event alone: there was no rest, if it makes up for the gap
            const now = g, sum = gap.ln += size;
            g = gap.g;
            if (sum / (t - gap.last) > ASFAST * rate()) { g.steps.push([gap.last, t, sum]); push = 0; gap = null; } else g = now;
          }
          while (g.steps.length > 2 && g.steps[g.steps.length - 1][0] - g.steps[1][0] > FALLS[1][0] + WIN) g.steps.shift();
        }
        const coasting = wheel && slowing(t);
        if (wheel && !first && t - end < SEEN) {            // a flick into the coasting of the one before is not a gesture of its own here, but it shows as a rise
          const v = speed(t);
          if (v > 1.5 * g.least) g.from = t + PAUSE;
          if (v !== null) g.least = Math.min(g.least, v);
        }
        if (d !== dir || next !== to || t - pushT > FORGET) push = 0;
        last = t; dir = d; kind = k; to = next; anew = false;
        const out = (use, more) => Object.assign({ use: d * use, hint: false, push: 0, go: false, fresh: first, coasting }, more);
        if (busy && !g.lock) shut(t);
        if (g.lock) return out(0);
        const use = Math.min(size, Math.max(0, room)), past = size - use;
        if (use > 1e-9 && room - use < 1e-9) { end = t; g.from = t + PAUSE; g.least = Infinity; }   // this step ran into the end
        if (past < 1e-9) { push = 0; return out(use); }
        if (!next) return out(use);
        // (never pushed through by one step of a scroll alone: it can be all that was left of a flick)
        if (!coasting && t >= g.from) { push += wheel ? Math.min(past, PUSH / 2) : past; pushT = t; }
        if (push < PUSH - 1e-9) return out(use, { hint: true, push: push / PUSH });
        shut(t);
        return out(use, { hint: true, push: 1, go: true });
      },
    };
  }

  /** How far a zoom in on an empty place goes: until the nearest thing drawn, `dist` px away at the zoom it has now, has come to `half` px, near the
   *  figure's edge. At least `least` (BARE), and never past the view's own range, `most`. (Without it the way ended at 60× with nothing on the figure at all.) */
  const deepest = (zoom, dist, half, least, most) => clamp(dist > 0 ? zoom * half / dist : most, Math.min(least, most), most);
  /** Whether the pointer is still where a view was left (`from`: { x, y } or null). */
  const stays = (from, x, y, touch) => !!from && Math.hypot(x - from.x, y - from.y) <= (touch ? 90 : REACH.mouse);

  /** The line under the view buttons at an end. */
  const hint = (dir, to) => `Keep zooming ${dir > 0 ? "in" : "out"} for the ${NAME[to]} view`;

  // ───────────────────────── the glide ─────────────────────────
  const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
  const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  // the camera's axes { right, down, toward } as a unit quaternion (x, y, z, w), and back (right, −down, toward is right-handed)
  function quat(b) {
    const m = [b.right, b.down.map(v => -v), b.toward], tr = m[0][0] + m[1][1] + m[2][2];
    if (tr > 0) { const s = 2 * Math.sqrt(1 + tr); return [(m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, s / 4]; }
    const i = m[0][0] > m[1][1] && m[0][0] > m[2][2] ? 0 : m[1][1] > m[2][2] ? 1 : 2, j = (i + 1) % 3, k = (i + 2) % 3;
    const s = 2 * Math.sqrt(Math.max(1e-12, 1 + m[i][i] - m[j][j] - m[k][k])), q = [0, 0, 0, (m[k][j] - m[j][k]) / s];
    q[i] = s / 4; q[j] = (m[j][i] + m[i][j]) / s; q[k] = (m[k][i] + m[i][k]) / s;
    return q;
  }
  function axes([x, y, z, w]) {
    return { right: [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
             down: [-2 * (x * y + w * z), -(1 - 2 * (x * x + z * z)), -2 * (y * z - w * x)],
             toward: [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)] };
  }
  /** The angle (rad, 0–π) of the one turn that takes one camera's axes to another's. */
  function turnAngle(a, b) {
    const p = quat(a), q = quat(b);
    return 2 * Math.acos(clamp(Math.abs(p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3]), 0, 1));
  }
  /** The camera's axes a part `e` of the way from a to b, turned about one axis at an even rate, the short way round. */
  function turn(a, b, e) {
    if (e <= 0) return a;
    if (e >= 1) return b;
    const p = quat(a);
    let q = quat(b), c = p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3];
    if (c < 0) { q = q.map(v => -v); c = -c; }
    const th = Math.acos(clamp(c, -1, 1)), s = Math.sin(th), u = s < 1e-6 ? 1 - e : Math.sin((1 - e) * th) / s, v = s < 1e-6 ? e : Math.sin(e * th) / s;
    const r = p.map((x, i) => x * u + q[i] * v), n = Math.hypot(...r);
    return axes(r.map(x => x / n));
  }
  /** How long a glide takes (ms): longer the more the scale changes, and never turning faster than 200° a second on the whole. */
  const duration = (ln, angle = 0) => Math.max(clamp(350 + 120 * Math.abs(ln), 450, 1250), angle / (200 * Math.PI / 180) * 1000);
  /**
   * The glide at u (0–1): { scale, at: the body's place on the screen, turned: how far the camera has turned, mix: how much of the picture is
   * the new view's }. s0, s1: the scales it starts and ends with (px per unit of length of the new view); q0, q1: the body's places.
   * Both views are drawn at the scale on screen with the body in the same place, and the picture goes over from the one to the other while the
   * inner of the two is between `lo` and `hi`: below, it is too small to read; above, it stands alone. `inward`: the inner one is the new one.
   * With no lo and hi (LEO, whose Earth is the Magnetosphere view's) it goes over at once. mix0: what there was of it at the start, for a
   * change turned back half way.
   */
  function path({ s0, s1, q0, q1, inward = false, lo = 0, hi = 0, mix0 = 0 }, u) {
    const e = ease(clamp(u, 0, 1)), scale = s0 * Math.exp(Math.log(s1 / s0) * e);
    const a = inward ? Math.max(lo, s0) : Math.min(hi, s0), b = inward ? Math.min(s1, Math.max(hi, 2 * a)) : Math.max(s1, Math.min(lo, a / 3));
    const over = lo > 0 && (inward ? b > a : b < a) ? smooth(Math.log(scale / a) / Math.log(b / a)) : smooth(u / 0.35);
    return { scale, at: [q0[0] + (q1[0] - q0[0]) * e, q0[1] + (q1[1] - q0[1]) * e], turned: e, mix: mix0 + (1 - mix0) * over };
  }

  /** The LEO camera (Earth-fixed, north up) that has the ground at latitude, longitude (rad) at (x, y) on the screen, in Earth radii
   *  from the globe's center, right and up. Past the pole, or off the globe, the nearest camera there is. */
  function over(lat, lon, x, y) {
    const r = Math.hypot(x, y);
    if (r > 0.94) { x *= 0.94 / r; y *= 0.94 / r; }
    const z = Math.sqrt(1 - x * x - y * y), A = Math.hypot(y, z), lim = 85 * Math.PI / 180;
    const la = clamp(Math.asin(clamp(Math.sin(lat) / A, -1, 1)) - Math.atan2(y, z), -lim, lim);
    let lo = lon - Math.atan2(x, z * Math.cos(la) - y * Math.sin(la));
    lo = Math.atan2(Math.sin(lo), Math.cos(lo));
    return { lat: la, lon: lo };
  }

  const api = { OUT, NEAR, NAME, PX, KEY, PUSH, PAUSE, SEEN, QUIET, FORGET, REACH, BARE, eventTime, reading, gate, hint, deepest, stays, ease, smooth, turn, turnAngle, duration, path, over, quat, axes, dot };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.ZoomThrough = api;
})(typeof window !== "undefined" ? window : globalThis);

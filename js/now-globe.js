/* Helios Live at the present (app.html?t=now), "the globe first": the space weather and the aurora of this moment.
 *
 * The LEO view fills the screen, turned so that the night side of the aurora's oval faces the reader. The state of the day
 * stands at the left in one sentence and six quiet lines, each opening its part of the Now panel. Under the globe one strip
 * of time runs from the last day through the present and the wind on its way from L1 to the next three days.
 *
 * That is the lens Space weather (js/lens.js). Under every other one the sentence, the lines and the charts are away: the globe has their room, and the strip is one thin line of time ("a quiet lens",
 * below). The other views have a sentence and lines under every lens, each its own: the Sun's beside the Sun, the magnetosphere's beside it (js/now-views.js, js/now-views-far.js). Where there is no
 * space weather to tell of there is no panel at all (NO_PANEL).
 *
 * This file is the page: it builds the parts, moves them, and answers the pointer and the keys. What they show comes from
 *   js/hso-now.js     NOAA's feeds and the Now panel's sections      js/now-state.js   the state, read from those answers
 *   js/now-rules.js   levels, changes in the wind, the day's list    js/now-words.js   every text
 *   js/aurora-now.js  where the aurora is and who can see it         js/now-light.js   the light, the line, the towns
 *   js/now-strip.js   the strip of time                              js/sky-from.js    the drawn sky of a place
 *   js/now-clouds.js  the weather forecast for a place               js/now-weather.js its signs
 *   js/now-seat.js    where the card of a place stands, how it is moved, and the line to its mark
 *   js/now-events.js  the signs of the last day's events, and what each is
 *   js/cme.js         DONKI's CMEs and which come to Earth           js/hsoview.js     the globe
 *
 * What is sent of a place: one request depends on the place that a reader clicks or types, that for its weather forecast (js/now-clouds.js, Open-Meteo). It goes
 * out only while the card of that place is on show, and has its latitude and longitude rounded to 0.25°. No other request depends on it. The browser's own
 * location is never asked for.
 *
 * It and the files above load right after the page's own elements, before the scripts of the view, and build at once: on a slow phone
 * the sentence, the lines and the strip stand while the globe is still on its way.
 */
(function () {
  "use strict";
  const N = window.HSO_NOW, A = window.AURORA_NOW, R = window.NowRules, W = window.NowWords, E = window.NowEvents;
  if (!N || !A || !R || !W || !E || !window.NowState || !window.NowLight || !window.NowStrip || !window.NowClouds || !window.NowWeather || !window.NowSeat || new URLSearchParams(location.search).has("solo") || !document.getElementById("stage-body")) return;
  window.NOW_GLOBE = true;                                     // js/hso-now.js, js/hso.js and js/hso-live.js ask whether this view is on
  const MIN = 60e3, H = 3600e3, DAY = 24 * H;
  const $ = (s, el = document) => el.querySelector(s);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const now = () => Date.now();
  const make = (tag, cls, label) => { const el = document.createElement(tag); el.className = cls; if (label) el.setAttribute("aria-label", label); return el; };

  /** The time on the reader's own clock, "" where that is UTC; withDay: and the day, where it is another one there. */
  const clock = (ms, withDay = false) => {
    const d = new Date(ms), off = d.getTimezoneOffset(), two = (n) => String(n).padStart(2, "0");
    return !off ? "" : `${withDay && d.getDate() !== d.getUTCDate() ? `${R.day(ms - off * MIN)} ` : ""}${two(d.getHours())}:${two(d.getMinutes())}`;
  };
  /** The same in the reader's own habit, for a sentence: "5:10 AM" where that clock has twelve hours. (The row of signs under a place and the two short lines there keep "05".) */
  clock.say = (ms, withDay) => { const c = W.ownClock(); return !c || !c.h12 ? clock(ms, withDay) : clock(ms, withDay).replace(/(\d\d):(\d\d)$/, (all, h, m) => `${+h % 12 || 12}:${m}\u00a0${+h < 12 ? "AM" : "PM"}`); };

  // ── the layouts of css/now-globe.css: a phone or an upright tablet, and a phone on its side ──
  const SIDE = "(min-width: 560px) and (max-height: 559px) and (orientation: landscape) and (pointer: coarse)";
  const narrowQ = matchMedia(`(max-width: 699px) and (not (${SIDE})), (max-width: 900px) and (orientation: portrait)`), lowQ = matchMedia(`(min-width: 700px) and (max-height: 559px), ${SIDE}`);
  const roomQ = matchMedia("(pointer: fine) and (min-width: 1300px) and (min-height: 560px)");   // (room for the button Lens beside the row of views: css, "before the views")
  const sideQ = matchMedia(SIDE);   // (that phone itself, not a low window on a computer: css, "a phone on its side, held in the hand")
  const calmQ = matchMedia("(prefers-reduced-motion: reduce)"), touchQ = matchMedia("(pointer: coarse)");
  const narrow = () => narrowQ.matches, sheeted = () => narrow() || sideQ.matches;   // (sheeted: the card of a place takes the place of the words and is not moved)

  // ── a text of js/now-words.js as markup: escaped, its subscripts (B_z, R_E) set, a level of NOAA's scales as a pill ──
  const { esc, scaleColor } = N.text;
  const markup = (s) => esc(s).replace(/\b([BR])_([zE])/g, "$1<sub>$2</sub>").replace(/(\d)–(?=\d)/g, "$1–\u2060");   // (no line ends within "6–9 PM")
  const pill = (p) => `<i class="np-lv${p.level ? " up" : ""}"${p.level ? ` style="--c:${scaleColor(p.level)}${p.level >= 5 ? ";--lv-ink:#fff" : ""}"` : ""}>${p.scale}${p.level}</i>`;
  const value = (parts) => parts.map(p => (typeof p === "string" ? markup(p) : pill(p))).join(" ");
  /** Sets an element's markup where it has changed. */
  const put = (el, html) => { if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; } };

  // ───────────────────────── what is shown ─────────────────────────
  let stage = null, scene = null;                              // the drawn view, once js/hso.js has it up
  let body = null, col = null, part = null, card = null, keyEl = null, hemiEl = null, lowEl = null, skip = null;
  let shownMs = N.at, moved = false;                           // the time the globe shows, and whether it was moved off the present
  let place = null, hemi = "north", opened = null;             // the place asked about; the side of the globe in front; the line opened
  let sun = null;                                              // js/cme.js's model of DONKI's CMEs and shocks
  const onGlobe = () => !scene || scene.rung === "leo";
  /** A quiet lens: any but Space weather. on: one is picked. u: how far the globe and the strip of time are on their way to the places they have then (0 to 1), v: how far the sentence and the lines are gone;
   *  they are back in the other views, so the two can differ. timed: on a phone on its side the charts were open, and are again at the return. */
  const quiet = { on: false, u: 0, v: 0, gliding: 0, timed: false };
  const hushed = () => quiet.on && document.body.classList.contains("ng-leo"), lowly = () => sideQ.matches && hushed();   // (lowly: a phone on its side, where the key and the line of time lie in one low strip then)

  /** The state of the present, read once for all drawings of the same second. */
  let kept = null;
  const state = () => (kept && Math.abs(now() - kept.t) < 1000 ? kept : (kept = NowState.read({ N, sun, CME: window.CME, t: now() })));
  /** What the words are told of the view. (far: a view that is not of the Earth) */
  const FAR = ["sun", "mars"];
  const view = () => { const away = !document.body.classList.contains("ng-leo"); return { south: hemi === "south", away, far: away && FAR.includes(inFront()), forecast: light.forecast(), had: light.had }; };
  /** The view in front: the one that the picture goes to while it is zoomed through (passing), and before the view is drawn the address's. */
  let passing = null;
  const inFront = () => passing || (scene ? scene.rung : (/[#&]rung=([a-z0-9]+)/.exec(location.hash) || [])[1] || "leo");
  /** The views that have no panel at the present: no sentence, no lines, no part, no tab at the side and no sheet on a phone. Their picture has that room, and nothing is asked for that only a panel needs. */
  const NO_PANEL = ["mercury", "jupiter", "interstellar"], none = () => NO_PANEL.includes(inFront());
  /** What the column says of itself to a screen reader. */
  const NAMES = { mag: "The magnetosphere at the present", moon: "The Moon at the present", l1: "L1 at the present", sun: "The Sun at the present", mars: "Mars at the present" };
  const V = window.NowViews || {}, BESIDE = ["sun", "mag", "l1"];   // (BESIDE: the views of js/now-views.js, which need nothing but the state)
  /** What a view adds to the state for its words: js/now-views-far.js makes it of the page's tables and models, null where they are not there. */
  const around = () => ({ sun, stage });
  const added = (k, m) => (BESIDE.includes(k) ? { waited: performance.now() } : V.farData ? V.farData(k, m, around()) : null);
  /** The sentence and the lines beside the view in front: { say, lines }. The globe has js/now-words.js's. So has a view that no file has words for, and one whose tables are not there. */
  function told(m, v) {
    const k = inFront(), d = v.away && typeof V[k] === "function" ? added(k, m) : null;
    if (none()) return { say: "", lines: [] };
    if (d) return V[k](m, d);
    const say = W.sentence(m, v, performance.now());
    return { say, lines: W.lines(m, v, say, looked).map(q => ({ ...q, opens: q.key })) };
  }
  /** The sentence while the globe or the view shows another time. */
  const toldAt = (m, v) => (v.away && !BESIDE.includes(inFront()) && V.farAt && V.farAt(inFront(), shownMs, m, around())) || W.sentenceAt(shownMs, N.kpAt(shownMs), v, m);

  // ── the six lines folded away, so that a view is free: kept in this browser. The far views open with them folded ──
  const LINES = "helios-now-lines";
  const DISTANT = ["mars"], fold = { near: false, far: true }, side = () => (DISTANT.includes(inFront()) ? "far" : "near");   // (the view in front, so that on the way to it nothing opens that folds again there)
  try { fold.near = localStorage.getItem(LINES) === "folded"; } catch (e) { /* they stand open */ }
  const FAR_OPENS_FOLDED = true;                               // false: a far view (DISTANT, today Mars alone) opens with its lines in full, as the views near Earth do. The one place where that is chosen
  fold.far = FAR_OPENS_FOLDED;
  const folded = () => fold[side()] && !narrow() && !lowQ.matches;
  function foldLines() {
    fold[side()] = !fold[side()];
    if (side() === "near") try { localStorage.setItem(LINES, fold.near ? "folded" : "open"); } catch (e) { /* this visit only */ }
    render(); refit();
  }

  // ── when this page was last looked at: kept in this browser alone, so the last day can say what is new since ──
  const LOOKED = "helios-now-looked";
  let looked = NaN;
  function look() {
    if (document.hidden) return;
    try {
      const v = +localStorage.getItem(LOOKED), t = now();
      if (v > t - DAY && v < t - 30 * MIN) looked = v;          // a return after half an hour to a day
      localStorage.setItem(LOOKED, String(t));
    } catch (e) { /* the browser keeps nothing: then nothing is said about it */ }
  }
  look();
  setInterval(look, MIN);
  document.addEventListener("visibilitychange", () => { look(); soon(); });

  // ───────────────────────── the globe ─────────────────────────
  const light = NowLight.create({
    scene: () => scene, now, shown: () => shownMs, grid: () => N.data.aurora, phone: narrow, calm: () => calmQ.matches, place: () => place, seat,
    /** The name of the place asked about, and the side of its mark where its card does not hang. */
    placeName: () => { const t = place.name ? place : A.townNear(place.lat, place.lon, 60, true); return { text: t ? t.name : sheeted() ? "" : A.degText(place.lat, place.lon), left: !sheeted() && seats.side === "right" }; },
    ahead: (s) => (aheadOn ? aheadOf(s) : null),
    /** The boxes of the page over the globe. */
    covers() {
      const o = body.getBoundingClientRect(), out = [];
      for (const el of [...body.querySelectorAll(`${sheeted() ? ".ng-head, .ng-low, .ng-tl, " : ".ng-edge, "}.hso-title, ${sideQ.matches ? "" : ".hso-chips, "}.ng-top, .ng-rows, .now-panel, .hso-side, .hso-view, .stage-fs, .hso-zchip, .ng-strip, .ng-key, .ng-place, .ng-then, .nat-card, .sat-card`), ...(sideQ.matches ? document.querySelectorAll("#la-bar .hv-btn") : [])]) {
        if (!el.offsetWidth || (hushed() && col.contains(el) && !el.matches(".ng-head"))) continue;
        const r = el.getBoundingClientRect();
        if (el.matches(".hso-title")) { out.push([0, 0, Math.max(hushed() ? 0 : $(".ng-top", body).getBoundingClientRect().right, r.right) - o.left + 24, r.bottom - o.top + 5]); continue; }   // (nor over or beside the title, on the column's dark ground)
        out.push([r.left - o.left - 4, r.top - o.top - 5, r.width + 8, r.height + 10]);
      }
      return out;
    },
  });
  // ── how far NOAA's Kp forecast takes the aurora in the next three days: a line that the reader can hide, kept in this browser ──
  const AHEAD = "helios-now-ahead";
  let aheadOn = true, aheadWas = { key: "" };
  try { aheadOn = localStorage.getItem(AHEAD) !== "off"; } catch (e) { /* it is drawn */ }
  function aheadOf(s) {
    const kp = N.kpAt(now()), b = scene ? A.ahead(N.data.kpFc, now(), kp ? kp.kp : NaN) : null, key = b ? `${b.t}|${b.kp}|${s}` : "none";
    if (aheadWas.key !== key) aheadWas = { key, is: b && A.aheadLine(b, s, scene.starkov) };
    return aheadWas.is;
  }
  /** Its switch, in the Aurora part and on the Aurora card beside the globe; there only while there is such a line. */
  function aheadSwitch() {
    const there = !!aheadOf(hemi === "south" ? -1 : 1);
    for (const el of body.querySelectorAll("[data-ahead]")) { el.hidden = !there; el.querySelector("input").checked = aheadOn; }
  }
  const strip = NowStrip.create({
    state, data: () => N.data, kpAt: N.kpAt, blocks: () => N.kpBlocks(now()), clock, color: scaleColor, shown: () => shownMs, moved: () => moved, looked: () => looked, place: () => place,
    go: (ms) => { if (stage) stage.setTime((ms - stage.epoch) / 1000); }, home: () => { if (stage) stage.home(); }, redraw: () => { if (scene) scene.redraw(); },
    open: openEvent, opened: () => (opened === "day" ? E.again(state().events, chosen) : null), signs: (b) => openSigns(!signsEl || signsEl.hidden, b), thin: () => quiet.on,
  });
  /** No camera picture is asked for the future, or while the time is being moved. */
  const noSky = () => shownMs > now() + 2 * MIN || strip.busy();

  /** Where the globe stands on a figure W × H, and `whole`: where it stands zoomed all the way out, all of it in the free part of the screen. */
  function frame(w, h, k) {
    const f = stands(w, h, k), foot = strip.height || 120, left = sideQ.matches ? beside() : narrow() ? 0 : (lowQ.matches ? 300 : Math.min(330, w * 0.32)) * (1 - quiet.u) * (1 - aside()), top = narrow() ? buttonsFoot() : lowQ.matches ? 8 : 58, cards = w >= 1100 ? 340 : 0;   // (cards: the column of cards at the right)
    const low = narrow() ? footY(h) : sideQ.matches ? h - 8 - (lowly() ? lowEl.offsetHeight * (1 - gone()) : 0) : h - foot, r = Math.min((low - top) / 2, (w - left) / 2) * 0.94;
    if (r < f.r) f.whole = { x: clamp(f.x, left + r / 0.94, Math.max(left + r / 0.94, w - cards - r / 0.94)), y: (top + low) / 2, r: Math.max(r, f.r * 0.3) };
    return f;
  }
  /** For the other views: what the sheet and the time bar take of the figure's foot, and the column with its touch bar of its left side (phones, upright tablets). Without a panel only the time bar counts, and it stands
   *  lower there, or begins farther left (css, "a view without a panel"). That holds from the first frame of a change of view, so that the picture comes to rest where it stays. */
  const barOnly = (h) => { const e = $(".hso-time", body), there = !!e && !!e.offsetHeight; return narrow() ? { foot: (there ? h - e.offsetTop : 47) + 7, left: 0 } : sideQ.matches ? { foot: 66, left: there ? e.offsetLeft - 10 : 8 } : { foot: 0, left: 0 }; };
  frame.room = (h) => (none() ? barOnly(h) : narrow() ? { foot: h - footY(h) + 54 + 12 * gone(), left: 0 } : sideQ.matches ? { foot: 66, left: edge.offsetLeft + 18 } : { foot: 0, left: 0 });
  /** Its own place there: large, its night side in the free part of the screen, behind the strip of time. Under a quiet lens it is larger, and in the middle of all the room there is; from lens to lens it glides. */
  function stands(w, h, k = smaller()) {
    const foot = strip.height || 120, q = quiet.u, between = (A, B) => (q <= 0 ? A() : q >= 1 ? B() : ((a, b) => ({ x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q, r: a.r + (b.r - a.r) * q }))(A(), B()));
    if (sideQ.matches) { const x0 = beside(), free = w - x0; return between(() => ({ x: x0 + free / 2, y: h * 0.5, r: Math.min(h * 0.475, free * 0.48) }), () => ({ x: x0 + free / 2, y: h * 0.54, r: Math.min(h * 0.56, free * 0.48) })); }   // (all its height: the strip of time is behind its button, and the low strip of a quiet lens lies over its foot)
    /** The middle of the room under the buttons, a little lower where the globe is larger than that: the buttons and the line lie over its edges. */
    const middle = (top) => { const r = Math.min(h * 0.6, w * 0.44), half = (h - foot - top) / 2; return { x: w / 2, y: top + half + 0.35 * Math.max(0, r - half), r }; };
    const off = aside();                                       // (with the column away it has that room too, and stands in its middle)
    if (lowQ.matches) return between(() => { const words = 300 * (1 - off), free = w - words, r = Math.min(h * 0.47, free * 0.48); return { x: words + free / 2, y: (h - foot) * 0.5 + r * 0.16, r }; }, () => middle(40));
    if (narrow()) {   // (with the sheet hidden, or with its key and the line of time alone, in the middle of what is free, and as high as that)
      const free = footY(h), top = buttonsFoot(), u = Math.max(gone(), q), mix = (a, b) => a + (b - a) * u;
      return { x: w / 2, y: mix(free * 0.63, (top + free) / 2), r: Math.min(w * 0.68, mix(free * 0.58, (free - top) * (0.5 + 0.03 * q * (1 - gone())))) * k };
    }
    return between(() => { const r = Math.min(h * 0.56, w * (0.40 + 0.07 * off)), words = Math.min(330, w * 0.32) * (1 - off); return { x: Math.max(words + r * 0.86, w * (0.585 - 0.085 * off)), y: Math.min(h * 0.565, h - foot * 0.72 - r * 0.62 + 38), r }; }, () => middle(58));
  }
  /** On a phone and an upright tablet: where the rows of buttons over the globe end, and where what lies under it begins: the sheet, or the card of a place in its stead. (Drawn up high
   *  the sheet lies over the globe, which keeps its place.) */
  const buttonsFoot = () => { const c = $(".hso-chips", body); return c ? c.getBoundingClientRect().bottom - body.getBoundingClientRect().top - 6 : 58; };
  function footY(h) {
    const rows = $(".ng-rows", col), own = h - (sheet.h > sheet.rests[2] ? sheet.rests[2] : rows.offsetHeight) - strip.height - $(".ng-head", col).offsetHeight - Math.min(0, sheet.h), u = clamp((performance.now() - laid.t0) / 240, 0, 1), k = laid.on ? 1 - (1 - u) ** 3 : (1 - u) ** 3;
    if (u < 1) requestAnimationFrame(() => { if (scene) scene.redraw(); });
    return laid.h ? own + (h - laid.h - own) * k : own;
  }
  /** Where the camera stands: over the midnight meridian, or over the cameras of North America. (Nearer the pole in the south, where
   *  the oval lies in the lower half of the globe and the strip of time would hide it.) */
  const SIDES = { north: { lat: 52 }, south: { lat: -72 }, cameras: { lat: 57, lon: -102 } };
  /** Under the lens Weather the ground stays in front while the time is moved or played, and the night goes over it: the camera keeps the meridian of the present's midnight. With the night side in front, as
   *  under the other lenses, the ground went round once a day, and no storm could be followed on it. */
  let ground = false;
  const nightOf = () => (ground && moved ? (now() - window.HSO_STAGE.epoch) / 1000 : null);
  function hold(on) { if (ground === on) return; ground = on; if (moved && scene && sideHeld && scene.leoCam.follow) turnTo(hemi); }
  function turnTo(k) { hemi = k; const to = k === "cameras" ? camerasFit() : 1; small = { from: smaller(), to, t0: calmQ.matches ? -1e9 : performance.now() }; scene.setLeo({ look: k === "cameras" ? { ...SIDES[k], lat: camerasLat() } : { ...SIDES[k], at: nightOf } }); press(true); }
  /** On a phone the camera stands farther south, so that the southernmost of the cameras (IOWA, 41.7° N) is above the sides' buttons, as far as the northernmost (RESU, 74.7° N) stays under
   *  the rows of buttons at the top. */
  function camerasLat(k = small.to) {
    const own = SIDES.cameras.lat;
    if (!narrow()) return own;
    const h = body.clientHeight, f = stands(body.clientWidth, h, k), above = (y) => Math.asin(clamp((y - f.y) / f.r, -1, 1)) * 180 / Math.PI;
    return clamp(Math.max(74.7 + above(buttonsFoot() + 12), Math.min(own, 41.7 + above(footY(h) - 58))), 40, 66);
  }
  /** On a phone the globe is a little smaller with that side in front, as far as it takes for all of them to stand in the picture (seven tenths of its size at least): `small` is
   *  how it gets there, with the turn. */
  let small = { from: 1, to: 1, t0: -1e9 };
  const smaller = () => { const u = clamp((performance.now() - small.t0) / 900, 0, 1); return small.from + (small.to - small.from) * (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2); };
  function camerasFit() {
    if (!narrow()) return 1;
    const w = body.clientWidth, h = body.clientHeight, low = footY(h) - 56;
    for (let k = 1; k > 0.7; k -= 0.02) { const f = stands(w, h, k), s = (low - f.y) / f.r; if (41.7 + Math.asin(clamp(s, -1, 1)) * 180 / Math.PI >= camerasLat(k)) return k; }
    return 1;                                                  // (a screen too low for both keeps its globe)
  }
  /** Where the camera stands over a place. */
  const lookAt = (p) => ({ lat: clamp(p.lat, -80, 80) - Math.sign(p.lat) * 4, lon: p.lon });
  /** The button of the side in front; none once the reader has turned the globe. */
  function press(held) { sideHeld = held; byLens = false; seek = 0; for (const b of hemiEl.children) b.setAttribute("aria-pressed", String(held && b.dataset.hemi === hemi)); }
  let sideHeld = true, byLens = false, seek = 0;
  /** A lens turns the globe to where the thing is that it shows: the day side for the ionosphere and the radio waves it absorbs, the side with the most marks for the Earth's
   *  events. The next lens gives the globe back the side it had. Where the reader has turned the globe or zoomed in on it, it stays. */
  function face(key, still) {
    if (!scene || scene.leoCam.zoom > 1.001 || !(sideHeld || byLens)) return;
    const to = (look) => { scene.setLeo({ look, still, near: true }); press(false); byLens = true; };
    if (key === "radio" || key === "ionosphere") { const n = scene.noon; to({ lat: clamp(n.lat, -12, 12), lon: n.lon }); }
    else if (key === "events") { seek = performance.now(); toEvents(to); setTimeout(() => toEvents(to), 2600); toEvents.to = to; }
    else if (byLens) turnTo(hemi);
  }
  /** Once its events have come: they are asked for when the lens is picked. */
  function toEvents(to = toEvents.to) {
    if (!seek || !scene) return;
    const o = body.getBoundingClientRect(), f = frame(o.width, o.height), foot = (narrow() ? footY(o.height) : o.height - strip.height) - 30;   // (the strip of time lies over the globe's foot)
    const i = scene.natureInfo(), late = performance.now() - seek, m = i && i.list.length && (!i.loading || late > 2500) ? scene.nature.middle((foot - f.y) / f.r) : null;
    if (late > 9000) seek = 0; else if (m) to(m);
  }
  // ───────────────────────── the sheet under the globe, on a phone and an upright tablet ─────────────────────────
  /** What is drawn, the sentence, the strip of time and the lines lie in one sheet that is drawn up and down by its top. It rests at four heights: away under the screen's foot, where only its grip is
   *  left (the globe is at its largest), then told by how much of the lines is seen: nothing, the first of them, and as many as there are or have room. A press on the grip goes to the next one, the
   *  arrow keys up and down. From away a press or a short pull brings back the height it had. The first time it is low. All but the highest are kept in this browser: the page never opens with the globe covered. The lines
   *  scroll by themselves, and the strip keeps its own finger.
   *  Under a quiet lens there is no sentence and there are no lines in it: its grip, the key in one line and the line of time lie there as one low strip, or are hidden. Hidden stays hidden from lens to lens, and the
   *  height that the sheet had under Space weather is there again with it. A phone on its side has the same low strip (lowEl), and its column's state for it. */
  const SHEET = "helios-now-sheet", RESTS = ["hidden", "low", "middle", "high"], TAB = 26, sheet = { at: 1, back: 1, h: 0, rests: [-200, 0, 100, 100], held: false, gliding: 0 };   // (h under 0: so far is it drawn down; back: where it was before it went away)
  let laid = { on: false, h: 0, t0: -1e9 };                    // the card of a place, laid over the sheet: its height, and since when it is there or gone
  try { const [at, back] = (localStorage.getItem(SHEET) || "").split(" "); sheet.back = /middle|high/.test(at === "hidden" ? back : at) ? 2 : 1; sheet.at = at === "hidden" ? 0 : sheet.back; } catch (e) { /* as it opens */ }   // (the first time: low)
  /** How far the sheet is away: 0 at its low rest and higher, 1 when it is gone. */
  const gone = () => (narrow() || lowly() ? clamp(sheet.h / sheet.rests[0], 0, 1) : 0), rested = () => (lowly() ? (flank.away ? 0 : 1) : sheet.at);
  function setSheet(h) {
    sheet.h = h; body.style.setProperty("--ng-sheet", `${Math.round(Math.max(0, h))}px`); document.body.style.setProperty("--ng-down", `${Math.round(Math.max(0, -h))}px`);
    const on = document.body.classList; on.toggle("ng-high", narrow() && !none() && h > sheet.rests[2] + 24);   // (it lies over the buttons on the globe)
    on.toggle("ng-bare", narrow() && h < 1);
    on.toggle("ng-away", narrow() || lowly() ? !rested() && !sheet.held && h < sheet.rests[0] + 1 : flank.away && !flank.held && (flank.off > 0.99 || on.contains("ng-away")));   // (what it says cannot be reached then)
  }
  /** From the stage's top to the highest place of the sheet beside the other views [px]: their buttons, the cards of a planet, each with its first line at least, and the time bar stay clear of one another (css: the bar
   *  begins 17 px over the sheet and is 30 px high, the cards begin at 62 px and keep 108 px of the stage's top free). */
  function overSheet() {
    const cards = [...body.querySelectorAll(".hso-jupbox > *")].filter(e => e.offsetWidth).map(e => Math.min(e.offsetHeight, 44)), top = buttonsFoot() + 14;
    return cards.length ? Math.max(top, 108) + 62 + cards.reduce((a, b) => a + b + 8, -8) : top + 48;
  }
  /** Measured again when the words, the view or the screen have changed. */
  function fitSheet() {
    if (lowly()) { sheet.rests = [18 + parseFloat(getComputedStyle(lowEl).paddingBottom) - lowEl.offsetHeight, 0, 0, 0]; if (!sheet.held && !sheet.gliding) setSheet(sheet.rests[rested()]); grabWords(); return; }
    if (!narrow() || none()) return;                           // (nothing of it is there to be measured: it keeps its height for the next view that has it)
    const H0 = body.clientHeight, head = $(".ng-head", col).offsetHeight, over = head + (onGlobe() ? strip.height : 0), last = $(".ng-rows", col).lastElementChild, all = last ? last.offsetTop + last.offsetHeight + 22 : 300;
    const mid = Math.min(all, Math.max(46, H0 * (innerWidth < 700 ? 0.5 : 0.47) - over)), high = Math.max(mid, Math.min(all, H0 - over - 50, onGlobe() ? Infinity : H0 - over - overSheet()));
    sheet.rests = [TAB - over, 0, mid * (1 - quiet.v), high * (1 - quiet.v)];
    body.style.setProperty("--ng-head", `${head}px`);
    if (!sheet.held && !sheet.gliding) setSheet(sheet.rests[sheet.at]);
    grabWords();
  }
  function grabWords() {
    const g = $(".ng-grab", lowly() ? lowEl : col), at = then(g), say = hushed() ? (rested() ? "The key and the line of time under the globe. Press to hide them, or use the arrow keys." : `The key and the line of time under the globe: hidden. ${at}Press to bring them back, or use the arrow keys.`) : sheet.at ? `The readings under the globe: ${RESTS[sheet.at]}. Press for the next height, or use the arrow keys.` : `The readings under the globe: hidden. ${at}Press to bring them back, or use the arrow keys.`;
    if (g.getAttribute("aria-label") !== say) g.setAttribute("aria-label", say);
  }
  /** With the readings away nothing else on the globe says which time it shows. While that is not the present a small line beside the touch bar does (css, .ng-then). It is a part of the bar: a touch
   *  of it is one of the bar, and the bar's name for a screen reader has it too. Sets the line of the bar b, also while it is not drawn, so that no old time waits there. -> the sentence for that
   *  name, or "". */
  function then(b) {
    const on = moved && onGlobe() && sheeted(), says = on ? R.upper(W.shownTime(shownMs, now())) : "", line = $(".ng-then", b);
    if (line.textContent !== says) line.textContent = says;
    return on ? `The globe shows ${W.coming(shownMs, now()) ? W.bothTimes(shownMs, now()) : says}. ` : "";   // (a coming time in UTC too: the strip that has both is away)
  }
  function toRest(k) {
    cancelAnimationFrame(sheet.gliding);
    if (lowly()) keepSide(k < 1);
    else {
      sheet.at = hushed() ? (k < 1 ? 0 : sheet.at || sheet.back) : clamp(k, 0, 3);   // (a quiet lens knows two heights, and leaves the sheet's own as it was)
      if (sheet.at) sheet.back = Math.min(sheet.at, 2);
      try { localStorage.setItem(SHEET, `${RESTS[sheet.at]}${sheet.at ? "" : ` ${RESTS[sheet.back]}`}`); } catch (e) { /* this visit only */ }
    }
    grabWords(); if (!rested()) openKey(false);
    const from = sheet.h, to = sheet.rests[rested()], t0 = performance.now(), end = calmQ.matches ? 0 : 240;
    if (sheet.at < 3) $(".ng-rows", col).scrollTop = 0;
    const step = () => { const u = end ? Math.min(1, (performance.now() - t0) / end) : 1; setSheet(from + (to - from) * (1 - (1 - u) ** 3)); sheet.gliding = u < 1 ? requestAnimationFrame(step) : 0; if (scene) scene.redraw(); };
    step();
  }
  // ───────────────────────── the column at the left, put away to the side ─────────────────────────
  /** Its touch bar stands at its right edge: drawn to the left or pressed, all that lies at the left goes away, and the bar waits at the screen's edge to bring it back. Kept in this browser. A card that
   *  is opened while the column is away comes in its place, and goes away by the same bar. off: how far it is away (0 to 1).
   *  That is a phone on its side. On a computer, a tablet on its side and a large one upright the bar is a tab beside the sentence, with a sign and, at the pointer, a word (css, "the column put away by its tab"): one
   *  setting for all views there too. It takes the sentence, the lines and the part that is open under them. A part or a card that is opened later has its own place and its own Close button, and the tab stays where it
   *  waits; only in a low window, where a part lies in the column's place, does it stand at the part's edge, as on the phone. Once the column is back, js/hso.js is told ("hso-words"): a data window that was opened in
   *  its place goes beside it. */
  const COLUMN = "helios-now-column", flank = { away: false, off: 0, to: -1, held: false, gliding: 0 }, edge = make("button", "ng-edge"), THEN = `<i></i><span class="ng-then" data-scene-clear></span>`, CARDS = ".ng-place, .craft-card, .nat-card, .now-panel";
  try { flank.away = localStorage.getItem(COLUMN) === "hidden"; flank.off = flank.away ? 1 : 0; } catch (e) { /* it is there */ }
  edge.type = "button"; edge.innerHTML = `${THEN}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M5.7 2.5 2.2 6l3.5 3.5M9.8 2.5 6.3 6l3.5 3.5"/></svg><span class="ng-word"></span>`;
  const beside = () => col.offsetWidth * (1 - flank.off);       // the globe's left end
  const aside = () => (sheeted() ? 0 : flank.off);              // … and how far the column is away on a computer and such a tablet
  const atLeft = () => [...body.querySelectorAll(CARDS)].filter(e => !e.hidden && e.offsetWidth);
  function setSide(off) { flank.off = off; document.body.style.setProperty("--ng-off", off.toFixed(4)); setSheet(sheet.h); }
  function fitSide(still = calmQ.matches) {
    if (narrow()) return;
    const hand = sideQ.matches, to = (hand ? (lowly() || flank.away) && !atLeft().length : flank.away && !(lowQ.matches && opened)) ? 1 : 0, at = then(edge), word = to ? "Show the panel" : "Hide this panel", say = !hand ? `${word}: the readings at the left` : to ? `The readings at the left: hidden. ${at}Press to bring them back, or use the arrow keys.` : `The readings at the left. ${flank.away ? at : ""}Press to hide them, or use the arrow keys.`;   // (away, with a card in the column's place: the line stands at the card's edge)
    if (edge.getAttribute("aria-label") !== say) { edge.setAttribute("aria-label", say); edge.setAttribute("aria-expanded", String(!to)); $(".ng-word", edge).textContent = word; }
    if (!hand && col.offsetWidth) {                            // (beside the sentence, wherever the screen's size puts that, and under the title, over which the sentence reaches up on a large screen at full size)
      const title = $(".hso-title", body), under = title && title.offsetWidth ? title.getBoundingClientRect().bottom - body.getBoundingClientRect().top + 4 : 0;
      body.style.setProperty("--ng-tabx", `${col.offsetWidth}px`); body.style.setProperty("--ng-taby", `${Math.round(Math.max(col.offsetTop + $(".ng-top", col).offsetTop, under))}px`);
    }
    if (flank.held || flank.to === to) return;
    flank.to = to; cancelAnimationFrame(flank.gliding); flank.gliding = 0;
    const from = flank.off, t0 = performance.now(), end = still || Math.abs(from - to) < 0.01 ? 0 : 240;
    const step = () => { const u = end ? Math.min(1, (performance.now() - t0) / end) : 1; setSide(from + (to - from) * (1 - (1 - u) ** 3)); flank.gliding = u < 1 ? requestAnimationFrame(step) : 0; edge.classList.toggle("goes", u < 1); if (scene) scene.redraw(); if (u === 1 && flank.back) { flank.back = false; window.dispatchEvent(new Event("hso-words")); } if (u === 1 && !hand) setTimeout(() => { if (scene) scene.redraw(); }, 480); };   // (the names look twice a second at what stands over them: once more when that stands)
    step();
  }
  /** Away with what lies at the left, or the column back. */
  const keepSide = (away) => { flank.away = away; try { if (away) localStorage.setItem(COLUMN, "hidden"); else localStorage.removeItem(COLUMN); } catch (e) { /* this visit only */ } };
  function toSide(away) {
    const on = document.activeElement, had = away && !!on && (col.contains(on) || !!on.closest(".now-panel"));   // (the keyboard's place is never in what is hidden)
    flank.back = flank.away && !away && !sideQ.matches; keepSide(away);
    if (away && !sideQ.matches) { if (opened) open(opened, true); }
    else if (away) { openKey(false); for (const e of atLeft()) { if (e === card) dropPlace(); else if (e === signsEl) openSigns(false); else if (e === part || !$(".cc-x, .nat-x", e)) { if (opened) open(opened); } else $(".cc-x, .nat-x", e).click(); } }
    fitSide(); if (had) edge.focus({ preventScroll: true });
  }
  /** Where the keyboard goes from a card or a part that is closed: to `to` in the column, or to the tab while that is away. */
  const backTo = (to) => (flank.away && !narrow() && !hushed() ? edge : to);
  /** Drags `el` up and down: move(dy) while the finger is down, end(dy, speed [px/ms]) when it is lifted, gone() where the system took it away (a call, another app): nothing was decided then.
   *  A press that hardly moves stays a press, and one that goes sideways first is not a drag. */
  function drags(el, may, move, end, gone, across = false) {
    const X = across ? "clientY" : "clientX", Y = across ? "clientX" : "clientY";   // (across: to the left and right)
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !e.isPrimary || !may(e)) return;
      const x0 = e[X], y0 = e[Y], ON = ["pointermove", "pointerup", "pointercancel"]; let on = false, was = [e.timeStamp, y0], v = 0;
      const off = () => { for (const k of ON) window.removeEventListener(k, k === "pointermove" ? go : up, true); };
      const go = (m) => {
        if (m.pointerId !== e.pointerId) return;
        if (m.pointerType === "mouse" && !m.buttons) { off(); if (on) gone(); return; }   // (let go where the page did not see it)
        if (!on && Math.hypot(m[X] - x0, m[Y] - y0) < 7) return;
        if (!on && Math.abs(m[X] - x0) >= Math.abs(m[Y] - y0)) { off(); return; }
        if (!on) { on = true; try { el.setPointerCapture(e.pointerId); } catch (err) { /* it is gone already */ } }
        const dt = m.timeStamp - was[0]; if (dt > 0) v = 0.6 * (m[Y] - was[1]) / dt + 0.4 * v; was = [m.timeStamp, m[Y]];
        move(m[Y] - y0);
      };
      const up = (m) => {
        if (m.pointerId !== e.pointerId) return;
        off();
        if (on && m.type === "pointercancel") { gone(); return; }
        if (on) end(m[Y] - y0, m.timeStamp - was[0] > 90 ? 0 : v);
        if (on) { const stop = (c) => { c.stopPropagation(); c.preventDefault(); }; el.addEventListener("click", stop, { capture: true, once: true }); setTimeout(() => el.removeEventListener("click", stop, true), 60); }   // (a drag that ends on a button does not press it)
      };
      for (const k of ON) window.addEventListener(k, k === "pointermove" ? go : up, true);   // (the window's: a quick move leaves the element before it has the pointer)
    }, true);
  }
  function sheetMoves() {
    const head = $(".ng-head", col), nearest = (h) => sheet.rests.reduce((b, r, i) => (Math.abs(r - h) < Math.abs(sheet.rests[b] - h) ? i : b), 0); let from = 0;
    const pull = (dy) => { if (!sheet.held) { sheet.held = true; cancelAnimationFrame(sheet.gliding); sheet.gliding = 0; from = sheet.h; } setSheet(clamp(from - dy, sheet.rests[0], sheet.rests[3])); if (scene) scene.redraw(); };
    const drop = (dy, v) => { const was = rested(), k = nearest(clamp(from - dy - v * 160, sheet.rests[0], sheet.rests[3])); sheet.held = false; toRest(!was && dy < -12 && v < 0.3 && k < 2 ? sheet.back : k); }, back = () => { sheet.held = false; toRest(rested()); };   // (from away a short pull is enough)
    drags(head, narrow, pull, drop, back); drags(lowEl, lowly, pull, drop, back);
    drags(strip.el, (e) => (narrow() || lowly()) && e.pointerType === "touch", pull, drop, back);   // (up or down over the strip of time moves the sheet, sideways moves the time: js/now-strip.js)
    for (const grip of [$(".ng-grab", col), $(".ng-grab", lowEl)]) {
      grip.addEventListener("click", () => { const h = sheet.rests; toRest(hushed() ? (rested() ? 0 : 1) : !sheet.at ? sheet.back : sheet.at === 3 || (sheet.at === 2 && h[3] - h[2] < 12) ? 1 : sheet.at + 1); });
      grip.addEventListener("keydown", (e) => { const d = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (!d) return; e.preventDefault(); toRest(hushed() ? (d > 0 ? 1 : 0) : sheet.at + d); });
    }
    // the column at the left goes away to the left
    const wide = () => Math.max(1, col.offsetWidth - Math.max(8, parseFloat(getComputedStyle(col).paddingLeft) - 14)); let off0 = 0;   // (how far it goes: css, --ng-colx)
    drags(edge, () => !narrow(), (dx) => { if (!flank.held) { flank.held = true; cancelAnimationFrame(flank.gliding); flank.gliding = 0; off0 = flank.off; } setSide(clamp(off0 - dx / wide(), 0, 1)); if (scene) scene.redraw(); },
      (dx, v) => { flank.held = false; flank.to = -1; toSide(off0 > 0.5 ? !(dx > 24 || v > 0.3) : dx / wide() + v * 0.7 < -0.35); }, () => { flank.held = false; flank.to = -1; fitSide(); }, true);
    edge.addEventListener("click", (e) => { tapped = e.detail && !sheeted() ? [performance.now(), e.clientX, e.clientY] : null; toSide(flank.off < 0.5); });
    // (the tab leaves the pointer: the second press of a double one is not meant for what lies there then, a place on the globe or a line)
    let tapped = null;
    for (const k of ["pointerdown", "mousedown", "click"]) document.addEventListener(k, (e) => { if (tapped && performance.now() - tapped[0] < 450 && Math.hypot(e.clientX - tapped[1], e.clientY - tapped[2]) < 24 && !edge.contains(e.target)) { e.stopPropagation(); e.preventDefault(); } }, true);
    edge.addEventListener("keydown", (e) => { if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; e.preventDefault(); toSide(e.key === "ArrowLeft"); });
    /** A card let go far enough down goes the rest of its way, then it is put away. */
    const leave = (el, then) => { const from = el.style.translate || "0 0", end = () => { el.style.translate = ""; then(); }; if (calmQ.matches || !el.animate) return end(); el.style.translate = `0 ${el.offsetHeight}px`; el.animate([{ translate: from }, { translate: el.style.translate }], { duration: 140, easing: "ease-in" }).finished.then(end, end); };
    // a place's card goes away downward, by its own grip
    drags($(".ng-grip", card), sheeted, (dy) => { card.style.translate = narrow() ? `0 ${Math.max(0, dy)}px` : ""; }, (dy, v) => { if (narrow() && (dy > 70 || v > 0.5)) leave(card, dropPlace); else card.style.translate = ""; }, () => { card.style.translate = ""; });
    // … and so does the card of a mark (a satellite, an event, a spacecraft), by its head
    let mark = null;
    drags(body, (e) => { const h = narrow() && e.target.closest(".cc-h, .nat-h"); mark = h && !e.target.closest("button, a") ? h.parentElement : null; return !!mark; }, (dy) => { mark.style.translate = `0 ${Math.max(0, dy)}px`; },
      (dy, v) => { const m = mark; if (dy > 60 || v > 0.5) leave(m, () => $(".cc-x, .nat-x", m).click()); else m.style.translate = ""; }, () => { mark.style.translate = ""; });
  }
  /** The card of a place, laid over the sheet or gone again: the globe gets the height that is left. Where the lines have as much room as the card needs, it takes theirs alone, and the strip stays. */
  let laidFor = null, marked = null;                           // (marked: where the place's mark stands on the figure)
  function lay() {
    fitSide();
    const mark = narrow() && onGlobe() ? [...body.querySelectorAll(".craft-card, .nat-card")].find(e => !e.hidden) : null;   // (the card of a satellite, an event or a spacecraft: always in the sheet's stead)
    const on = narrow() && !card.hidden && onGlobe(), h = mark ? mark.offsetHeight : on ? card.offsetHeight : 0, over = !!mark || (on && (sheet.h < 0 || h > Math.max(sheet.rests[2], $(".ng-rows", col).offsetHeight) + 1));
    document.body.classList.toggle("ng-over", over); body.style.setProperty("--ng-laid", `${Math.round(h)}px`);   // (the button Lens stands over the card)
    if (over !== laid.on) laid = { on: over, h: over ? h : laid.h, t0: calmQ.matches || !scene ? -1e9 : performance.now() };
    else if (over) laid.h = h;
    if (!on) { laidFor = null; return; }
    if (laidFor === place) return;
    laidFor = place;
    setTimeout(() => {                                         // … and its mark is brought into sight, if it is not
      const q = place && laidFor === place && narrow() && scene ? marked : null;
      if (q && (!q.seen || q.y > footY(body.clientHeight) - 26 || q.y < buttonsFoot() + 22 || q.x < 14 || q.x > body.clientWidth - 14)) { scene.setLeo({ look: lookAt(place) }); press(false); }
    }, 300);
  }
  // ───────────────────────── a view without a panel ─────────────────────────
  /** The panel goes with the picture of a view that has none, and comes with the next one that has one: put away or not, and the sheet at the height, as the reader left it. A part that was open is closed (keepPart). Told at
   *  each change of view, before anything is drawn for it. -> whether the panel was there until now */
  function panel() {
    const c = document.body.classList, had = !c.contains("ng-none"), has = !none(), on = document.activeElement;
    if (had === has) return had;
    // (the keyboard's place is never in what is gone: it goes to the button of the view)
    if (!has && on && (col.contains(on) || on === edge || on.closest(".now-panel"))) {
      const row = $(".hso-row.rungs", document), to = (row && ([...row.querySelectorAll(`[data-rung="${inFront()}"]`), $(".hp-pill", row)].find(e => e && e.offsetWidth))) || $(".hso-time .ht-slider", body);
      if (to) to.focus({ preventScroll: true, focusVisible: on.matches(":focus-visible") });
    }
    c.toggle("ng-none", !has);
    setSheet(sheet.h); skipTo(); askReadings();
    flank.back = has && !flank.away && !sheeted();             // (told once its words stand: rung)
    return had;
  }
  /** What the way past the bar is called, and where it goes (build). */
  const skipTo = () => { skip.textContent = hushed() || none() ? "Skip to the line of time" : "Skip to the present"; };

  /** The view again where the lines at the left have changed: L1 stands beside them (js/hsoview.js, cardLeft). */
  const refit = () => { if (scene && !onGlobe()) scene.redraw(); };

  // ───────────────────────── the state of the day, at the left ─────────────────────────
  function render() {
    if (!col) return;
    const onFold = !!document.activeElement && document.activeElement.classList.contains("ng-fold");   // the keyboard stays on it when it is drawn again
    const m = state(), v = view(), k = inFront(), turned = k !== linesOf, { say: said, lines: rows } = told(m, v);
    const top = $(".ng-top", col), list = $(".ng-rows", col);
    linesOf = k; N.look(scene ? scene.rung : k);                            // (what one view's lines alone are made of is asked for while it is open: js/hso-now.js)
    if (none()) { clearTimeout(looksAgain); top.setAttribute("aria-live", "off"); put(top, ""); put(list, ""); inPanel(m); return; }   // (nothing of the view before stays in it, neither to be read aloud nor to be seen when the panel comes back)
    col.setAttribute("aria-label", (v.away && NAMES[k]) || "The present");
    top.setAttribute("aria-live", (moved && !turned) || hushed() ? "off" : "polite");    // (the strip says the time while it is moved, and under a quiet lens nothing of it is said. Another view is told politely: its sentence is)
    const shut = folded(), words = shut ? "Show the lines of the present" : "Hide these lines";
    put(top, `<h2 class="ng-say">${esc(moved ? toldAt(m, v) : said)}</h2>`
      + `<button type="button" class="ng-fold" data-ng="fold" aria-expanded="${!shut}" aria-label="${words}" title="${words}"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="${shut ? "M2.5 4.5 6 8l3.5-3.5" : "M2.5 7.5 6 4l3.5 3.5"}"/></svg></button>`
      + (moved && !shut ? `<p class="ng-at">Below, the present</p>` : ""));
    reserve($(".ng-say", top), v, m, turned);
    if (onFold && document.activeElement !== $(".ng-fold", top)) $(".ng-fold", top).focus({ preventScroll: true });
    col.classList.toggle("then", moved); col.classList.toggle("shut", shut);
    const had = list.contains(document.activeElement) ? document.activeElement.dataset.row || "all" : null;
    // (opens: the part behind a line. A line without one is no button)
    const row = (key, inside, cls = "", opens = key, title = "") => `<li${key === "all" ? ' class="ng-all"' : ""}>${opens ? `<button type="button" data-row="${key}" data-part="${opens}" class="${cls}" aria-expanded="${opened === opens}"` : `<div data-row="${key}" class="ng-fact ${cls}"`}${title ? ` title="${esc(title)}"` : ""}>${inside}${opens ? "</button>" : "</div>"}</li>`;
    put(list, rows.map(r => row(r.key, `<span>${r.name}</span><b>${value(r.value)}</b>${r.small || r.wait ? `<small>${markup(r.small)}</small>` : ""}`, r.warn ? "warn" : r.wait ? "wait" : "", r.opens, r.title)).join("") + row("all", `<span>All readings</span><small>${esc(W.updated(m))}</small>`));
    if (had && shut) backTo($(".ng-fold", top)).focus({ preventScroll: true });   // (a far view opens with its lines folded: the keyboard goes to the button that opens them)
    else if (had && !list.contains(document.activeElement)) ($(`button[data-row="${had}"]`, list) || $("button", list)).focus({ preventScroll: true });
    if (opened === "aurora") auroraPart(m, v);
    else inPanel(m);
    key(v);
    aheadSwitch();
    if (!hushed()) fitLines(top, list, turned);
    // (where a second line beside another view had to go for want of room, the pointer reads it on its line: it says whose number that is)
    if (v.away && !hushed()) for (const r of rows) { const e = $(`[data-row="${r.key}"]`, list), q = $("small", e), t = [q && q.textContent && list.offsetHeight && !q.offsetHeight ? q.textContent : "", r.title].filter(Boolean).join(". "); if (e.title !== t) e.title = t; }
    // (what a planet's and the Moon's lines are made of comes with the view's own tables, and nothing here is told when: a line that waits is looked at again each second)
    clearTimeout(looksAgain);
    if (v.away && !BESIDE.includes(k) && typeof V[k] === "function" && !document.hidden && rows.some(r => r.wait)) looksAgain = setTimeout(render, 1000);
    fitSheet(); fitSide();
    body.style.setProperty("--ng-part", `${col.offsetTop + top.offsetTop + top.offsetHeight + 14}px`);   // the opened part starts under the sentence
  }
  let looksAgain = 0;
  let linesOf = null;                                          // the view whose lines stand there
  /** While the time is moved the sentence keeps the height of the longest it can have, so that the lines under it stand still. So they do from one of the other views near Earth to the next, and from a far one to the
   *  next where their lines stand open: each has the height of the longest of their sentences. */
  let tallest = { key: "", h: 0 }, kin = { of: "", says: [] };
  function reserve(h2, v, m, turned) {
    if (narrow() || !(moved || v.away) || (folded() && side() === "far")) { h2.style.minHeight = ""; return; }
    const B = 3 * H, byKp = !v.away || BESIDE.includes(inFront()) || !V.farAt;   // (the other views' sentences of a moved time are their own, and not known beforehand: the tallest so far counts)
    const says = moved && byKp ? [...new Set([...N.kpBlocks(now()).map(b => b.t), ...(N.data.kpFc || []).map(b => b.t)])].map(t => W.sentenceAt(t + B / 2, N.kpAt(t + B / 2), v, m)) : [h2.textContent];
    if (v.away) {
      if (!moved || turned || kin.of !== side()) kin = { of: side(), says: (side() === "near" ? [...BESIDE, "moon"] : DISTANT).map(k => { const d = typeof V[k] === "function" ? added(k, m) : null; const q = d ? V[k](m, d) : null; return q ? q.say : ""; }) };   // (the present's, as they were when the time was moved)
      says.push(...kin.says);
    }
    const longest = says.sort((a, b) => b.length - a.length).slice(0, 4), key = `${h2.clientWidth}|${innerWidth}|${innerHeight}|${longest.join("|")}`;
    if (tallest.key !== key) {
      const probe = h2.cloneNode();
      probe.style.cssText = `position: absolute; visibility: hidden; width: ${h2.clientWidth}px`;
      h2.after(probe);
      tallest = { key, h: Math.max(moved && !byKp && !turned ? tallest.h : 0, ...longest.map(s => { probe.textContent = s; return probe.offsetHeight; })) };
      probe.remove();
    }
    h2.style.minHeight = `${tallest.h}px`;
  }
  /** The lines end above the strip of time (in the other views, above the time bar, with room for "Below, the present", which comes over them when the time is moved). Where the day has more to say than the screen has room,
   *  they close up, then leave out their second lines. Beside another view those say whose numbers these are: at most the last three go, and where that does not make room all of them stand. What still does not fit is reached by
   *  scrolling. Looked at again when the words or the screen change, and not while the time is moved: they stay as they are then. (To a finger, Play reaches 7 px over the strip, and 11 px over the other views' time bar.) */
  const SPARE = ["spare-1", "spare-2", "spare-3"];
  let fitted = "";
  function fitLines(top, list, turned = false) {
    if (narrow() || lowQ.matches || opened || folded()) { if (fitted) { fitted = ""; col.classList.remove("tight", ...SPARE, "brief"); list.style.maxHeight = ""; } return; }
    const room = body.clientHeight - (onGlobe() ? (quiet.u ? strip.track.offsetHeight : strip.height) + (touchQ.matches ? 8 : 6) : touchQ.matches ? 73 : 70) - (col.offsetTop + list.offsetTop), is = `${room}|${body.clientWidth}|${list.textContent}`;
    if (is === fitted) return;
    fitted = is; list.style.maxHeight = "";
    const fits = (h) => ["", "tight", ...(onGlobe() ? ["brief"] : [...SPARE, "tight"])].some(c => { col.classList.toggle("tight", !!c); for (const q of [...SPARE, "brief"]) col.classList.toggle(q, c === q); return list.offsetHeight <= h; });
    if (!moved || turned) (!onGlobe() && !moved && fits(room - 22)) || fits(room);
    if (list.offsetHeight > room) list.style.maxHeight = `${Math.max(room, 60)}px`;
  }
  /** The parts of the Now panel (js/hso-now.js, its sections) behind each line, and their titles. */
  const PARTS = {
    wind: [["wind", "mp"], "Solar wind"], ahead: [["cond", "alerts"], () => W.aheadName(state())], day: [["geo"], "Last 24 hours"],
    sun: [["sun"], "Radio and radiation"], craft: [["mp", "craft"], "Magnetopause and spacecraft"], all: ["all", "All readings"],
    // beside the other views (js/now-views.js): with no section of that panel a part has this page's words alone
    cmes: [[], "Solar eruptions (CMEs)"], flares: [["sun"], "Flares"], regions: [[], "Active regions"], radiation: [["cond", "sun"], "Radiation"], mp: [["mp"], "Magnetopause and bow shock"], ring: [["geo"], "Ring current"],
  };
  /** The part of that name, its title a text: of those above, or of js/now-views-far.js. null: no such part. */
  function partOf(k) {
    const q = PARTS[k] ? PARTS[k] : V.farParts && V.farParts[k] ? [[], () => { const m = state(), d = added(inFront(), m); return d ? V.farParts[k].title(m, d) : ""; }] : null;
    return q && [q[0], typeof q[1] === "function" ? q[1]() : q[1]];
  }
  /** Another view has other lines: a part that none of them opens is closed, without moving the keyboard's place. So is every part where a quiet lens has no lines at all, or the view no panel. One that stays open has the title that it has here. */
  function keepPart() {
    if (!opened) return;
    if (hushed() || none() || (opened !== "all" && !told(state(), view()).lines.some(q => q.opens === opened))) {
      const on = document.activeElement, had = !!on && !!on.closest(".now-panel:not(.ng-signs)");   // (the keyboard was in it: to the button over the lines. A view without a panel has its own place for it: panel)
      open(opened, true);
      if (had && !hushed() && !none()) { const to = backTo($(".ng-fold", col)); if (to && to.offsetWidth) to.focus({ preventScroll: true }); }
      return;
    }
    const [keys, title] = partOf(opened) || [];
    if (title && title !== titled) N.show(keys, titled = title);
  }
  let titled = "";                                             // what the opened part is called
  /** Opens the part behind a line, or closes it. The keyboard goes with it: to the part's Close button, and back to the line. still: it stays where it is. */
  function open(k, still = false) {
    const was = opened, mark = was === "day" && fromMark ? chosen : null;
    opened = opened === k ? null : k; chosen = null; fromMark = false;
    col.classList.toggle("open", !!opened);
    const [keys, title] = (opened && partOf(opened)) || [null, ""];
    if (opened === "craft" || opened === "all") window.dispatchEvent(new Event("hso-craft"));   // (js/hso-live.js asks for the spacecraft's positions, if it has not)
    N.show(keys, titled = title);
    part.hidden = opened !== "aurora";
    render(); refit();
    if (still) return strip.draw();
    const to = opened ? $(opened === "aurora" ? ".ng-det .np-fold" : ".now-panel:not(.ng-det) .np-fold", body) : $(`[data-part="${was}"]`, col);
    if (!opened && mark && onGlobe() && strip.focus(mark)) return strip.draw();   // (it was opened by its mark on the strip)
    if (to) (opened ? to : backTo(to)).focus({ preventScroll: true });
    strip.draw();
  }

  // ── the Aurora part: the place, what is drawn, and the towns in sight. Built once, so what is typed stays ──
  const DOI = "https://doi.org/10.1002/2015SW001320", TIPS = "https://www.spaceweather.gov/content/tips-viewing-aurora", LINK = 'target="_blank" rel="noopener noreferrer"';
  const AURORA_HTML = `<div class="np-h np-one"><b>Aurora</b><button type="button" class="np-fold" data-ng="shut" title="Close (Esc)" aria-label="Close">×</button></div>
    <form class="ng-form"><label for="ng-place">A place: ${touchQ.matches ? "tap" : "click"} the globe, or type a town or latitude and longitude</label>
      <span><input id="ng-place" ${touchQ.matches ? `autocapitalize="words" autocorrect="off" enterkeyhint="go"` : `list="ng-towns"`} autocomplete="off" spellcheck="false" placeholder="Edmonton, or 52.4, −113.5" aria-describedby="ng-bad"><button type="submit">Show</button></span>${touchQ.matches ? `<div class="ng-near" role="group" aria-label="Towns" hidden></div>` : ""}
      <datalist id="ng-towns">${A.TOWNS.concat(A.MORE).map(t => t[0]).sort((a, b) => a.localeCompare(b)).map(t => `<option value="${t}"></option>`).join("")}</datalist>
      <em class="ng-bad" id="ng-bad" role="alert"></em></form>
    <div class="ng-pl" data-t="place" hidden></div><p data-t="time"></p><p data-t="sight"></p><p data-t="power"></p><p class="np-n" data-t="green"></p>
    <p class="np-n">Solid line: how far toward the equator the aurora is forecast to stand overhead. It runs where that chance falls to ${A.AURORA_AT} %, and only where there is such an edge over 1,000 km or more. The forecast's grid has cells of 1°, about 110 km.</p>
    <p class="np-n">Dashed line: ${A.SIGHT_DEG}° (about 900 km) from where that chance is ${A.AURORA_AT} %, the rule of <a href="${DOI}" ${LINK}>Case et al. (2016)</a>. It agreed with 91 % of the reports by aurora watchers from March and April 2015. Both lines are drawn where the Sun is 6° or more below the horizon, now and at the forecast's time. They are drawn smooth, at most half a degree from where the forecast's cells put them. Cloud is not in them.</p>
    <p class="np-n" data-t="ahead"></p>
    <label class="ng-ck" data-ahead hidden><input type="checkbox" data-ng-ahead><span>Show the dotted line</span></label>
    <p class="np-n">The cameras' newest pictures lie over the forecast. A ring round a camera shows how much cloud the nearest airport reports. The thick part of the ring is the part of the sky that is covered. Without a report there is no ring.</p>
    <p class="np-n">The cloud forecast for a place you choose comes from <a href="https://open-meteo.com/" ${LINK}>Open-Meteo.com</a>. For it the place is sent there, rounded to 0.25° of latitude and longitude. <a href="${TIPS}" ${LINK}>NOAA's tips on viewing the aurora</a></p>`;
  /** On a narrow screen no line ends between a number and its sign. */
  const whole = (s) => (touchQ.matches ? s.replace(/(\d) %/g, "$1\u00a0%").replace(/\bKp (\d)/g, "Kp\u00a0$1") : s);
  function auroraPart(m, v) {
    const side = v.south ? -1 : 1, other = moved ? { ms: shownMs, kp: N.kpAt(shownMs), forecast: !!light.forecast(shownMs) } : null;
    const t = W.auroraPart(m, v, v.forecast ? A.townsInSight(v.forecast, side, m.t) : [], N.data.hp, other, aheadOf(side));
    for (const k of ["time", "sight", "power", "green", "ahead"]) { const el = $(`[data-t="${k}"]`, part); el.textContent = whole(t[k] || ""); el.hidden = !t[k]; }
    // on a phone the part covers the place's card: its lines stand here
    const at = $('[data-t="place"]', part), sky = place && sheeted() ? skyWords() : null, p = sky ? placeWords(sky) : null;
    at.hidden = !p;
    if (p) put(at, `${p.head ? `<p><b>${esc(p.head)}</b></p>` : ""}${[p.look, p.where, sky.say, sky.fell, p.cloud, p.differ, p.light, p.moon, p.tonight].filter(Boolean).map(s => `<p>${esc(s)}</p>`).join("")}`);
  }

  // ── what the sections of the Now panel do not hold: the last day's list, the CMEs on their way, the Sun's picture ──
  function inPanel(m) {
    const panel = $(".now-panel:not(.ng-det) .np-body", body), fill = filling(opened);
    if (!panel || !fill) { if (extra) extra.remove(); extraFor = null; return; }
    // (the panel makes its contents anew when a number changes, and with them this part's place in it: the part, where it was scrolled to and the keyboard's place in it stay)
    if (!extra) { extra = make("div", "ng-x"); extra.addEventListener("focusin", (e) => { extraFocus = e.target.dataset.do ? [e.target.closest("li").dataset.i, e.target.dataset.do] : null; }); document.addEventListener("focusin", (e) => { if (!extra.contains(e.target)) extraFocus = null; }); document.addEventListener("pointerdown", (e) => { if (!extra.contains(e.target)) extraFocus = null; }, true); }
    const box = panel.parentNode, at = extra.isConnected ? NaN : extraScroll, had = extraFocus;
    put(extra, fill(m));
    if (panel.firstChild !== extra) panel.prepend(extra);
    if (isFinite(at) && extraFor === opened) box.scrollTop = at;
    if (had && extraFor === opened && document.activeElement === document.body) { const b = $(`li[data-i="${had[0]}"] [data-do="${had[1]}"]`, extra); if (b) b.focus({ preventScroll: true }); }
    extraFor = opened; extraScroll = box.scrollTop;
    if (!box.dataset.kept) { box.dataset.kept = "1"; box.addEventListener("scroll", () => { if (extra.isConnected) extraScroll = box.scrollTop; }, { passive: true }); }
  }
  let extra = null, extraFor = null, extraFocus = null, extraScroll = 0;
  /** What a part says beside that panel's sections: a function of the state, or null. The hours of a CME and of a storm stand on the reader's own clock, and in UTC with it. */
  const filling = (k) => ({ day: dayPart, wind: W.windSays(state()) ? (m) => note(W.windSays(m)) : null, ahead: document.body.classList.contains("ng-leo") || !V.cmesPart ? (m) => `${!W.byUTC(m) && R.kpG((m.kpNext || {}).k) ? note(W.peakSays(m)) : ""}${cmePart(m)}` : (m) => `${listPart(V.hoursPart(m, { sun: inFront() === "sun" }))}${cmePart(m, V.cmesPart)}`, sun: sunPart,
    cmes: (m) => cmePart(m, V.cmesPart), flares: (m) => listPart(V.flaresPart(m)) + sunPart(m), regions: (m) => listPart(V.regionsPart(m)), radiation: (m) => listPart(V.radiationPart(m)), mp: (m) => listPart(V.magnetopausePart(m)), ring: (m) => listPart(V.ringPart(m)) })[k]
    || (k && V.farParts && V.farParts[k] ? (m) => { const d = added(inFront(), m); return d ? V.farParts[k].html(m, d) : ""; } : null);
  /** js/now-views.js's lists as markup: { list: [{ text, more }], note: [sentences], link: { url, text } }. */
  const listPart = ({ list = [], note: says = [], link = null }) => (list.length ? `<ul class="ng-ev">${list.map(x => `<li><span>${markup(x.text)}</span><em>${markup(x.more)}</em></li>`).join("")}</ul>` : "")
    + says.map((x, i) => `<p class="np-n">${markup(x)}${link && i === says.length - 1 ? ` <a href="${esc(link.url)}" ${LINK}>${esc(link.text)}</a>` : ""}</p>`).join("");

  // ── the last day's list: each event with its sign, its line and time, and, opened, what it is (js/now-events.js) ──
  let chosen = null, fromMark = false;               // the event that is opened; whether its mark on the strip opened it
  /** A click on a mark of the strip: the part "Last 24 hours" with that event opened and in sight. The time stays. */
  function openEvent(e) {
    if (opened !== "day") open("day");
    openSigns(false);
    chosen = e; fromMark = true;
    render(); strip.draw(); toEvent();
  }
  /** The opened event into the part's sight, under its title, and the keyboard on it. The part alone is scrolled. */
  function toEvent() {
    const li = $(".ng-ev li.on", body), box = li && li.closest(".now-panel");
    if (!box) return;
    const top = li.getBoundingClientRect().top - box.getBoundingClientRect().top - $(".np-h", box).offsetHeight - 8, over = li.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom + 12;
    if (top < 0 || over > 0) box.scrollTop += top < 0 ? top : Math.min(top, over);
    $("button", li).focus({ preventScroll: true });
  }
  /** A click in the list: on an event's line, or on its button for the moment. */
  function inList(b) {
    const e = state().events[b.closest("li").dataset.i];
    if (!e) return;
    if (b.dataset.do === "moment") {
      if (strip.picked && E.again([e], strip.picked)) { strip.home(); return render(); }
      if (narrow()) open("day");                               // (there the part lies over the strip and most of the globe)
      strip.show(e); render();
    } else { const same = !!E.again([e], chosen); chosen = same ? null : e; fromMark = false; render(); strip.draw(); if (!same) toEvent(); }
  }

  // ── the key of the marks: a small card over the strip, or a sheet on a phone. It is there on a day without events, too ──
  let signsEl = null, signsBy = null;
  const inBz = (s) => esc(s).replace(/\bBz\b/g, "B<sub>z</sub>");
  function openSigns(on, by = null) {
    if (!on && (!signsEl || signsEl.hidden)) return;
    if (!signsEl) {
      signsEl = make("section", "now-panel ng-det ng-signs", "What the marks mean"); signsEl.setAttribute("role", "dialog"); signsEl.dataset.sceneClear = "";
      signsEl.innerHTML = `<div class="np-h np-one"><b>What the marks mean</b><button type="button" class="np-fold" data-ng="unsign" title="Close (Esc)" aria-label="Close">×</button></div>
        <ul>${E.KEY.map(k => `<li>${E.svg(k.sign, k.level, scaleColor)}<span><b>${inBz(k.name)}</b> ${inBz(k.what)}</span></li>`).join("")}</ul>
        <p class="ng-lvs"><span>A filled mark has a level on NOAA's scales. For a flare it is the level of its radio blackout.</span><span>${[1, 2, 3, 4, 5].map(l => `<i class="np-lv up" style="--c:${scaleColor(l)}${l >= 5 ? ";--lv-ink:#fff" : ""}">${l}</i>`).join("")}</span><span>minor to extreme</span></p>
        <dl>${E.ROWS.map(([a, b]) => `<dt>${inBz(a)}</dt><dd>${inBz(b)}</dd>`).join("")}</dl>
        <p class="np-n">${touchQ.matches ? "Tap" : "Click"} a mark on the strip for what that event is and does. <a href="${E.PAGE.scales.url}" ${LINK}>${esc(E.PAGE.scales.text)}</a></p>`;
      for (const ev of ["pointerdown", "wheel"]) signsEl.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
      body.append(signsEl);
      document.addEventListener("pointerdown", (e) => { if (!signsEl.hidden && !signsEl.contains(e.target) && !e.target.closest(".ng-events")) HsoDevice.after(e, () => openSigns(false)); }, true);
    }
    signsEl.hidden = !on;
    $(".ng-events", strip.el).setAttribute("aria-expanded", String(on));
    if (on) { signsBy = by; $(".np-fold", signsEl).focus({ preventScroll: true }); }
    else { const had = signsEl.contains(document.activeElement) || document.activeElement === document.body; if (had && signsBy) signsBy.focus({ preventScroll: true }); signsBy = null; }
  }
  const note = (s) => `<p class="np-n">${markup(s)}</p>`;
  function dayPart(m) {
    const L = m.events, was = isFinite(looked) ? `<li class="ng-was"><span>${esc(W.lookedText(looked, m.t))}</span></li>` : "", k = L.findIndex(e => e.t <= looked);
    if (!L.length) return note(W.quietDay(m));
    const on = E.again(L, chosen), at = strip.picked && E.again(L, strip.picked);
    const li = L.map((e, i) => `${i === k ? was : ""}<li data-i="${i}" class="${e === on ? "on" : ""}"><button type="button" data-do="what" aria-expanded="${e === on}">${E.svg(E.sign(e), E.level(e), scaleColor)}<span>${inBz(e.text)}</span><em>${esc(e.time)}${e.utc ? "" : "\u00a0UTC"}, ${esc(e.src)}</em><kbd aria-hidden="true" title="The key ${i + 1} on the strip of time">${i + 1}</kbd></button>${e === on ? whatItIs(e, e === at) : ""}</li>`);
    return `<ol class="ng-ev ng-list">${li.join("")}${k < 0 ? was : ""}</ol>`;
  }
  function whatItIs(e, shown) {
    const { says, links } = E.explain(e);
    return `<div class="ng-what">${says.map(s => `<p>${inBz(s)}</p>`).join("")}<p class="ng-more"><button type="button" data-do="moment">${shown ? "Back to now" : "Show this moment"}</button>${links.map(l => `<a href="${esc(l.url)}" ${LINK}>${esc(l.text)}</a>`).join("")}</p></div>`;
  }
  function cmePart(m, words = W.cmePart) {
    const { list, note: said } = words(m), by = (x) => (x.link ? `<a href="${esc(x.link)}" ${LINK}>NASA DONKI</a>` : "NASA DONKI");
    return (list.length ? `<ul class="ng-ev">${list.map(x => `<li><span>${esc(x.text)}</span><em>${x.runs}, ${by(x)}</em></li>`).join("")}</ul>` : "") + note(said);
  }
  function sunPart(m) {
    sunPicture.want();
    const { url, t, failed } = sunPicture;
    return !url ? note(failed ? "No picture of the Sun has come." : "Asking NOAA for the Sun's picture.")
      : `<figure class="ng-sun"><img src="${esc(url)}" alt="The Sun in extreme ultraviolet"><figcaption>${t ? `The Sun at 19.5 nm, ${R.when(t, m.t)} UTC. GOES SUVI, NOAA.` : "The Sun at 19.3 nm. SDO, NASA."}</figcaption></figure>`;
  }
  /** The newest picture of the Sun that NOAA lists (GOES SUVI, 19.5 nm, about 700 kB), else SDO's (19.3 nm, 46 kB). Asked for only
   *  while its part is open, every 15 minutes at most; after a failure of both again after one. Where NOAA refuses and names a time (Retry-After, js/now-rules.js), its list is not asked for before that. */
  const sunPicture = {
    url: "", t: null, failed: false, asked: -Infinity, rest: 0,
    async want() {
      if (document.hidden || now() - this.asked < 15 * MIN) return;
      this.asked = now();
      const SWPC = "https://services.swpc.noaa.gov", LISTED = /^\/images\/animations\/suvi\/primary\/195\/or_suvi-l2-ci195_g\d\d_s(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z_e[\dTZ]+_v[\d-]+\.png$/;
      const load = (url, t) => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok({ url, t, failed: false }); im.onerror = no; im.src = url; });
      try {
        if (R.restLeft(this.rest, now())) throw new Error("NOAA is left alone for now");
        const r = await fetch(`${SWPC}/products/animations/suvi-primary-195.json`, { credentials: "omit", cache: "no-cache", signal: AbortSignal.timeout(15000) });
        if (!r.ok) this.rest = now() + R.retryAfter(r.headers, now());
        const last = (r.ok ? await r.json() : []).map(x => LISTED.exec(x && x.url)).filter(Boolean).pop();
        if (!last) throw new Error("NOAA lists no picture");
        const [path, y, mo, d, h, mi, s] = last;
        Object.assign(this, await load(SWPC + path, Date.UTC(+y, mo - 1, +d, +h, +mi, +s)));
      } catch (e) {
        const sdo = `https://sdo.gsfc.nasa.gov/assets/img/latest/latest_512_0193.jpg?b=${Math.floor(now() / (15 * MIN))}`;
        await load(sdo, null).then(x => Object.assign(this, x), () => { this.failed = !this.url; this.asked = now() - 14 * MIN; });
      }
      soon();
    },
  };

  // ───────────────────────── one place ─────────────────────────
  let toTop = false;                                           // (a card that is hidden cannot be scrolled: seat() does it, once it stands)
  function setPlace(p) {
    if (p && p !== place) { toTop = true; if (narrow() && sheet.at === 2) toRest(1); }   // another place is read from its top, with the globe in sight
    place = p; card.hidden = !p || card.hidden;
    if (!p) { cloudFc.rest(); seats.close(); $(".ng-more-of", card).open = false; document.body.classList.remove("ng-offkey"); lay(); }
    render(); strip.draw();
    if (scene) scene.redraw();
  }
  /** The sky an airport within 35 km reports, { sky, state, station, km, t }, or null. No report is asked for because of a place: one counts only
   *  where it is here already, asked for with those of all cameras and all named towns (js/airsky.js). */
  const reported = () => (scene && scene.airSky ? scene.airSky.near(place.lat, place.lon, shownMs) : null);
  /** NOAA's Kp for the time shown and what the oval typical for it means there, where no forecast stands; null without a Kp. */
  function typical() {
    const kp = N.kpAt(shownMs);
    return kp && scene ? { ...kp, o: A.ovalPlace(place.lat, place.lon, shownMs, kp.kp, scene.starkov) } : null;
  }
  /** The night that runs or comes there, worked out once a minute and with each new forecast of NOAA's. */
  let night = null;
  function tonight() {
    if (moved || !scene) return null;
    const m = Math.floor(now() / MIN), kp = N.kpAt(now());
    if (!night || night.place !== place || night.m !== m || night.fc !== N.data.kpFc || night.kp !== (kp && kp.kp)) {
      night = { place, m, fc: N.data.kpFc, kp: kp && kp.kp, is: A.tonight(place.lat, place.lon, now(), N.kpAt, scene.starkov) };
      if (night.is) night.is.none = !(N.data.kpFc || []).length;   // (without a forecast the present's Kp alone speaks: that is no night)
    }
    return night.is;
  }
  /** The weather forecast for the place, in words and hours (js/now-words.js, clouds): asked for by seat(), while the card is on show. */
  const cloudFc = NowClouds.create({ now, changed: () => soon() });
  let nightHere = { key: "", is: null };                       // the night at the place for the time shown, worked out every five minutes of it
  function skyWords() {
    const sky = cloudFc.of(place.lat, place.lon), key = `${place.lat}|${place.lon}|${Math.floor(shownMs / (5 * MIN))}`;
    if (nightHere.key !== key) nightHere = { key, is: A.nightOf(place.lat, place.lon, shownMs) };
    const w = W.clouds(sky, { t: shownMs, now: now(), night: nightHere.is, clock });
    return w && { ...w, sky };
  }
  /** Whether the card speaks of the aurora: where the readings stand, and where the aurora is on the globe. Somebody who came for the weather reads the weather of the place. */
  let lit = true;
  function placeWords(sky = null) {
    const f = lit ? light.forecast(shownMs) : null;
    return W.place(A.place(f, place.lat, place.lon, shownMs), { at: f ? f.at : null, t: shownMs, now: now(), clock, rep: reported(), then: moved && !!scene && !!scene.airSky && scene.airSky.asked(place.lat, place.lon), typical: f || !lit ? null : typical(), night: lit ? tonight() : null, sky, aurora: lit });
  }
  /** Whether the reader's language region measures in Fahrenheit: the United States, its territories, and the few others. (By the browser's own way to write numbers; nothing is asked.) */
  const inF = /-(US|PR|GU|VI|AS|MP|UM|BS|BZ|KY|PW|FM|MH|LR)\b/i.test(new Intl.NumberFormat().resolvedOptions().locale);
  // (the buttons stand on the card, not in what is scrolled: they are always at its top)
  const CARD_HTML = `<button type="button" class="ng-grip" aria-label="Move this card" title="Drag the card by its top. With the keyboard: the arrow keys. Home or a double-click puts it back beside its place."><i></i></button>
    <button type="button" class="ng-off" data-ng="unplace" aria-label="Close this place" title="Close (Esc)"><svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 2.5l9 9M11.5 2.5l-9 9"/></svg></button>
    <div class="ng-in"><div class="ng-tab"><canvas class="ng-sky" role="img"></canvas><p class="ng-ph"><b></b></p></div>
    <div aria-live="polite"><p class="ng-wl"><i></i><span></span><em></em></p><p class="ng-pv"></p></div>
    <div class="ng-hrs" role="img" hidden></div><p class="ng-look"></p><p data-t="differ"></p><p class="ng-by"></p>
    <details class="ng-more-of"><summary>Details</summary><p data-t="where"></p><p data-t="sky"></p><p data-t="fell"></p><p data-t="cloud"></p><p data-t="light"></p><p data-t="moon"></p><p data-t="tonight"></p><p data-t="marks"></p><p class="ng-ps"></p><p data-t="sent"></p></details></div>`;
  /** Takes the place away: its button, Esc, a click on its mark, or on the dark beside the globe. The keyboard goes back to the line of the aurora. */
  function dropPlace() {
    const on = card.contains(document.activeElement);
    setPlace(null);
    const to = on && (hushed() ? $(".hv-btn", document) : backTo($('[data-row="aurora"]', col)));
    if (to && to.offsetWidth) to.focus({ preventScroll: true });
  }
  /** The card's words and pictures, and its place (js/now-seat.js), once a frame. q: the mark on the figure; seen: it is on the side of the globe in front. */
  function seat(q, seen, V) {
    marked = { x: q[0], y: q[1], seen };
    if (seats.waits(place, q, seen)) { card.hidden = true; cloudFc.rest(); return; }   // (no card stands: nothing is asked, not even again after a failure)
    if (!card.hidden && !document.hidden) cloudFc.want(place.lat, place.lon);
    const sky = skyWords(), rep = reported(), t = shownMs, present = Math.abs(t - now()) < H, p = placeWords(sky), town = place.name ? place : A.townNear(place.lat, place.lon, 60, true), where = A.degText(place.lat, place.lon), f = lit ? light.forecast(t) : null;
    const say = (s, text) => { const el = $(s, card); if (el.textContent !== text) el.textContent = text; el.hidden = !text; }, title = (el, text) => { if (el.title !== text) el.title = text; };
    $("[aria-live]", card).setAttribute("aria-live", strip.held ? "off" : "polite");
    say(".ng-ph b", town ? town.name : where); say(".ng-pv", p.head);
    // the weather: in a sign and a few words, by the hour, and over the drawn sky
    const drawn = NowWeather.sky(sky.sky.hours, rep, W.reads(rep), t), g = W.glance(sky, { t, clock, rep, present }), T = W.cold(sky, window.WeatherLayer ? WeatherLayer.own.deg === "F" : inF), wl = $(".ng-wl", card), hrs = $(".ng-hrs", card), day = (ms) => A.sunHeight(place.lat, place.lon, ms) > A.SET;
    put($("i", wl), g.sign ? NowWeather.svg(g.sign, sky.night ? !sky.night.dark && day(t) : day(t)) : ""); say(".ng-wl span", g.say); say(".ng-wl em", T ? T.say : "");
    title($("span", wl), g.title); title($("em", wl), T ? T.title : "");
    const row = W.row(sky, { t, now: now(), clock, sun: day, us: window.WeatherLayer ? WeatherLayer.own.deg === "F" : inF, rep });
    hrs.hidden = !row && !sky.asked; hrs.classList.toggle("wait", !row);
    if (row) {
      const C = row.cells, x = (ms) => { const i = C.findIndex(c => ms < c.to); return i < 0 ? C.length : i + clamp((ms - C[i].from) / (C[i].to - C[i].from), 0, 1); }, b = p.best;
      hrs.setAttribute("aria-label", `${row.about}${p.look ? ` ${p.look}` : ""}`);
      put(hrs, NowWeather.row({ cells: C, best: b && { from: x(b.from), to: x(b.to), title: p.look } }));
    }
    say(".ng-look", p.look); say('[data-t="differ"]', p.differ);
    const [before, name, after] = W.smallLine(drawn && drawn.from, sky, { own: !!clock(t), hours: /\d:\d\d/.test(`${p.look} ${g.say}`) });
    $(".ng-by", card).hidden = !before;
    put($(".ng-by", card), name ? `${esc(before)}<a href="https://open-meteo.com/" ${LINK}>${esc(name)}</a>${esc(after)}` : esc(before));
    say('[data-t="where"]', p.where); say('[data-t="sky"]', sky.say); say('[data-t="fell"]', sky.fell); say('[data-t="cloud"]', p.cloud); say('[data-t="light"]', p.light); say('[data-t="moon"]', p.moon); say('[data-t="tonight"]', p.tonight);
    say('[data-t="marks"]', p.best && row ? W.MARKED : ""); say(".ng-ps", `${p.note}${drawn ? ` ${W.DRAWN}` : ""}`); say('[data-t="sent"]', `${town ? `This place: ${where}. ` : ""}${sky.sky.hours ? W.cloudsBy(sky.sky) : ""}`.trim());
    if (card.hidden) { card.hidden = false; requestAnimationFrame(() => scene.redraw()); }   // the names on the globe keep off it, too
    const X = f || (lit && N.kpAt(t) ? light.typical(V) : null), pic = $(".ng-sky", card), told = W.skySays(drawn, t, { now: now() });
    if (pic.getAttribute("aria-label") !== told) pic.setAttribute("aria-label", told);
    if (window.SKY_FROM && !strip.held) SKY_FROM.draw(pic, { lat: place.lat, lon: place.lon, ms: t, F: X && X.F, id: X ? X.id : "none", toward: p.toward, geo: V.geo, stars: stage && stage.stars, sky: drawn, when: W.drawnAt(sky, { t, now: now() }) });
    card.classList.toggle("low", sheeted()); card.classList.toggle("wx", !lit);
    if (toTop) { toTop = false; $(".ng-in", card).scrollTop = 0; }
    seats.frame(place, q, seen, V); lay();
    if (touchQ.matches) { const a = card.getBoundingClientRect(), b = keyEl.getBoundingClientRect(); document.body.classList.toggle("ng-offkey", !sheeted() && a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom); }
  }
  /** Where the card may stand beside its mark: under the views' buttons, over the key, and over the Aurora card where it would reach that; on a phone on its side in all of the globe's part of the screen, and what does
   *  not fit is scrolled to. (On such a low screen it can reach up beside the View button and the one for the full screen, and hangs under them where it would lie below one: they stand over its Close button.) */
  function roomFor(left, w) {
    const low = lowQ.matches, side = $(".hso-side.leo", body), o = body.getBoundingClientRect(), bar = low ? [...body.querySelectorAll(".hso-view, .stage-fs")].filter(e => e.offsetWidth).map(e => e.getBoundingClientRect()) : [];
    const rows = $(".hso-chips", body), head = !low && touchQ.matches && rows ? Math.max(96, rows.offsetTop + rows.offsetHeight + rows.offsetParent.offsetTop + 8) : 96;   // (the rows are taller to a finger)
    const keyed = body.clientHeight - strip.height - keyEl.offsetHeight - 9, over = touchQ.matches && keyed - head < 350;                       // (a tablet on its side: over the key, not cut short)
    return { edge: hushed() ? 8 : aside() ? 32 : low ? 306 : 8, column: low ? 0 : Math.round(Math.max(0, ...[...col.querySelectorAll(".ng-rows, .ng-top"), ...body.querySelectorAll(".now-panel")].map(e => (e.offsetWidth ? e.getBoundingClientRect().right - o.left : 0)))),
      head: low ? Math.max(6, ...bar.filter(r => r.left - o.left < left + w + 6 && r.right - o.left > left - 6).map(r => r.bottom - o.top + 6)) : head,
      foot: side && side.offsetWidth && left + w > side.offsetLeft - 8 ? side.offsetTop - 8 : low || over ? body.clientHeight - strip.height - 6 : keyed };
  }
  /** What a card there hides: the cameras, the edge of the aurora, and the lines at the left. */
  function hides([x, y, w, h], V) {
    const things = [...(scene.stationMarks || []).map(s => [s.x, s.y, 1]), ...light.edgePoints(V).map(s => [s[0], s[1], 0.4])];
    return (x < roomFor(x, w).column ? 6 : 0) + things.reduce((n, [a, b, much]) => n + (a > x - 6 && a < x + w + 6 && b > y - 6 && b < y + h + 6 ? much : 0), 0);
  }
  let seats = null;

  // ───────────────────────── the key beside the globe ─────────────────────────
  /** One key for every mark on the globe, and only for what is on it now: what the light is, the networks of the cameras by their colors, the minute of their
   *  pictures, the rings of the airport reports (js/airsky.js), and the magnetometers' squares and arrows (js/ground.js).
   *  What stands there from the start: the cameras with their rings, since cloud decides whether the aurora of the sentence can be seen, and all rings take
   *  one request. The magnetometers wait for a click on their card (Ground): their arrows are a second reading of the same storm, for those who know
   *  what they mean, they would cross the oval and its line, and a first night of them takes about 140 requests. */
  function key() {
    if (!keyEl || !scene) return;
    const f = light.forecast(shownMs), info = scene.auroraInfo ? scene.auroraInfo() : null, bits = [];
    if (scene.views && scene.views.oval !== false) {
      const o = f ? null : scene.ovalAt(scene.time), t = W.keyText({ forecast: f }, o && { kp: o.kp, assumed: o.kpFrom === "assumed" }, { t: now() });
      bits.push(t.oval ? `<span class="ng-oval">${esc(t.oval)}</span>` : `<span class="ng-pc"${t.title ? ` title="${esc(t.title)}"` : ""}><i class="gl"></i>${esc(t.chance)}${esc(t.time)}</span>`);
    }
    // the networks by the colors of the marks on the part of the globe in front of the reader
    const W0 = body.clientWidth, H0 = body.clientHeight - strip.height, inView = (scene.stationMarks || []).filter(q => q.x > 0 && q.x < W0 && q.y > 0 && q.y < H0), seen = new Set(inView.map(q => q.ink));
    const shot = info && info.sky && !noSky() ? /(\d\d:\d\d)/.exec(info.sky.sky || "") : null, nets = ((info && info.nets) || []).filter(n => seen.has(n.color));
    if (nets.length) bits.push(`<span class="ng-cams">${nets.map(n => `<span><i class="cam" style="--c:${esc(n.color)}"></i>${esc(n.name)}</span>`).join("")}${inView.some(q => q.imaging) && inView.some(q => !q.imaging) ? `<span><i class="cam hollow"></i>${W.HOLLOW}</span>` : ""}</span>`);
    const more = noSky() ? "" : W.camerasText(info && info.coming, !!shot);
    if (shot || more) bits.push(`<span>${[shot && `camera pictures, ${shot[1]} UTC`, more].filter(Boolean).join(", ")}</span>`);
    if (!strip.held) rings = info && info.air && info.air.on ? info.air.signs : [];   // (while the time is moved the rings stay as they were, and so does their row)
    const signs = rings;
    if (signs.length) bits.push(`<span class="ng-air"><span>${W.RINGS.what}</span>${signs.map(k => `<span>${AirSky.svg(k)}${W.RINGS[k]}</span>`).join("")}</span>`);
    const mag = scene.ground && scene.ground.keyWords();
    if (mag) bits.push(`<span class="ng-mags">${mag.any ? arrow(mag) : ""}<span>${esc(mag.any ? `${mag.says[0].toLowerCase()}${mag.says.slice(1)} ${mag.from}` : `magnetometers: ${mag.from[0].toLowerCase()}${mag.from.slice(1)}`)}</span>${mag.any && mag.none ? `<span><i class="gc-mk off"></i>without a value</span>` : ""}</span>`);
    const wx = scene.weatherInfo && scene.weatherInfo(); if (wx) bits[innerWidth < 700 ? "push" : "unshift"](WeatherCard.keyHtml(wx, innerWidth));   // (js/weather-card.js)
    const nat = scene.natureInfo && scene.natureInfo() ? NatureCard.keyHtml(scene.natureInfo()) : ""; if (nat) bits.push(nat);   // NATURE (js/nature-card.js)
    const io = scene.ionoInfo && scene.ionoInfo(); if (io) bits[innerWidth < 700 ? "push" : "unshift"](IonoCard.keyHtml(io, innerWidth));   // (js/iono-card.js)
    const sl = scene.satellitesInfo && scene.satellitesInfo(); if (sl) bits[innerWidth < 700 ? "push" : "unshift"](SatellitesCard.keyHtml(sl, innerWidth));   // (js/satellites-card.js)
    const html = bits.join("");
    caption({ wx, io, sl, nat });
    if (keyEl.dataset.html === html) return;
    put(keyEl, html);
    if (wx) WeatherCard.keyPaint(keyEl, wx);
    if (io) IonoCard.keyPaint(keyEl, io);
    const g = $(".gl", keyEl);
    if (g) g.replaceChildren(NowLight.key(NowStrip.bigness(body.clientWidth)));
  }
  /** On a phone the key is folded away. What stands of it, over the sentence, is one line: the scale of what is drawn, its name and its time. A press on it opens the whole key. */
  function caption({ wx, io, sl, nat }) {
    const caps = body.querySelectorAll(".ng-cap"), says = [], scale = (S) => (S ? `<canvas class="sc" width="256" height="1"></canvas>` : ""), f = light.forecast(shownMs);
    if (scene.views && scene.views.oval !== false) { const o = f ? null : scene.ovalAt(scene.time), t = W.keyText({ forecast: f }, o && { kp: o.kp, assumed: o.kpFrom === "assumed" }, { t: now() }); says.push(t.oval ? `<span>${esc(t.oval)}</span>` : `<span><i class="gl"></i>${esc(t.short.replace(/^green: c/, "C"))}</span>`); }
    if (wx) says.push(`<span class="wx">${scale(!wx.bad && wx.scale)}${esc(WeatherCard.caption(wx))}</span>`);
    if (io) says.push(`<span class="io">${scale(!io.bad && io.scale)}${esc(IonoCard.caption(io))}</span>`);
    if (nat) says.push(`<span>${NatureCard.caption(scene.natureInfo())}</span>`);
    if (sl && !sl.far) says.push(`<span>Satellites, approximate positions</span>`);
    const html = `${says.join("") || "<span>The Earth now</span>"}<b>Key<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2.5 3.8 5 6.3l2.5-2.5"/></svg></b>`;
    if (caps[0].dataset.html === html) return;
    for (const cap of caps) {
      put(cap, html);
      for (const [k, i] of [["wx", wx], ["io", io]]) { const cv = $(`.${k} canvas`, cap); if (cv && i && i.scale) WeatherCard.paint(cv, i.scale); }
      const g = $(".gl", cap); if (g) g.replaceChildren(NowLight.key(1, true));
    }
    if (narrow() && !sheet.held) fitSheet();
  }
  function openKey(on) { document.body.classList.toggle("ng-keyed", on); for (const c of body.querySelectorAll(".ng-cap")) c.setAttribute("aria-expanded", String(on)); if (scene) scene.redraw(); }
  const openStrip = (on) => { document.body.classList.toggle("ng-timed", on); const b = $(".ng-tl", body); if (b) b.setAttribute("aria-expanded", String(on)); if (on) strip.draw(); if (scene) scene.redraw(); };
  let rings = [];
  /** The cards at the right stand on the key, however many rows it has, and the towns' names on the globe keep off it. */
  const keyHeight = () => { const h = keyEl.offsetHeight; if (h) body.style.setProperty("--ng-key", `${h}px`); if (h && scene && onGlobe()) scene.redraw(); };

  /** The arrow of the magnetometers' key, as long as it is on the globe, and its nanoteslas. */
  const arrow = ({ len, nT }) => { const w = Math.round(Math.max(len, 8)); return `<span><svg width="${w + 2}" height="9" viewBox="0 0 ${w + 2} 9" aria-hidden="true"><path d="M1 4.5H${w - 4}" stroke="#f0f0fa" stroke-width="1.7" stroke-linecap="round"/><path d="M${w - 6} 1.4 ${w + 1} 4.5 ${w - 6} 7.6Z" fill="#f0f0fa"/></svg>${nT.toLocaleString("en-US")} nT</span>`; };

  /** The key again a moment after the globe has moved: other cameras may be in view. */
  let keyLater = 0;
  function keySoon() { if (!keyLater) keyLater = setTimeout(() => { keyLater = 0; key(); }, 250); }

  // ───────────────────────── a quiet lens: the globe, its key and one thin line of time ─────────────────────────
  /** js/hso.js says whether the readings stand ("hso-layers"). With any lens but Space weather the sentence, the lines and the charts go, and what they had opened with them. They stay in the page as they are and are
   *  only asked for again when they are due, once they are back (js/hso-now.js, rest). Nothing of them comes up over the globe meanwhile. */
  function setQuiet(on) {
    if (quiet.on === on) return;
    quiet.on = on;
    if (on) { openSigns(false); if (opened) open(opened, true); quiet.timed = document.body.classList.contains("ng-timed"); openStrip(false); }
    strip.el.classList.toggle("thin", on);
    if (scene && !calmQ.matches) for (const e of strip.el.querySelectorAll(".ng-track, .ng-play")) e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: "ease-in" });
    glide(); if (!on && quiet.timed && sideQ.matches && onGlobe()) openStrip(true); strip.draw(); askReadings();
  }
  /** On the way from the one to the other, also where the other views bring the lines back: the globe glides, the strip grows or sinks, the words fade, the sheet of a phone is drawn in or out. */
  function glide(still = calmQ.matches || !scene) {
    const c = document.body.classList, on = hushed(), from = [quiet.u, quiet.v], to = [quiet.on ? 1 : 0, on ? 1 : 0], t0 = performance.now();
    cancelAnimationFrame(quiet.gliding); cancelAnimationFrame(sheet.gliding); sheet.gliding = 0;
    c.toggle("ng-quiet", on); c.remove("ng-hushed");           // (hushed: they are gone)
    skipTo();
    if (!on) render(); else fitSide(still);
    const step = () => {
      const k = still ? 1 : Math.min(1, (performance.now() - t0) / 420), e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2, css = document.body.style;
      [quiet.u, quiet.v] = from.map((a, i) => a + (to[i] - a) * e);
      css.setProperty("--ng-u", quiet.u.toFixed(4)); css.setProperty("--ng-v", quiet.v.toFixed(4));
      if (narrow()) css.setProperty("--ng-lift", `${($(".ng-top", col).offsetHeight * quiet.v).toFixed(1)}px`);   // (so much of the sentence is out of the sheet)
      if (k === 1) c.toggle("ng-hushed", on);
      fitSheet();
      quiet.gliding = k < 1 ? requestAnimationFrame(step) : 0;
      if (k === 1) { render(); strip.draw(); }
      if (scene) scene.redraw();
    };
    step();
  }
  /** What only the readings need is asked for while they can be read: NOAA's other files, and DONKI's list. */
  function askReadings() { const off = hushed() || none(); N.rest(off); if (sun && !off && !document.hidden) sun.want(now()); }   // (that file asks DONKI again only when it is due)

  // ───────────────────────── full screen: what is not the picture fades while nobody moves ─────────────────────────
  let resting = 0;
  /** After six seconds without a move or a key the buttons, the cards and the key fade; the sentence, the lines, the globe and the
   *  strip stay. Not while the pointer rests on a card that is being read, and not while a part is open. */
  function rest() {
    clearTimeout(resting);
    document.body.classList.remove("ng-rest");
    if (!document.fullscreenElement) return;
    resting = setTimeout(() => { if (opened || body.querySelector(".hso-side:hover, .hso-view:hover, .ng-place:hover, .nat-card:hover")) rest(); else document.body.classList.add("ng-rest"); }, 6000);
  }
  document.addEventListener("fullscreenchange", rest);
  for (const e of ["pointermove", "pointerdown", "keydown", "wheel"]) document.addEventListener(e, () => { if (document.fullscreenElement) rest(); }, { capture: true, passive: true });

  // ── the page opens afresh after its two hours (js/hso-now.js, recenter): what is open is handed on, in this tab alone ──
  const HANDED = "helios-now-handed";
  let came = null;
  try { came = R.handed(sessionStorage.getItem(HANDED), now(), ["aurora", ...Object.keys(PARTS), ...Object.keys(V.farParts || {})]); sessionStorage.removeItem(HANDED); } catch (e) { /* it opens as it always does */ }
  N.busy = () => strip.busy() || strip.held || card.classList.contains("held");
  N.leaving = () => { try { sessionStorage.setItem(HANDED, JSON.stringify({ t: now(), rung: scene ? scene.rung : "leo", opened, place, hemi, held: sideHeld, card: seats && seats.wish })); } catch (e) { /* the same */ } };
  function takeUp() {
    if (!came) return;
    const c = came;
    came = null;
    if (c.rung !== scene.rung) scene.setRung(c.rung);
    if (c.place) { $("#ng-place", part).value = c.place.name || `${c.place.lat.toFixed(1)}, ${c.place.lon.toFixed(1)}`; setPlace(c.place); if (c.card) seats.wish = c.card; }
    if (c.held) { if (c.hemi !== hemi) turnTo(c.hemi); }
    else if (c.place) { hemi = c.place.lat < 0 ? "south" : "north"; scene.setLeo({ look: lookAt(c.place), still: true }); press(false); }
    const on = document.activeElement;
    if (c.opened && c.opened !== opened && !hushed() && !none() && (c.opened === "all" || told(state(), view()).lines.some(q => q.opens === c.opened))) { open(c.opened); if (on && on !== document.body) on.focus({ preventScroll: true }); else document.activeElement.blur(); }
  }

  // ───────────────────────── the page ─────────────────────────
  /** Everything drawn again in the next frame: after an answer, a new state, or a change of place. */
  let queued = false;
  function soon() {
    kept = null;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; render(); strip.draw(); if (scene && onGlobe()) scene.redraw(); });
  }
  const HEMI_HTML = `<button data-hemi="north" aria-pressed="true" title="The night side from the north. It follows the night as Earth turns.">North</button>`
    + `<button data-hemi="south" aria-pressed="false" title="The night side from the south. It follows the night as Earth turns.">South</button>`
    + `<button data-hemi="cameras" aria-pressed="false" title="North America, where most of the cameras stand">Cameras</button>`;
  function build() {
    body = $("#stage-body");
    document.body.classList.add("ng");
    col = make("section", "ng-col", "The present");
    col.innerHTML = `<div class="ng-head"><button type="button" class="ng-grab">${THEN}</button><button type="button" class="ng-cap" data-ng="key" aria-expanded="false" aria-controls="ng-key" title="What the colors and marks mean"></button><div class="ng-top" data-scene-clear></div></div><ul class="ng-rows" data-scene-clear></ul>`;
    lowEl = make("div", "ng-low"); lowEl.innerHTML = `<button type="button" class="ng-grab">${THEN}</button><button type="button" class="ng-cap" data-ng="key" aria-expanded="false" aria-controls="ng-key" title="What the colors and marks mean"></button>`;
    const tl = make("button", "ng-tl"); tl.type = "button"; tl.dataset.ng = "strip"; tl.setAttribute("aria-expanded", "false"); tl.textContent = "Timeline"; tl.title = "The last 24 hours and the next three days";
    part = make("section", "now-panel ng-det", "Aurora"); part.hidden = true; part.innerHTML = whole(AURORA_HTML);
    card = make("section", "ng-place", "The place you chose"); card.hidden = true; card.innerHTML = CARD_HTML;
    keyEl = make("p", "ng-key"); keyEl.id = "ng-key";
    hemiEl = make("div", "hv-seg ng-hemi", "Side of the globe"); hemiEl.setAttribute("role", "group"); hemiEl.innerHTML = HEMI_HTML;
    col.id = "ng-col"; edge.setAttribute("aria-controls", col.id);
    body.append(edge, col, part, card, keyEl, lowEl, strip.el, tl);
    seats = NowSeat.create({ body, card, grip: $(".ng-grip", card), tops: [$(".ng-tab", card), $(".ng-grip", card)], sheet: sheeted, calm: () => calmQ.matches, room: roomFor, tall: () => { const s = $(".ng-more-of summary", card); return s.offsetTop + s.offsetHeight + 12; }, cost: hides, redraw: () => { if (scene && onGlobe()) scene.redraw(); } });
    // the way past the bar, for the keyboard
    skip = make("button", "ng-skip"); skip.type = "button"; skipTo();
    skip.addEventListener("click", () => { if (none()) return $(".hso-time .ht-slider", body).focus(); if (hushed()) { if (!rested() && (narrow() || lowly())) toRest(1); return strip.track.focus(); } if (narrow() && !sheet.at) toRest(sheet.back); if (sideQ.matches && flank.away) toSide(false); if (backTo(null)) return edge.focus(); const to = $(".ng-rows button", col); (to && to.offsetWidth ? to : $(".ng-fold", col)).focus(); });
    document.body.prepend(skip);
    sheetMoves();
    // A finger on the globe opens a card there, and the buttons go to other places: on a slow phone the click of that touch then comes to the one that has come under the finger. It is none of that button's.
    let touched = null;
    document.addEventListener("pointerdown", (e) => { touched = e.pointerType === "touch" && e.target.matches && e.target.matches("#stage-body > canvas") ? e.target : null; }, true);
    for (const k of ["mousedown", "click"]) document.addEventListener(k, (e) => { if (touched && e.detail && e.target !== touched) { e.stopPropagation(); e.preventDefault(); } if (k === "click") touched = null; }, true);
    settle(); for (const Q of [narrowQ, sideQ]) Q.addEventListener("change", () => { openKey(false); openStrip(false); settle(); flank.to = -1; if (quiet.on) glide(true); setSheet(sheet.h); lay(); render(); });
    roomQ.addEventListener("change", settle);
    const laidOut = new ResizeObserver(() => { if (sheeted()) { lay(); if (scene) scene.redraw(); } }); for (const e of [card, part]) laidOut.observe(e);
    // the cards of marks come with their layers: each is watched from then on (one that is hidden has no height)
    new MutationObserver((all) => { for (const m of all) for (const e of m.addedNodes) if (e.matches && e.matches(".craft-card, .nat-card, .now-panel")) laidOut.observe(e); }).observe(body, { childList: true });
    for (const e of body.querySelectorAll(".craft-card, .nat-card")) laidOut.observe(e);
    window.addEventListener("pointerdown", (e) => { if (document.body.classList.contains("ng-keyed") && !e.target.closest(".ng-key, .ng-cap")) HsoDevice.after(e, () => openKey(false)); }, true);
    new ResizeObserver(() => render()).observe(body);           // (the lines fit the screen)
    new ResizeObserver(keyHeight).observe(keyEl);

    window.addEventListener("click", (e) => { if (sideQ.matches && e.target.closest(".hv-btn")) openStrip(false); });   // (on so low a screen one of them at a time)
    hemiEl.addEventListener("click", (e) => { const b = e.target.closest("[data-hemi]"); if (b && scene) { turnTo(b.dataset.hemi); render(); } });
    body.addEventListener("click", (e) => {
      const row = e.target.closest("[data-row]"), b = e.target.closest("[data-ng]"), ev = e.target.closest(".ng-list [data-do]");
      if (ev) inList(ev);
      if (b && b.dataset.ng === "unsign") openSigns(false);
      if (row && row.dataset.part) open(row.dataset.part);
      if (b && b.dataset.ng === "fold") foldLines();
      if (b && b.dataset.ng === "key") openKey(b.getAttribute("aria-expanded") !== "true");
      if (b && b.dataset.ng === "strip") openStrip(b.getAttribute("aria-expanded") !== "true");
      if (b && b.dataset.ng === "unplace") dropPlace();
      if (b && b.dataset.ng === "shut" && opened) open(opened);
    });
    body.addEventListener("change", (e) => {
      if (!e.target.matches("[data-ng-ahead]")) return;
      aheadOn = e.target.checked;
      try { localStorage.setItem(AHEAD, aheadOn ? "on" : "off"); } catch (err) { /* this visit only */ }
      aheadSwitch();
      if (scene) scene.redraw();
    });
    // for a finger the towns that fit what is typed stand in a row under the field: the list that Safari makes of them lies over the field and takes what is typed
    const near = $(".ng-near", part), plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ø/gi, "o").replace(/[’'.]/g, "").toLowerCase();
    if (near) {
      const names = A.TOWNS.concat(A.MORE).map(t => t[0]).sort((a, b) => a.localeCompare(b));
      $("#ng-place", part).addEventListener("input", (e) => {
        const s = plain(e.target.value.trim()), l = !s ? [] : [...names.filter(n => plain(n).startsWith(s)), ...names.filter(n => plain(n).includes(` ${s}`))].slice(0, 4);
        near.hidden = !l.length; near.replaceChildren(...l.map(n => { const b = make("button", ""); b.type = "button"; b.textContent = n; return b; }));
      });
      near.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; $("#ng-place", part).value = b.textContent; near.hidden = true; $(".ng-form", part).requestSubmit(); });
    }
    part.addEventListener("submit", (e) => {
      e.preventDefault(); if (near) near.hidden = true;
      const field = $("#ng-place", part), p = A.parsePlace(field.value) || A.findTown(field.value);
      $("#ng-bad", part).textContent = p ? "" : "Not among this page's towns. Latitude and longitude always work: 52.4, −113.5";
      field.setAttribute("aria-invalid", String(!p));
      if (!p) return;
      hemi = p.lat < 0 ? "south" : "north";
      if (scene) scene.setLeo({ look: lookAt(p) });
      if (sheeted()) { field.blur(); if (opened) open(opened); }   // (a phone: the card is the answer, and this part lies over it)
      press(false); setPlace(p);
    });
    // the ring of the keyboard's place is for a keyboard: a part that a finger opens takes the focus without it
    addEventListener("pointerdown", (e) => document.body.classList.toggle("ng-finger", e.pointerType === "touch"), true); addEventListener("keydown", () => document.body.classList.remove("ng-finger"), true);
    for (const el of [part, card]) for (const ev of ["pointerdown", "wheel"]) el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });   // not the globe's
    if (!window.HSO_STAGE) document.body.classList.add("ng-wait");
    document.body.classList.toggle("ng-leo", !/rung=(?!leo)/.test(location.hash));   // the strip is there from the first moment
    panel();
    if (window.Lens) setQuiet(Lens.quiet(location.search));    // (the lens that the address names, until js/hso.js says which one is drawn)
    askReadings();                                             // (of an address with another view js/hso-now.js leaves that to this)
    // the globe that stands there until the view does takes this view's place and camera (js/stage-wait.js)
    fitSheet(); fitSide();
    if (window.StageWait && StageWait.night) StageWait.night(frame, SIDES.north.lat);
    render(); strip.draw();
  }
  /** The sides of the globe stand in the panel of the button Lens (js/hso.js), under "Look at". That button is View in the other views. On the globe it stands before the row of views, and View
   *  takes its place there, so that the row does not move; in a wide window Lens stands beside the row, which has its own place, and View at the figure's upper right. On a phone and an upright tablet Lens stands
   *  at the globe's lower left over the sheet, in reach of a thumb (css). On a phone the way back from a zoom stands at the globe's foot too. */
  const homes = new Map();                      // what stands in the bar, and where it came from
  function settle() {
    const bar = $("#la-bar", document), view = $(".hso-view", bar) || $(".hso-view", body), look = $(".hv-look", document), inBar = sideQ.matches && !!scene, on = document.activeElement, ring = !!on && on.matches(":focus-visible");
    for (const el of [$(".hso-row.rungs", bar) || $(".hso-row.rungs", body), view]) if (el) {   // (a phone on its side has no height to give: the views and View stand in the bar)
      if (inBar && !bar.contains(el)) { const at = document.createComment("its place"); homes.set(el, at); el.before(at); $(el === view ? ".la-sp" : ".la-pick", bar).before(el); }
      else if (!inBar && homes.has(el)) { homes.get(el).replaceWith(el); homes.delete(el); }
    }
    $(".ng-head", col).toggleAttribute("data-scene-clear", sheeted());
    const chips = $(".hso-chips", body), rungs = $(".hso-row.rungs", body), zoom = $(".hso-zchip", body), low = narrow() || !chips;
    if (look && !look.contains(hemiEl)) look.append(hemiEl);
    if (view && !inBar) { const first = look && !low && (!roomQ.matches || document.body.classList.contains("ng-leo")); if (first !== chips?.contains(view)) { if (first) chips.prepend(view); else body.append(view); } }
    if (zoom) { if (low || !rungs || inBar) body.append(zoom); else rungs.after(zoom); }
    if (on && on !== document.activeElement && on.isConnected) on.focus({ preventScroll: true, focusVisible: ring });   // (a button that is moved loses the keyboard's place)
    planetRoom();
  }
  /** The button Planets names the planet whose view it is, and is wider then. The row is centered, so what it is wider stands outside of the row's width, and no button moves. */
  function planetRoom() {
    const all = $(".hso-planets", document), pill = all && $(".hp-pill", all), says = pill && $("span", pill), wide = () => pill.getBoundingClientRect().width;
    if (!pill) return;
    const is = says.textContent, w = wide(); says.textContent = "Planets"; const own = wide(); says.textContent = is;
    all.style.setProperty("--ng-more", `${(w - own).toFixed(2)}px`);
  }
  function start() {
    document.body.classList.remove("ng-wait");
    stage = window.HSO_STAGE; scene = stage && stage.scene;
    if (!scene) return;
    settle();
    if (!$(".hv-lens", document)) setQuiet(false);             // (the lenses did not load: then nothing could bring the readings back)
    scene.setLeo({ frame, look: { ...SIDES.north, at: nightOf }, still: true, layer: {   // (it stands there at once: the globe that waited has this place already)
      ...light.layer, over: (...a) => { light.layer.over(...a); keySoon(); }, noSky, newest: now, moving: () => strip.held,
      forecast: (t) => !!light.forecast(stage.epoch + t * 1000),   // the light of the forecast stands in the place of the view's own oval
      words: () => `OVATION, NOAA SWPC · the chance of aurora overhead, ${W.keyText({ forecast: light.forecast(shownMs) }, null, { t: now() }).both}`,
      ground: (g) => { place = g; $("#ng-place", part).value = `${g.lat.toFixed(1)}, ${g.lon.toFixed(1)}`; setPlace(g); },
      drop: () => { if (place) dropPlace(); },
      place: () => place,                                       // (a space station's card says when it comes over it: js/satellites-layer.js)
      turned: (held) => press(held),
      codes: () => sideHeld && hemi === "cameras",             // the cameras' names, while their button is pressed
    } });
    const oval = $(".hso-side .ac-oval", body);
    if (oval) oval.insertAdjacentHTML("afterend", `<label class="hv-row" data-ahead hidden><input type="checkbox" data-ng-ahead><span>Dotted line for the highest forecast Kp</span></label>`);
    const hint = $(".hso-title span", body), said = hint && hint.textContent;
    /** The globe's own controls come and go with it: the strip of time, the key and the three sides. While the strip fades it still takes its room in a phone's sheet: once it is gone the other view is fitted again. */
    const own = (on) => {
      const was = document.body.classList.contains("ng-leo"), el = strip.el, had = panel();
      if (was === on) return;
      document.body.classList.toggle("ng-leo", on); settle();
      if (quiet.on) { if (on && !had) quiet.v = 1; glide(); askReadings(); }   // (from a view without words none have to go)
      if (calmQ.matches || !el.animate) return refit();
      if (quiet.on && !narrow() && !sideQ.matches) { if (!on) col.animate([{ opacity: 0 }, { opacity: 1 }], 260); else if (had) { col.style.display = "block"; const gone = () => { col.style.display = ""; }; col.animate([{ opacity: 1 }, { opacity: 0 }], 180).finished.then(gone, gone); } }
      if (on) el.animate([{ opacity: 0 }, { opacity: 1 }], 260);
      else { el.style.display = "block"; const gone = () => { el.style.display = ""; refit(); }; el.animate([{ opacity: 1 }, { opacity: 0 }], 180).finished.then(gone, gone); }
    };
    // zooming through (js/zoomview.js): they change as the picture does, and the page is told once it stands still ("hso-rung")
    window.addEventListener("hso-pass", (e) => { passing = e.detail; own(e.detail === "leo"); keepPart(); render(); if (e.detail !== "leo") { openSigns(false); strip.stop(); card.hidden = true; cloudFc.rest(); seats.away(); lay(); openKey(false); } });
    /** On a phone the row of views is wider than the screen: a view come to by a zoom has its button in sight. */
    const inView = () => {
      const row = $(".hso-row.rungs", document), b = row && [...row.querySelectorAll("[aria-pressed=true], .on")].find(e => e.offsetWidth);   // (a planet: the button of their list)
      if (!b || row.scrollWidth <= row.clientWidth) return;
      const r = row.getBoundingClientRect(), q = b.getBoundingClientRect();
      if (q.left < r.left + 8 || q.right > r.right - 20) row.scrollBy({ left: q.left - r.left - (r.width - q.width) / 2, behavior: calmQ.matches ? "auto" : "smooth" });
    };
    for (const Q of [narrowQ, sideQ]) Q.addEventListener("change", () => requestAnimationFrame(inView));   // (the phone was turned)
    /** What can be clicked, as the lens has it: it puts the cameras away, and brings marks of its own. */
    const hinted = () => {
      if (!hint) return;
      const v = scene.views, w = [v.cams !== false && "a camera", scene.nature && scene.nature.on && "an event", scene.satellites && scene.satellites.on && "a satellite"].filter(Boolean);
      hint.textContent = onGlobe() ? `${touchQ.matches ? "Tap" : "Click"} a place${w.length ? `${w.length > 1 ? `, ${w.slice(0, -1).join(", ")}` : ""} or ${w[w.length - 1]}` : ""}` : said;
    };
    window.addEventListener("hso-layers", hinted);
    const rung = () => {
      const on = onGlobe();
      passing = null; own(on); planetRoom();
      keepPart(); render();                                    // (at once, in the frame that shows the view)
      if (flank.back && !flank.gliding) { flank.back = false; window.dispatchEvent(new Event("hso-words")); }   // (the panel is back from a view without one)
      inView();
      hinted();
      if (!on) { strip.stop(); openSigns(false); cloudFc.rest(); seats.away(); lay(); }                                 // (the time stays: js/hso.js moves the other views' time bar there)
      soon();
    };
    window.addEventListener("hso-rung", rung); rung();
    takeUp();
    if (window.Lens) face(Lens.fromLink(location.search), true);
    if (window.CME) {
      sun = CME.model(soon); askReadings();
      setInterval(() => { if (!document.hidden) askReadings(); }, 10 * MIN);
    }
  }
  window.addEventListener("hso-now", soon);                    // an answer of NOAA's, or a feed's state
  window.addEventListener("hso-time", (e) => { shownMs = e.detail.t * 1000 + (stage ? stage.epoch : N.at - 2 * H); moved = e.detail.scrub; strip.draw(); render(); });
  window.addEventListener("hso-aurora", () => key());
  window.addEventListener("hso-ground", () => key()); window.addEventListener("hso-weather", () => key()); window.addEventListener("hso-nature", () => { key(); toEvents(); }); window.addEventListener("hso-iono", () => key()); window.addEventListener("hso-satellites", () => key());
  window.addEventListener("hso-lens", (e) => { face(e.detail); });   // (js/hso.js: a lens was picked)
  window.addEventListener("hso-layers", (e) => { setQuiet(!e.detail.readings); lit = e.detail.readings || e.detail.aurora; hold(e.detail.lead === "weather" && !e.detail.readings); key(); });   // (a layer went on or off, or the readings came or went)
  window.addEventListener("hso-to-now", () => { if (moved) strip.home(); });   // (the bar's button Now: js/app-page.js)
  window.addEventListener("hso-ready", start);
  window.addEventListener("hso-now-shut", () => { if (opened) open(opened); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || $("dialog[open]")) return;
    if (document.body.classList.contains("ng-keyed")) openKey(false); else if (signsEl && !signsEl.hidden) openSigns(false); else if (opened && !card.contains(document.activeElement)) open(opened); else if (place) dropPlace(); else if (opened) open(opened);
  });
  build();                                                     // (the page's elements stand above the scripts)
  setInterval(() => { if (!document.hidden) soon(); }, 15000);
})();

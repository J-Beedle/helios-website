/* Helios Live at the present (app.html?t=now), "the globe first": the space weather and the aurora of this moment.
 *
 * The LEO view fills the screen, turned so that the night side of the aurora's oval faces the reader. The state of the day
 * stands at the left in one sentence and six quiet lines, each opening its part of the Now panel. Under the globe one strip
 * of time runs from the last day through the present and the wind on its way from L1 to the next three days.
 *
 * This file is the page: it builds the parts, moves them, and answers the pointer and the keys. What they show comes from
 *   js/hso-now.js     NOAA's feeds and the Now panel's sections      js/now-state.js   the state, read from those answers
 *   js/now-rules.js   levels, changes in the wind, the day's list    js/now-words.js   every text
 *   js/aurora-now.js  where the aurora is and who can see it         js/now-light.js   the light, the line, the towns
 *   js/now-strip.js   the strip of time                              js/sky-from.js    the drawn sky of a place
 *   js/now-events.js  the signs of the last day's events, and what each is
 *   js/cme.js         DONKI's CMEs and which come to Earth           js/hsoview.js     the globe
 *
 * No place leaves the page: the browser's location is never asked for, and no request depends on a place that is typed or clicked.
 *
 * It and the files above load right after the page's own elements, before the scripts of the view, and build at once: on a slow phone
 * the sentence, the lines and the strip stand while the globe is still on its way.
 */
(function () {
  "use strict";
  const N = window.HSO_NOW, A = window.AURORA_NOW, R = window.NowRules, W = window.NowWords, E = window.NowEvents;
  if (!N || !A || !R || !W || !E || !window.NowState || !window.NowLight || !window.NowStrip || new URLSearchParams(location.search).has("solo") || !document.getElementById("stage-body")) return;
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

  // ── the layouts of css/now-globe.css: a phone or an upright tablet, and a phone on its side ──
  const narrowQ = matchMedia("(max-width: 699px), (max-width: 900px) and (orientation: portrait)"), lowQ = matchMedia("(min-width: 700px) and (max-height: 559px)");
  const calmQ = matchMedia("(prefers-reduced-motion: reduce)");
  const narrow = () => narrowQ.matches;

  // ── a text of js/now-words.js as markup: escaped, its subscripts (B_z, R_E) set, a level of NOAA's scales as a pill ──
  const { esc, scaleColor } = N.text;
  const markup = (s) => esc(s).replace(/\b([BR])_([zE])/g, "$1<sub>$2</sub>");
  const pill = (p) => `<i class="np-lv${p.level ? " up" : ""}"${p.level ? ` style="--c:${scaleColor(p.level)}${p.level >= 5 ? ";--lv-ink:#fff" : ""}"` : ""}>${p.scale}${p.level}</i>`;
  const value = (parts) => parts.map(p => (typeof p === "string" ? markup(p) : pill(p))).join(" ");
  /** Sets an element's markup where it has changed. */
  const put = (el, html) => { if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; } };

  // ───────────────────────── what is shown ─────────────────────────
  let stage = null, scene = null;                              // the drawn view, once js/hso.js has it up
  let body = null, col = null, part = null, card = null, keyEl = null, hemiEl = null;
  let shownMs = N.at, moved = false;                           // the time the globe shows, and whether it was moved off the present
  let place = null, hemi = "north", opened = null;             // the place asked about; the side of the globe in front; the line opened
  let sun = null;                                              // js/cme.js's model of DONKI's CMEs and shocks
  const onGlobe = () => !scene || scene.rung === "leo";

  /** The state of the present, read once for all drawings of the same second. */
  let kept = null;
  const state = () => (kept && Math.abs(now() - kept.t) < 1000 ? kept : (kept = NowState.read({ N, sun, CME: window.CME, t: now() })));
  /** What the words are told of the view. (far: a view that is not of the Earth) */
  const FAR = ["sun", "mercury", "mars", "jupiter", "interstellar"];
  const view = () => { const away = !document.body.classList.contains("ng-leo"); return { south: hemi === "south", away, far: away && !!scene && FAR.includes(scene.rung), forecast: light.forecast(), had: light.had }; };

  // ── the six lines folded away, so that a view is free: kept in this browser. The far views open with them folded ──
  const LINES = "helios-now-lines";
  const fold = { near: false, far: true }, side = () => (scene && ["mercury", "mars", "jupiter", "interstellar"].includes(scene.rung) ? "far" : "near");
  try { fold.near = localStorage.getItem(LINES) === "folded"; } catch (e) { /* they stand open */ }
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
    placeName: () => { const t = place.name ? place : A.townNear(place.lat, place.lon, 60, true); return { text: t ? t.name : A.degText(place.lat, place.lon), left: !narrow() && hung.side === "right" }; },
    /** The boxes of the page over the globe. */
    covers() {
      const o = body.getBoundingClientRect(), out = [];
      for (const el of body.querySelectorAll(".hso-title, .hso-chips, .ng-top, .ng-rows, .now-panel, .hso-side, .hso-view, .stage-fs, .ng-hemi, .hso-zchip, .ng-strip, .ng-key, .ng-place")) {
        if (!el.offsetWidth) continue;
        const r = el.getBoundingClientRect();
        out.push([r.left - o.left - 4, r.top - o.top - 5, r.width + 8, r.height + 10]);
      }
      return out;
    },
  });
  const strip = NowStrip.create({
    state, data: () => N.data, kpAt: N.kpAt, blocks: () => N.kpBlocks(now()), clock, color: scaleColor, shown: () => shownMs, moved: () => moved, looked: () => looked, place: () => place,
    go: (ms) => { if (stage) stage.setTime((ms - stage.epoch) / 1000); }, home: () => { if (stage) stage.home(); }, redraw: () => { if (scene) scene.redraw(); },
    open: openEvent, opened: () => (opened === "day" ? E.again(state().events, chosen) : null), signs: (b) => openSigns(!signsEl || signsEl.hidden, b),
  });
  /** No camera picture is asked for the future, or while the time is being moved. */
  const noSky = () => shownMs > now() + 2 * MIN || strip.busy();

  /** Where the globe stands on a figure W × H: large, its night side in the free part of the screen, behind the strip of time. */
  function frame(w, h) {
    const foot = strip.height || 120;
    if (lowQ.matches) { const free = w - 300, r = Math.min(h * 0.47, free * 0.48); return { x: 300 + free / 2, y: (h - foot) * 0.5 + r * 0.16, r }; }
    if (narrow()) { const free = h - foot - $(".ng-rows", col).clientHeight; return { x: w / 2, y: free * 0.62, r: Math.min(w * 0.68, free * 0.58) }; }
    const r = Math.min(h * 0.56, w * 0.40), words = Math.min(330, w * 0.32);
    return { x: Math.max(words + r * 0.86, w * 0.585), y: Math.min(h * 0.565, h - foot * 0.72 - r * 0.62 + 38), r };
  }
  /** Where the camera stands: over the midnight meridian, or over the cameras of North America. (Nearer the pole in the south, where
   *  the oval lies in the lower half of the globe and the strip of time would hide it.) */
  const SIDES = { north: { lat: 52 }, south: { lat: -72 }, cameras: { lat: 57, lon: -102 } };
  function turnTo(k) { hemi = k; scene.setLeo({ look: k === "cameras" ? { ...SIDES[k], lat: camerasLat() } : { ...SIDES[k] } }); press(true); }
  /** On a phone the key lies over the globe's lower part, about 120 px high. The camera then stands farther south, so that the southernmost of the cameras
   *  (IOWA, 41.7° N) is above the key, as far as the northernmost (RESU, 74.7° N) stays under the sentence. */
  function camerasLat() {
    const own = SIDES.cameras.lat;
    if (!narrow()) return own;
    const o = body.getBoundingClientRect(), say = $(".ng-say", col), f = frame(o.width, o.height), above = (y) => Math.asin(clamp((y - f.y) / f.r, -1, 1)) * 180 / Math.PI;
    const keyTop = o.height - $(".ng-rows", col).clientHeight - strip.height - 8 - Math.max(120, keyEl.offsetHeight), foot = say ? say.getBoundingClientRect().bottom - o.top : 0;
    return clamp(Math.max(74.7 + above(foot + 12), Math.min(own, 41.7 + above(keyTop - 14))), 40, own);
  }
  /** Where the camera stands over a place. */
  const lookAt = (p) => ({ lat: clamp(p.lat, -80, 80) - Math.sign(p.lat) * 4, lon: p.lon });
  /** The button of the side in front; none once the reader has turned the globe. */
  function press(held) { sideHeld = held; for (const b of hemiEl.children) b.setAttribute("aria-pressed", String(held && b.dataset.hemi === hemi)); }
  let sideHeld = true;
  /** The view again where the lines at the left have changed: L1 stands beside them (js/hsoview.js, cardLeft). */
  const refit = () => { if (scene && !onGlobe()) scene.redraw(); };

  // ───────────────────────── the state of the day, at the left ─────────────────────────
  function render() {
    if (!col) return;
    const onFold = !!document.activeElement && document.activeElement.classList.contains("ng-fold");   // the keyboard stays on it when it is drawn again
    const m = state(), v = view(), said = W.sentence(m, v, performance.now()), rows = W.lines(m, v, said, looked);
    const top = $(".ng-top", col), list = $(".ng-rows", col);
    top.setAttribute("aria-live", moved ? "off" : "polite");    // (the strip says the time while it is moved)
    const shut = folded(), words = shut ? "Show the lines of the present" : "Hide these lines";
    put(top, `<h2 class="ng-say">${esc(moved ? W.sentenceAt(shownMs, N.kpAt(shownMs), v) : said)}</h2>`
      + `<button type="button" class="ng-fold" data-ng="fold" aria-expanded="${!shut}" aria-label="${words}" title="${words}"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="${shut ? "M2.5 4.5 6 8l3.5-3.5" : "M2.5 7.5 6 4l3.5 3.5"}"/></svg></button>`
      + (moved && !shut ? `<p class="ng-at">Below, the present</p>` : ""));
    reserve($(".ng-say", top), v);
    if (onFold && document.activeElement !== $(".ng-fold", top)) $(".ng-fold", top).focus({ preventScroll: true });
    col.classList.toggle("then", moved); col.classList.toggle("shut", shut);
    const had = list.contains(document.activeElement) ? document.activeElement.dataset.row : null;
    const row = (key, inside, cls = "") => `<li${key === "all" ? ' class="ng-all"' : ""}><button type="button" data-row="${key}" class="${cls}" aria-expanded="${opened === key}">${inside}</button></li>`;
    put(list, rows.map(r => row(r.key, `<span>${r.name}</span><b>${value(r.value)}</b>${r.small || r.wait ? `<small>${markup(r.small)}</small>` : ""}`, r.warn ? "warn" : r.wait ? "wait" : "")).join("") + row("all", `<span>All readings</span><small>${esc(W.updated(m))}</small>`));
    if (had && !list.contains(document.activeElement)) $(`[data-row="${had}"]`, list).focus({ preventScroll: true });
    if (opened === "aurora") auroraPart(m, v);
    else inPanel(m);
    key(v);
    fitLines(top, list);
    body.style.setProperty("--ng-part", `${col.offsetTop + top.offsetTop + top.offsetHeight + 14}px`);   // the opened part starts under the sentence
  }
  /** While the time is moved the sentence keeps the height of the longest it can have, so that the lines under it stand still. */
  let tallest = { key: "", h: 0 };
  function reserve(h2, v) {
    if (!moved || narrow()) return;
    const B = 3 * H, says = [...new Set([...N.kpBlocks(now()).map(b => b.t), ...(N.data.kpFc || []).map(b => b.t)])].map(t => W.sentenceAt(t + B / 2, N.kpAt(t + B / 2), v));
    const longest = says.sort((a, b) => b.length - a.length).slice(0, 4), key = `${h2.clientWidth}|${innerWidth}|${innerHeight}|${longest.join("|")}`;
    if (tallest.key !== key) {
      const probe = h2.cloneNode();
      probe.style.cssText = `position: absolute; visibility: hidden; width: ${h2.clientWidth}px`;
      h2.after(probe);
      tallest = { key, h: Math.max(0, ...longest.map(s => { probe.textContent = s; return probe.offsetHeight; })) };
      probe.remove();
    }
    h2.style.minHeight = `${tallest.h}px`;
  }
  /** The lines end above the strip of time (in the other views, above the axis). Where the day has more to say than the screen has room,
   *  they close up, then leave out their second lines, and what still does not fit is reached by scrolling. Looked at again when the words or
   *  the screen change, and not while the time is moved: they stay as they are then. */
  let fitted = "";
  function fitLines(top, list) {
    if (narrow() || lowQ.matches || opened || folded()) { if (fitted) { fitted = ""; col.classList.remove("tight", "brief"); list.style.maxHeight = ""; } return; }
    const room = body.clientHeight - (onGlobe() ? strip.height + 6 : 62) - (col.offsetTop + list.offsetTop), is = `${room}|${body.clientWidth}|${list.textContent}`;
    if (is === fitted) return;
    fitted = is; list.style.maxHeight = "";
    if (!moved) for (const c of ["", "tight", "brief"]) { col.classList.toggle("tight", !!c); col.classList.toggle("brief", c === "brief"); if (list.offsetHeight <= room) break; }
    if (list.offsetHeight > room) list.style.maxHeight = `${Math.max(room, 60)}px`;
  }
  /** The parts of the Now panel (js/hso-now.js, its sections) behind each line, and their titles. */
  const PARTS = {
    wind: [["wind", "mp"], "Solar wind"], ahead: [["cond", "alerts"], () => W.aheadName(state())], day: [["geo"], "Last 24 hours"],
    sun: [["sun"], "Radio and radiation"], craft: [["mp", "craft"], "Magnetopause and spacecraft"], all: ["all", "All readings"],
  };
  /** Opens the part behind a line, or closes it. The keyboard goes with it: to the part's Close button, and back to the line. */
  function open(k) {
    const was = opened, mark = was === "day" && fromMark ? chosen : null;
    opened = opened === k ? null : k; chosen = null; fromMark = false;
    col.classList.toggle("open", !!opened);
    const [keys, title] = PARTS[opened] || [null, ""];
    if (opened === "craft" || opened === "all") window.dispatchEvent(new Event("hso-craft"));   // (js/hso-live.js asks for the spacecraft's positions, if it has not)
    N.show(keys, typeof title === "function" ? title() : title);
    part.hidden = opened !== "aurora";
    render(); refit();
    const to = opened ? $(opened === "aurora" ? ".ng-det .np-fold" : ".now-panel:not(.ng-det) .np-fold", body) : $(`[data-row="${was}"]`, col);
    if (!opened && mark && onGlobe() && strip.focus(mark)) return strip.draw();   // (it was opened by its mark on the strip)
    if (to) to.focus({ preventScroll: true });
    strip.draw();
  }

  // ── the Aurora part: the place, what is drawn, and the towns in sight. Built once, so what is typed stays ──
  const DOI = "https://doi.org/10.1002/2015SW001320", TIPS = "https://www.spaceweather.gov/content/tips-viewing-aurora", LINK = 'target="_blank" rel="noopener noreferrer"';
  const AURORA_HTML = `<div class="np-h np-one"><b>Aurora</b><button type="button" class="np-fold" data-ng="shut" title="Close (Esc)" aria-label="Close">×</button></div>
    <form class="ng-form"><label for="ng-place">A place: click the globe, or type a town or latitude and longitude</label>
      <span><input id="ng-place" list="ng-towns" autocomplete="off" spellcheck="false" placeholder="Edmonton, or 52.4, −113.5" aria-describedby="ng-bad"><button type="submit">Show</button></span>
      <datalist id="ng-towns">${A.TOWNS.concat(A.MORE).map(t => t[0]).sort((a, b) => a.localeCompare(b)).map(t => `<option value="${t}"></option>`).join("")}</datalist>
      <em class="ng-bad" id="ng-bad" role="alert"></em></form>
    <div class="ng-pl" data-t="place" hidden></div><p data-t="time"></p><p data-t="sight"></p><p data-t="power"></p><p class="np-n" data-t="green"></p>
    <p class="np-n">Dashed line: ${A.SIGHT_DEG}° (about 900 km) from where that chance is ${A.AURORA_AT} %, the rule of <a href="${DOI}" ${LINK}>Case et al. (2016)</a>. It agreed with 91 % of the reports by aurora watchers from March and April 2015. The line is drawn where the Sun is 6° or more below the horizon, now and at the forecast's time. Cloud is not in it.</p>
    <p class="np-n">The cameras' newest pictures lie over the forecast. A ring round a camera shows how much cloud the nearest airport reports. The thick part of the ring is the part of the sky that is covered. Without a report there is no ring.</p>
    <p class="np-n">A place you choose stays in this page. <a href="${TIPS}" ${LINK}>NOAA's tips on viewing the aurora</a></p>`;
  function auroraPart(m, v) {
    const side = v.south ? -1 : 1, other = moved ? { ms: shownMs, kp: N.kpAt(shownMs), forecast: !!light.forecast(shownMs) } : null;
    const t = W.auroraPart(m, v, v.forecast ? A.townsInSight(v.forecast, side, m.t) : [], N.data.hp, other);
    for (const k of ["time", "sight", "power", "green"]) { const el = $(`[data-t="${k}"]`, part); el.textContent = t[k]; el.hidden = !t[k]; }
    // on a phone the part covers the place's card: its lines stand here
    const at = $('[data-t="place"]', part), p = place && narrow() ? placeWords() : null;
    at.hidden = !p;
    if (p) put(at, `${p.head ? `<p><b>${esc(p.head)}</b></p>` : ""}${[p.where, p.cloud, p.light, p.moon, p.tonight].filter(Boolean).map(s => `<p>${esc(s)}</p>`).join("")}`);
  }

  // ── what the sections of the Now panel do not hold: the last day's list, the CMEs on their way, the Sun's picture ──
  function inPanel(m) {
    const panel = $(".now-panel:not(.ng-det) .np-body", body), fill = { day: dayPart, ahead: cmePart, sun: sunPart }[opened];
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
        <p class="np-n">Click a mark on the strip for what that event is and does. <a href="${E.PAGE.scales.url}" ${LINK}>${esc(E.PAGE.scales.text)}</a></p>`;
      for (const ev of ["pointerdown", "wheel"]) signsEl.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
      body.append(signsEl);
      document.addEventListener("pointerdown", (e) => { if (!signsEl.hidden && !signsEl.contains(e.target) && !e.target.closest(".ng-events")) openSigns(false); }, true);
    }
    signsEl.hidden = !on;
    $(".ng-events", strip.el).setAttribute("aria-expanded", String(on));
    if (on) { signsBy = by; $(".np-fold", signsEl).focus({ preventScroll: true }); }
    else { const had = signsEl.contains(document.activeElement) || document.activeElement === document.body; if (had && signsBy) signsBy.focus({ preventScroll: true }); signsBy = null; }
  }
  const note = (s) => `<p class="np-n">${esc(s)}</p>`;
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
  function cmePart(m) {
    const { list, note: said } = W.cmePart(m), by = (x) => (x.link ? `<a href="${esc(x.link)}" ${LINK}>NASA DONKI</a>` : "NASA DONKI");
    return (list.length ? `<ul class="ng-ev">${list.map(x => `<li><span>${esc(x.text)}</span><em>${x.runs}, ${by(x)}</em></li>`).join("")}</ul>` : "") + note(said);
  }
  function sunPart(m) {
    sunPicture.want();
    const { url, t, failed } = sunPicture;
    return !url ? note(failed ? "No picture of the Sun has come." : "Asking NOAA for the Sun's picture.")
      : `<figure class="ng-sun"><img src="${esc(url)}" alt="The Sun in extreme ultraviolet"><figcaption>${t ? `The Sun at 19.5 nm, ${R.when(t, m.t)} UTC. GOES SUVI, NOAA.` : "The Sun at 19.3 nm. SDO, NASA."}</figcaption></figure>`;
  }
  /** The newest picture of the Sun that NOAA lists (GOES SUVI, 19.5 nm, about 700 kB), else SDO's (19.3 nm, 46 kB). Asked for only
   *  while its part is open, every 15 minutes at most; after a failure of both again after one. */
  const sunPicture = {
    url: "", t: null, failed: false, asked: -Infinity,
    async want() {
      if (document.hidden || now() - this.asked < 15 * MIN) return;
      this.asked = now();
      const SWPC = "https://services.swpc.noaa.gov", LISTED = /^\/images\/animations\/suvi\/primary\/195\/or_suvi-l2-ci195_g\d\d_s(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z_e[\dTZ]+_v[\d-]+\.png$/;
      const load = (url, t) => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok({ url, t, failed: false }); im.onerror = no; im.src = url; });
      try {
        const r = await fetch(`${SWPC}/products/animations/suvi-primary-195.json`, { credentials: "omit", cache: "no-cache", signal: AbortSignal.timeout(15000) });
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
  function setPlace(p) {
    place = p; card.hidden = !p || card.hidden;
    render(); strip.draw();
    if (scene) scene.redraw();
  }
  /** The sky an airport within 35 km reports, { sky, station, km, t }, or null. The page asks no one about a chosen place, for that would tell where
   *  the reader is: a report counts only where it is here already, asked for with those of all cameras and all named towns (js/airsky.js). */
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
    if (!night || night.place !== place || night.m !== m || night.fc !== N.data.kpFc || night.kp !== (kp && kp.kp))
      night = { place, m, fc: N.data.kpFc, kp: kp && kp.kp, is: A.tonight(place.lat, place.lon, now(), N.kpAt, scene.starkov) };
    return night.is;
  }
  function placeWords() {
    const f = light.forecast(shownMs);
    return W.place(A.place(f, place.lat, place.lon, shownMs), { at: f ? f.at : null, t: shownMs, clock, rep: reported(), then: moved && !!scene && !!scene.airSky && scene.airSky.asked(place.lat, place.lon), typical: f ? null : typical(), night: tonight() });
  }
  const CARD_HTML = `<canvas class="ng-sky" role="img" aria-label="The sky of this place, drawn, not a picture"></canvas>
    <p class="ng-ph"><b></b><button type="button" data-ng="unplace" aria-label="Close" title="Close (Esc)">×</button></p>
    <div aria-live="polite"><p class="ng-pv"></p><p data-t="where"></p></div><p data-t="cloud"></p><p data-t="light"></p><p data-t="moon"></p><p data-t="tonight"></p><p class="ng-ps"></p>`;
  /** Hangs the card beside its mark, once a frame. q: the mark on the figure; seen: it is on the side of the globe in front. */
  function seat(q, seen, V) {
    if (!seen && !narrow()) { card.hidden = true; return; }
    const p = placeWords(), town = place.name ? place : A.townNear(place.lat, place.lon, 60, true), where = A.degText(place.lat, place.lon), f = light.forecast(shownMs);
    const say = (s, text) => { const el = $(s, card); if (el.textContent !== text) el.textContent = text; el.hidden = !text; };
    $("[aria-live]", card).setAttribute("aria-live", strip.held ? "off" : "polite");
    say(".ng-ph b", town ? town.name : where); say(".ng-pv", p.head);
    say('[data-t="where"]', p.where); say('[data-t="cloud"]', p.cloud); say('[data-t="light"]', p.light); say('[data-t="moon"]', p.moon); say('[data-t="tonight"]', p.tonight);
    say(".ng-ps", p.note + (town ? ` ${where}.` : ""));
    if (card.hidden) { card.hidden = false; requestAnimationFrame(() => scene.redraw()); }   // the names on the globe keep off it, too
    const X = f || (N.kpAt(shownMs) ? light.typical(V) : null);
    if (window.SKY_FROM && !strip.held) SKY_FROM.draw($(".ng-sky", card), { lat: place.lat, lon: place.lon, ms: shownMs, F: X && X.F, id: X ? X.id : "none", toward: p.toward, geo: V.geo, stars: stage && stage.stars });
    card.classList.toggle("low", narrow());
    if (narrow()) { card.style.left = card.style.top = card.style.maxHeight = ""; return; }   // at the foot of the screen
    // beside the mark, over the key, and over the Aurora card where it would reach that; on a phone on its side in all of the globe's
    // part of the screen, and what does not fit is scrolled to
    const low = lowQ.matches, w = card.offsetWidth, side = $(".hso-side.leo", body), L = low ? 306 : 8, head = low ? 6 : 96;
    const footOf = (left) => (side && side.offsetWidth && left + w > side.offsetLeft - 8 ? side.offsetTop - 8 : V.H - strip.height - (low ? 6 : keyEl.offsetHeight + 9));
    card.style.maxHeight = "";
    const h = card.offsetHeight, at = (name, left, top) => { left = Math.round(left); const foot = footOf(left); return { name, left, foot, top: Math.round(top ?? Math.max(head, Math.min(q[1] - 26, foot - h))) }; };
    // the side where it hides least: the cameras, the edge of the aurora, and the lines at the left. It stays on its side while the globe
    // turns, and until another is clearly better
    const words = body.getBoundingClientRect().left, column = low ? 0 : Math.max(0, ...[...col.querySelectorAll(".ng-rows, .ng-top"), ...body.querySelectorAll(".now-panel")].map(e => (e.offsetWidth ? e.getBoundingClientRect().right - words : 0)));
    const things = [...(scene.stationMarks || []).map(s => [s.x, s.y, 1]), ...light.edgePoints(V).map(s => [s[0], s[1], 0.4])];
    const seats = [at("right", q[0] + 22), at("left", q[0] - 22 - w), at("below", q[0] - w / 2, q[1] + 26), at("above", q[0] - w / 2, q[1] - 34 - h)]
      .filter(s => s.left >= L && s.left + w <= V.W - 10 && s.top >= head && (s.name !== "below" || s.top + h <= s.foot));
    for (const [i, s] of seats.entries()) s.cost = i * 0.3 + (s.left < column ? 6 : 0) + things.reduce((n, [x, y, much]) => n + (x > s.left - 6 && x < s.left + w + 6 && y > s.top - 6 && y < s.top + h + 6 ? much : 0), 0);
    const best = seats.slice().sort((a, b) => a.cost - b.cost)[0], kept_ = seats.find(s => s.name === hung.side && hung.place === place);
    const s = kept_ && (V.moving || kept_.cost < best.cost + 1.5) ? kept_ : best || at("right", Math.max(L, q[0] + 22 + w < V.W - 10 ? q[0] + 22 : q[0] - 22 - w));
    hung = { place, side: s.name };
    card.style.maxHeight = `${Math.max(s.foot - head, 120)}px`;
    card.style.left = `${s.left}px`; card.style.top = `${s.top}px`;
  }
  let hung = { place: null, side: "right" };                   // the side of its mark the card hangs on (js/now-light.js: the place's name takes the other)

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
      const o = f ? null : scene.ovalAt(scene.time), t = W.keyText({ forecast: f }, o && { kp: o.kp, assumed: o.kpFrom === "assumed" });
      bits.push(t.oval ? `<span>${esc(t.oval)}</span>` : innerWidth < 700 ? `<span class="ng-pc">${esc(t.short)}</span>` : `<span class="ng-pc"><i class="gl"></i>${esc(t.chance)}${esc(t.time)}</span>`);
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
    const html = bits.join("");
    if (keyEl.dataset.html === html) return;
    put(keyEl, html);
    const g = $(".gl", keyEl);
    if (g) g.replaceChildren(NowLight.key(NowStrip.bigness(body.clientWidth)));
  }
  let rings = [];
  /** The cards at the right stand on the key, however many rows it has, and the towns' names on the globe keep off it. */
  const keyHeight = () => { const h = keyEl.offsetHeight; if (h) body.style.setProperty("--ng-key", `${h}px`); if (h && scene && onGlobe()) scene.redraw(); };

  /** The arrow of the magnetometers' key, as long as it is on the globe, and its nanoteslas. */
  const arrow = ({ len, nT }) => { const w = Math.round(Math.max(len, 8)); return `<span><svg width="${w + 2}" height="9" viewBox="0 0 ${w + 2} 9" aria-hidden="true"><path d="M1 4.5H${w - 4}" stroke="#f0f0fa" stroke-width="1.7" stroke-linecap="round"/><path d="M${w - 6} 1.4 ${w + 1} 4.5 ${w - 6} 7.6Z" fill="#f0f0fa"/></svg>${nT.toLocaleString("en-US")} nT</span>`; };

  /** The key again a moment after the globe has moved: other cameras may be in view. */
  let keyLater = 0;
  function keySoon() { if (!keyLater) keyLater = setTimeout(() => { keyLater = 0; key(); }, 250); }

  // ───────────────────────── full screen: what is not the picture fades while nobody moves ─────────────────────────
  let resting = 0;
  /** After six seconds without a move or a key the buttons, the cards and the key fade; the sentence, the lines, the globe and the
   *  strip stay. Not while the pointer rests on a card that is being read, and not while a part is open. */
  function rest() {
    clearTimeout(resting);
    document.body.classList.remove("ng-rest");
    if (!document.fullscreenElement) return;
    resting = setTimeout(() => { if (opened || body.querySelector(".hso-side:hover, .hso-view:hover, .ng-place:hover")) rest(); else document.body.classList.add("ng-rest"); }, 6000);
  }
  document.addEventListener("fullscreenchange", rest);
  for (const e of ["pointermove", "pointerdown", "keydown", "wheel"]) document.addEventListener(e, () => { if (document.fullscreenElement) rest(); }, { capture: true, passive: true });

  // ── the page opens afresh after its two hours (js/hso-now.js, recenter): what is open is handed on, in this tab alone ──
  const HANDED = "helios-now-handed";
  let came = null;
  try { came = R.handed(sessionStorage.getItem(HANDED), now()); sessionStorage.removeItem(HANDED); } catch (e) { /* it opens as it always does */ }
  N.busy = () => strip.busy() || strip.held;
  N.leaving = () => { try { sessionStorage.setItem(HANDED, JSON.stringify({ t: now(), rung: scene ? scene.rung : "leo", opened, place, hemi, held: sideHeld })); } catch (e) { /* the same */ } };
  function takeUp() {
    if (!came) return;
    const c = came;
    came = null;
    if (c.rung !== scene.rung) scene.setRung(c.rung);
    if (c.place) { $("#ng-place", part).value = c.place.name || `${c.place.lat.toFixed(1)}, ${c.place.lon.toFixed(1)}`; setPlace(c.place); }
    if (c.held) { if (c.hemi !== hemi) turnTo(c.hemi); }
    else if (c.place) { hemi = c.place.lat < 0 ? "south" : "north"; scene.setLeo({ look: lookAt(c.place), still: true }); press(false); }
    const on = document.activeElement;
    if (c.opened && c.opened !== opened) { open(c.opened); if (on && on !== document.body) on.focus({ preventScroll: true }); else document.activeElement.blur(); }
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
    col.innerHTML = `<div class="ng-top" data-scene-clear></div><ul class="ng-rows" data-scene-clear></ul>`;
    part = make("section", "now-panel ng-det", "Aurora"); part.hidden = true; part.innerHTML = AURORA_HTML;
    card = make("section", "ng-place", "The place you chose"); card.hidden = true; card.innerHTML = CARD_HTML;
    keyEl = make("p", "ng-key");
    hemiEl = make("div", "hso-row ng-hemi", "Side of the globe"); hemiEl.setAttribute("role", "group"); hemiEl.innerHTML = HEMI_HTML;
    body.append(col, part, card, keyEl, strip.el);
    // the way past the bar, for the keyboard
    const skip = make("button", "ng-skip"); skip.type = "button"; skip.textContent = "Skip to the present";
    skip.addEventListener("click", () => { const to = $(".ng-rows [data-row]", col); (to && to.offsetWidth ? to : $(".ng-fold", col)).focus(); });
    document.body.prepend(skip);
    settle(); narrowQ.addEventListener("change", settle);
    new ResizeObserver(() => render()).observe(body);           // (the lines fit the screen)
    new ResizeObserver(keyHeight).observe(keyEl);

    hemiEl.addEventListener("click", (e) => { const b = e.target.closest("[data-hemi]"); if (b && scene) { turnTo(b.dataset.hemi); render(); } });
    body.addEventListener("click", (e) => {
      const row = e.target.closest("[data-row]"), b = e.target.closest("[data-ng]"), ev = e.target.closest(".ng-list [data-do]");
      if (ev) inList(ev);
      if (b && b.dataset.ng === "unsign") openSigns(false);
      if (row) open(row.dataset.row);
      if (b && b.dataset.ng === "fold") foldLines();
      if (b && b.dataset.ng === "unplace") setPlace(null);
      if (b && b.dataset.ng === "shut" && opened) open(opened);
    });
    part.addEventListener("submit", (e) => {
      e.preventDefault();
      const field = $("#ng-place", part), p = A.parsePlace(field.value) || A.findTown(field.value);
      $("#ng-bad", part).textContent = p ? "" : "Not among this page's towns. Latitude and longitude always work: 52.4, −113.5";
      field.setAttribute("aria-invalid", String(!p));
      if (!p) return;
      hemi = p.lat < 0 ? "south" : "north";
      if (scene) scene.setLeo({ look: lookAt(p) });
      press(false); setPlace(p);
    });
    for (const el of [part, card]) for (const ev of ["pointerdown", "wheel"]) el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });   // not the globe's
    if (!window.HSO_STAGE) document.body.classList.add("ng-wait");
    document.body.classList.toggle("ng-leo", !/rung=(?!leo)/.test(location.hash));   // the strip is there from the first moment
    // the globe that stands there until the view does takes this view's place and camera (js/stage-wait.js)
    if (window.StageWait && StageWait.night) StageWait.night(frame, SIDES.north.lat);
    render(); strip.draw();
  }
  /** The sides stand with the view's buttons, on a phone at the globe's foot; so does the way back from a zoom, which pushed the views'
   *  buttons over the sentence there. */
  function settle() {
    const chips = $(".hso-chips", body), rungs = $(".hso-row.rungs", body), zoom = $(".hso-zchip", body), low = narrow() || !chips;
    if (low) body.append(hemiEl); else chips.prepend(hemiEl);
    if (zoom) { if (low || !rungs) body.append(zoom); else rungs.after(zoom); }
  }
  function start() {
    document.body.classList.remove("ng-wait");
    stage = window.HSO_STAGE; scene = stage && stage.scene;
    if (!scene) return;
    settle();
    scene.setLeo({ frame, look: { ...SIDES.north }, still: true, layer: {   // (it stands there at once: the globe that waited has this place already)
      ...light.layer, over: (...a) => { light.layer.over(...a); keySoon(); }, noSky, newest: now, moving: () => strip.held,
      forecast: (t) => !!light.forecast(stage.epoch + t * 1000),   // the light of the forecast stands in the place of the view's own oval
      words: () => `OVATION, NOAA SWPC · the chance of aurora overhead, ${W.keyText({ forecast: light.forecast(shownMs) }).time}`,
      ground: (g) => { place = g; $("#ng-place", part).value = `${g.lat.toFixed(1)}, ${g.lon.toFixed(1)}`; setPlace(g); },
      turned: (held) => press(held),
      codes: () => sideHeld && hemi === "cameras",             // the cameras' names, while their button is pressed
    } });
    const hint = $(".hso-title span", body), said = hint && hint.textContent;
    /** The globe's own controls come and go with it: the strip of time, the key and the three sides. */
    const own = (on) => {
      const was = document.body.classList.contains("ng-leo"), el = strip.el;
      if (was === on) return;
      document.body.classList.toggle("ng-leo", on);
      if (calmQ.matches || !el.animate) return;
      if (on) el.animate([{ opacity: 0 }, { opacity: 1 }], 260);
      else { el.style.display = "block"; const gone = () => { el.style.display = ""; }; el.animate([{ opacity: 1 }, { opacity: 0 }], 180).finished.then(gone, gone); }
    };
    // zooming through (js/zoomview.js): they change as the picture does, and the page is told once it stands still ("hso-rung")
    window.addEventListener("hso-pass", (e) => { own(e.detail === "leo"); if (e.detail !== "leo") { openSigns(false); strip.stop(); card.hidden = true; } });
    /** On a phone the row of views is wider than the screen: a view come to by a zoom has its button in sight. */
    const inView = () => {
      const row = $(".hso-row.rungs", body), b = row && [...row.querySelectorAll("[aria-pressed=true], .on")].find(e => e.offsetWidth);   // (a planet: the button of their list)
      if (!b || row.scrollWidth <= row.clientWidth) return;
      const r = row.getBoundingClientRect(), q = b.getBoundingClientRect();
      if (q.left < r.left + 8 || q.right > r.right - 8) row.scrollBy({ left: q.left - r.left - (r.width - q.width) / 2, behavior: calmQ.matches ? "auto" : "smooth" });
    };
    const rung = () => {
      const on = onGlobe();
      own(on);
      inView();
      if (hint) hint.textContent = on ? "Click a place or a camera" : said;
      if (!on) { strip.stop(); openSigns(false); }                                 // (the time stays: js/hso.js moves the other views' time bar there)
      soon();
    };
    window.addEventListener("hso-rung", rung); rung();
    takeUp();
    if (window.CME) {
      sun = CME.model(soon); sun.want(now());
      setInterval(() => { if (!document.hidden) sun.want(now()); }, 10 * MIN);   // (that file asks DONKI again only when it is due)
    }
  }
  window.addEventListener("hso-now", soon);                    // an answer of NOAA's, or a feed's state
  window.addEventListener("hso-time", (e) => { shownMs = e.detail.t * 1000 + (stage ? stage.epoch : N.at - 2 * H); moved = e.detail.scrub; strip.draw(); render(); });
  window.addEventListener("hso-aurora", () => key());
  window.addEventListener("hso-ground", () => key());
  window.addEventListener("hso-ready", start);
  window.addEventListener("hso-now-shut", () => { if (opened) open(opened); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || $("dialog[open]")) return;
    if (signsEl && !signsEl.hidden) openSigns(false); else if (opened) open(opened); else if (place) setPlace(null);
  });
  build();                                                     // (the page's elements stand above the scripts)
  setInterval(() => { if (!document.hidden) soon(); }, 15000);
})();

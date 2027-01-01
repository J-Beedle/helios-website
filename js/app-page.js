/* app.html — Helios Live as an application: the bar's moment picker and loading list, the About panel, the rail, the
 * rule that nothing here scrolls or zooms the page itself, and the hold on small screens and old browsers. Runs before
 * hso-live.js (which fetches the data) and hso.js (which draws the screen). */
(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const q = new URLSearchParams(location.search);
  // the typefaces come beside the page, not before it: as a style sheet in the head they held everything back until Google
  // answered (0.2 to 12 s, 2026-12-22). Until they are here the system's own faces stand in.
  { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@600;700&family=IBM+Plex+Mono:wght@400;500&family=Inter:wght@400;500;600&display=swap"; document.head.appendChild(l); }
  const solo = q.has("solo");                               // a window in a tab of its own: none of this page's chrome

  // ── the moment the address asks for (before all else: what comes next, and hso-now.js, read ?t= from it) ──
  // One whose time cannot be read opens as one without a time, and the view says so (it stood at "Starting…" for good). "now" and dates written
  // 2024-05-11, 2024-05-11T06:10 or 2024-05-11T06:10:00.000Z are read: Date.parse alone makes a date in 2001 of any words with a number
  { const t = (q.get("t") || "").trim(), put = (v) => { const u = new URL(location.href); if (v) { u.searchParams.set("t", v); q.set("t", v); } else { u.searchParams.delete("t"); q.delete("t"); } history.replaceState(history.state, "", u); };
    let none = !t;
    if (t && t.toLowerCase() !== "now" && !(/^\d{4}-\d\d-\d\d([T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/i.test(t) && isFinite(Date.parse(/Z$|T.*[+-]\d\d:?\d\d$/i.test(t) ? t : t + "Z")))) { put(""); none = window.HSO_BADT = true; }
    // Without a time it is the present, whatever view is named (the owner, 2026-12-31: Helios Live opens on the Now view). With a data window it is the moment named
    // on <body>, Burch 2016's reconnection event: most windows have no data for the present. So it is with #crescent=mms2, which opens MMS's window there (js/hso.js: fromHash).
    if (none && !solo && !q.get("open") && !/crescent=mms[23]/.test(location.hash)) put("now");
  }

  // ── held back before anything is fetched: a browser without what the app needs, or a screen too small for it ──
  const missing = !(window.DecompressionStream && window.Worker && window.ReadableStream && typeof BigInt === "function" && window.AbortController);
  let waved = false;
  try { waved = sessionStorage.getItem("helios-live-small") === "1"; } catch (e) { /* asked again next time */ }
  // (the present, on the globe, has a layout for a phone: js/now-globe.js)
  const atNow = (q.get("t") || "").trim().toLowerCase() === "now";
  // the page stands as it is at the present, for its first paint may come before this file: the buttons of the views wait until the globe stands (css/now-globe.css, ng-wait)
  if (atNow && !solo) window.addEventListener("hso-ready", () => document.body.classList.remove("ng-wait"));
  else { document.body.classList.remove("ng-wait"); $("#stage-loading").textContent = "Fetching the orbits and the solar wind…"; $("#la-moment b").textContent = "PAST"; }
  // From 700 by 540 points on the views of a past moment and their data windows work with a finger too: an iPad, held either way (2026-12-31; it was 900 by 540).
  // A phone held upright has the views, and is asked before the first data window opens (HSO_ASK, called by js/hso.js: open). On its side it has too little height for either.
  const little = () => window.innerWidth < 700 || window.innerHeight < 540, low = () => window.innerHeight < 540 && window.innerWidth > window.innerHeight;
  const finger = window.matchMedia("(pointer: coarse)");
  const gate = $("#la-gate"), goA = $("#la-gate-go"), nowA = $("#la-gate-now"), homeA = $("#la-gate-home"), stay = $("#la-gate-stay");
  const say = (h, p) => { $("#la-gate-h").textContent = h; $("#la-gate-p").textContent = p; };
  const wave = () => { waved = true; try { sessionStorage.setItem("helios-live-small", "1"); } catch (e) { /* this visit only */ } };
  /** Shows the question or puts it away. While it stands nothing behind it is reached, and the focus goes back to where it was. */
  let before = null;
  const show = (on, first) => {
    if (on) before = document.activeElement;
    gate.hidden = !on; for (const el of document.body.children) if (el !== gate && el.localName !== "script") el.inert = on;
    if (on) { gate.tabIndex = -1; (finger.matches ? gate : first || gate).focus({ preventScroll: true }); }   // (no keyboard's ring before a finger)
    else if (before && before !== document.body && before.isConnected) before.focus({ preventScroll: true });
  };
  const TURN = ["Turn your phone upright", "A past moment needs an upright phone, an iPad or a computer. The present fits this screen either way."];
  const small = !solo && !atNow && low() && !waved;
  if (missing || small) {
    window.HSO_GATED = true;
    if (missing) say("This browser cannot run Helios Live", "It needs a current version of Chrome, Edge, Firefox or Safari (16.4 or later) to read the archives' files in the page.");
    else {
      if (finger.matches) say(...TURN);
      else say("Helios Live is built for a larger screen", "The views of a past moment and their data windows need at least 700 by 540 points. The present fits this screen: the aurora, the solar wind and NOAA's forecast.");
      goA.hidden = nowA.hidden = false;
      goA.addEventListener("click", () => { wave(); location.reload(); });
      window.addEventListener("resize", () => { if (!low()) location.reload(); });   // (it was turned upright)
    }
    show(true, nowA);
    return;
  }
  // A data window on a phone: asked about once a visit. `then` opens it when the reader says so. → true while it is held back
  const held = [];
  window.HSO_ASK = (then) => {
    if (solo || atNow || waved || !little()) return false;
    held.push(then); if (!gate.hidden) return true;
    say("Data windows are built for a larger screen", "They need at least 700 by 540 points: an iPad or a computer. This screen fits the views of the moment and the spacecraft in them.");
    homeA.hidden = nowA.hidden = true; stay.hidden = goA.hidden = false; show(true, stay);
    return true;
  };
  // … and a phone turned on its side there is asked to be turned back, as one that opens so
  let turned = false;
  if (!solo && !atNow && finger.matches) window.addEventListener("resize", () => {
    const f = document.activeElement;
    if (!turned && low() && !waved && gate.hidden && !(f && f.matches("input, select"))) { turned = true; say(...TURN); stay.hidden = homeA.hidden = true; goA.hidden = nowA.hidden = false; show(true); }   // (a keyboard makes the window low, too)
    else if (turned && !low()) { turned = false; show(false); const all = held.splice(0); if (all.length) window.HSO_ASK(() => { for (const g of all) g(); }); }
  });
  const answer = (yes) => { if (gate.hidden) return; turned = false; show(false); const all = held.splice(0); if (yes) { wave(); for (const f of all) f(); } };
  goA.addEventListener("click", () => answer(true));
  stay.addEventListener("click", () => answer(false));
  gate.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); answer(false); } });

  // (on a phone the views stand in one row that scrolls: the one that is open comes into sight. At the present js/now-globe.js sees to it)
  if (!atNow) for (const ev of ["hso-ready", "hso-pass"]) window.addEventListener(ev, () => requestAnimationFrame(() => {
    const row = $(".hso-row.rungs"), b = row && [...row.querySelectorAll("button.on")].find(x => x.offsetWidth); if (!b || row.scrollWidth <= row.clientWidth + 2) return;
    const r = row.getBoundingClientRect(), q = b.getBoundingClientRect(); if (q.left < r.left + 8 || q.right > r.right - 24) row.scrollLeft += q.left - r.left - (r.width - q.width) / 2;
  }));
  { const hint = $(".hso-title span"); if (hint && window.matchMedia("(pointer: coarse)").matches) hint.textContent = "Tap any spacecraft for data"; }

  // ── nothing on this page scrolls or zooms the page: the wheel and a pinch belong to the view and the windows ──
  window.addEventListener("wheel", (e) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); }, { passive: false });   // browser zoom
  for (const ev of ["gesturestart", "gesturechange", "gestureend"]) window.addEventListener(ev, (e) => e.preventDefault(), { passive: false });   // Safari's pinch
  window.addEventListener("scroll", () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); });   // a focus that tried to scroll the page
  // The keyboard of a phone or an iPad lies over the page's foot, and with it over a field of View's sheet: the sheet stands on the keyboard (--keys: css) and the field comes into sight.
  // What is typed takes the place of the number that stood there.
  if (finger.matches && window.visualViewport) {
    const vv = window.visualViewport, FIELD = '.hv-panel input:not([type="checkbox"], [type="radio"], [type="range"])';
    const lift = () => {
      const f = document.activeElement, on = f && f.matches(FIELD), keys = on ? Math.round(window.innerHeight - vv.height - vv.offsetTop) : 0;
      document.documentElement.style.setProperty("--keys", `${keys > 60 ? keys : 0}px`);
      if (keys <= 60) return;
      const p = f.closest(".hv-panel"), a = f.getBoundingClientRect(), b = p.getBoundingClientRect();
      if (a.bottom > b.bottom - 26) p.scrollTop += a.bottom - b.bottom + 26; else if (a.top < b.top + 48) p.scrollTop -= b.top + 48 - a.top;
    };
    for (const ev of ["resize", "scroll"]) vv.addEventListener(ev, lift);
    document.addEventListener("focusin", (e) => { lift(); if (e.target.matches(FIELD)) setTimeout(() => e.target.select(), 0); }); document.addEventListener("focusout", () => setTimeout(lift, 0));
  }
  if (solo) return;

  /** A menu whose list always opens below it, over a hidden <select> that stays the value and fires "change" (user
   *  request, 2026-11-12: the Mac's own menu opens around the chosen line, so December's ran up off the bar). Its button
   *  takes the focus: typing picks by the start of a name, and Enter, Space, Alt+↓ or a click opens the list, where
   *  ↑/↓, Home/End, typing, Enter and Escape work as in a menu. Greyed (disabled) options cannot be picked.
   *  → { btn, sync() (call after setting the select's value), close() } */
  function dropdown(sel) {
    const wrap = document.createElement("span"), btn = document.createElement("button"), list = document.createElement("ul");
    wrap.className = "dd";
    btn.type = "button"; btn.className = "dd-btn"; btn.title = sel.title;
    btn.setAttribute("aria-haspopup", "listbox"); btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", sel.getAttribute("aria-label") || "");
    list.className = "dd-list"; list.tabIndex = -1; list.hidden = true;
    list.setAttribute("role", "listbox"); list.setAttribute("aria-label", sel.getAttribute("aria-label") || "");
    sel.before(wrap); wrap.append(sel, btn, list);
    sel.hidden = true; sel.tabIndex = -1; sel.setAttribute("aria-hidden", "true");
    let active = -1, typed = "", typedAt = 0;
    const opts = () => [...sel.options];
    const sync = () => { const o = sel.options[sel.selectedIndex]; btn.textContent = o ? o.text : ""; };
    const choose = (i) => {
      const o = sel.options[i];
      if (!o || o.disabled || i === sel.selectedIndex) return;
      sel.selectedIndex = i; sync();
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const paint = () => {
      list.textContent = "";
      opts().forEach((o, i) => {
        const li = document.createElement("li");
        li.id = `${sel.id}-o${i}`; li.dataset.i = i; li.textContent = o.text; li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(i === sel.selectedIndex));
        if (o.disabled) li.setAttribute("aria-disabled", "true");
        list.append(li);
      });
    };
    const mark = (i) => {
      active = i;
      for (const li of list.children) li.classList.toggle("on", +li.dataset.i === i);
      const li = list.children[i];
      if (li) { list.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }); }
    };
    const open = () => {
      if (!list.hidden) return;
      paint(); list.hidden = false; btn.setAttribute("aria-expanded", "true");
      list.children[sel.selectedIndex]?.scrollIntoView({ block: "center" });
      mark(sel.selectedIndex); list.focus({ preventScroll: true });
    };
    const close = (refocus) => {
      if (list.hidden) return;
      list.hidden = true; btn.setAttribute("aria-expanded", "false");
      if (refocus) btn.focus({ preventScroll: true });
    };
    /** The first option from i, stepping by step, that can be picked; −1 if none. */
    const enabledFrom = (i, step) => { const o = opts(); for (let k = i; k >= 0 && k < o.length; k += step) if (!o[k].disabled) return k; return -1; };
    const typeAhead = (ch) => {
      const t = performance.now();
      typed = (t - typedAt < 1000 ? typed : "") + ch.toLowerCase(); typedAt = t;
      return opts().findIndex(o => !o.disabled && o.text.toLowerCase().startsWith(typed));
    };
    const plainKey = (e) => e.key.length === 1 && e.key !== " " && !e.metaKey && !e.ctrlKey && !e.altKey;
    // What is typed on the closed button is picked when the typing pauses, or the focus or another key moves on: a year
    // typed as 2026 would otherwise stop at 2015 and 2020 on the way, and 2015 can move the month and day to fit it.
    let pending = -1, pendingTimer = 0;
    const flush = () => { clearTimeout(pendingTimer); if (pending >= 0) { const i = pending; pending = -1; choose(i); sync(); } };
    btn.addEventListener("click", () => { flush(); if (list.hidden) open(); else close(true); });
    btn.addEventListener("blur", flush);
    btn.addEventListener("keydown", (e) => {
      if (plainKey(e)) {
        const i = typeAhead(e.key);
        if (i >= 0) { e.preventDefault(); pending = i; btn.textContent = sel.options[i].text; clearTimeout(pendingTimer); pendingTimer = setTimeout(flush, 700); }
        return;
      }
      flush();                                                // before the arrows step from it
      if (e.key === "Enter" || e.key === " " || (e.key === "ArrowDown" && e.altKey)) { e.preventDefault(); open(); }
    });
    list.addEventListener("keydown", (e) => {
      const down = e.key === "ArrowDown";
      if (down || e.key === "ArrowUp") { e.preventDefault(); const k = enabledFrom(active + (down ? 1 : -1), down ? 1 : -1); if (k >= 0) mark(k); }
      else if (e.key === "Home" || e.key === "End") { e.preventDefault(); const k = e.key === "Home" ? enabledFrom(0, 1) : enabledFrom(sel.options.length - 1, -1); if (k >= 0) mark(k); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(active); close(true); }
      else if (e.key === "Escape") { e.preventDefault(); close(true); }
      else if (e.key === "Tab") close(false);
      else if (plainKey(e)) { const i = typeAhead(e.key); if (i >= 0) mark(i); }
    });
    list.addEventListener("click", (e) => {
      const li = e.target.closest("li");
      if (!li || li.getAttribute("aria-disabled")) return;
      choose(+li.dataset.i); close(true);
    });
    list.addEventListener("pointermove", (e) => { const li = e.target.closest("li"); if (li && !li.getAttribute("aria-disabled")) mark(+li.dataset.i); });
    list.addEventListener("focusout", (e) => { if (!wrap.contains(e.relatedTarget)) close(false); });
    window.addEventListener("pointerdown", (e) => { if (!list.hidden && !wrap.contains(e.target)) HsoDevice.after(e, () => close(false)); }, true);
    window.addEventListener("wheel", (e) => { if (!list.contains(e.target)) close(false); }, { capture: true, passive: true });
    sync();
    return { btn, sync, close };
  }

  // ── the moment: ?t=…, or the one named on <body>; ?t=now is the present, following the clock (hso-now.js) ──
  const raw = (q.get("t") || document.body.dataset.defaultT || "").trim();
  const NOW = raw.toLowerCase() === "now";
  if (NOW) window.HSO_NOW_AT = Math.floor(Date.now() / 60000) * 60000;   // the minute it opened on, for every script
  const at = NOW ? window.HSO_NOW_AT : Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(raw) ? raw : raw + "Z");
  const form = $("#live-pick"), date = $("#live-date"), time = $("#live-time"), pick = $("#live-event"), ref = $("#live-ref");
  const yearSel = $("#live-year"), monSel = $("#live-month"), day = $("#live-day"), cal = $("#live-cal");
  const shown = new Date(isFinite(at) ? at : Date.UTC(2015, 9, 16, 13, 7));
  /** Another moment: the same screen (its view, scale and open windows) at the new time. The present's lens is not one of a past moment: js/lens.js says what of it goes along, and for an event nothing does. */
  const go = (t, view = true) => {
    const h = new URLSearchParams(location.hash.slice(1)); let u = new URL(location.href);
    if (NOW && window.Lens) u = Lens.leave(u, Date.parse(/Z$/.test(t) ? t : `${t}Z`), { bare: !view });
    if (window.Lens) Lens.left(location.search, NOW ? "now" : raw, t);
    u.searchParams.set("t", t); if (!view) { h.delete("rung"); u.hash = h.toString(); }
    location.assign(u);
  };

  // The date is three fields, year, month and day, so one can change without the others (the same day in another year
  // is one change), and nothing is typed into the browser's date field, which follows the visitor's locale (mm/dd/yyyy
  // here, dd/mm/yyyy there) and reads 0002, 0020 and 0201, all invalid dates, on the way to a typed 2017. Its calendar
  // stays one button away (an unseen copy of that field) where the browser can open it.
  const DAY = 86400e3, ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
  const now = new Date(), FIRST = Date.parse(date.min + "T00:00:00Z");
  let LAST = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dim = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();          // days in month m (0-based) of year y
  date.max = ymd(LAST);
  // an address naming a moment outside the span the page offers (a hand-typed ?t=): the nearest moment inside it opens
  // instead, so the date fields and the view say the same thing (the fields were held to the span and the view was not)
  if (!NOW && isFinite(at) && (at < FIRST || at > Date.now())) {
    const u = new URL(location.href);
    u.searchParams.set("t", new Date(Math.min(Date.now() - 3600e3, Math.max(FIRST, at))).toISOString().slice(0, 19) + "Z");
    location.replace(u);
  }
  for (let y = new Date(FIRST).getUTCFullYear(); y <= now.getUTCFullYear(); y++) yearSel.add(new Option(String(y), String(y)));
  M.forEach((m, i) => monSel.add(new Option(m, String(i))));
  const yearDD = dropdown(yearSel), monDD = dropdown(monSel);
  /** Show a day (UTC midnight, held to the archives' span) in the three fields and the calendar's copy. */
  const setDay = (ms) => {
    const d = new Date(Math.min(LAST, Math.max(FIRST, ms))), y = d.getUTCFullYear();
    yearSel.value = String(y); monSel.value = String(d.getUTCMonth()); day.value = String(d.getUTCDate()).padStart(2, "0");
    date.value = ymd(d.getTime());
    day.setCustomValidity("");
    for (const o of monSel.options) {                         // months with no day in the span, greyed for this year
      const m = +o.value; o.disabled = Date.UTC(y, m, dim(y, m)) < FIRST || Date.UTC(y, m, 1) > LAST;
    }
    yearDD.sync(); monDD.sync();
  };
  /** The day the fields describe, or null while the day field is not a day of that month. */
  const chosen = () => {
    const y = +yearSel.value, m = +monSel.value, s = day.value.trim();
    return /^\d{1,2}$/.test(s) && +s >= 1 && +s <= dim(y, m) ? Date.UTC(y, m, +s) : null;
  };
  /** The year or month changed: keep the day of the month, or the month's last day if it is shorter. */
  const keepDay = () => {
    const y = +yearSel.value, m = +monSel.value, d = +day.value.trim() || +date.value.slice(8, 10) || 1;
    setDay(Date.UTC(y, m, Math.min(Math.max(d, 1), dim(y, m))));
  };
  yearSel.addEventListener("change", keepDay);
  monSel.addEventListener("change", keepDay);
  // The arrow keys on a closed menu step the year and the month as they step the day and the time (up is later).
  // Enter, Space or Alt+↓ opens the list.
  const stepMonths = (n) => {
    const m = +monSel.value + n, y = +yearSel.value + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
    const d = +day.value.trim() || +date.value.slice(8, 10) || 1;
    setDay(Date.UTC(y, mm, Math.min(Math.max(d, 1), dim(y, mm))));
  };
  for (const [dd, n] of [[yearDD, 12], [monDD, 1]]) {
    dd.btn.addEventListener("keydown", (e) => {
      if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || e.altKey || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      stepMonths(e.key === "ArrowUp" ? n : -n);
    });
  }
  day.addEventListener("input", () => {
    day.setCustomValidity("");
    const v = day.value.replace(/[^0-9]/g, "").slice(0, 2);
    if (v !== day.value) day.value = v;
  });
  day.addEventListener("focus", () => day.select());
  day.addEventListener("blur", () => {                        // 0 → 1 and 31 in November → 30; empty → as it was
    const y = +yearSel.value, m = +monSel.value, s = day.value.trim();
    if (!s) { setDay(Date.parse(date.value + "T00:00:00Z")); return; }
    setDay(Date.UTC(y, m, Math.min(Math.max(+s, 1), dim(y, m))));
  });
  day.addEventListener("keydown", (e) => {                    // a day, or a week with Shift, across months and years
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const d = chosen() ?? Date.parse(date.value + "T00:00:00Z");
    e.preventDefault();
    setDay(d + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 7 : 1) * DAY);
    day.select();
  });
  // The calendar belongs to the unseen field. A browser closes a field's calendar when the field loses the focus, and
  // this field never has it, so a press elsewhere left the calendar open (user report, 2026-11-12). The page closes it
  // instead: a press anywhere but the calendar's two buttons, Escape, the wheel, or either button again. No browser has
  // a call that closes a picker, but each closes it with its field, so the field leaves the page for a frame.
  // A pick does not end it: some browsers keep the calendar open after a day is picked, and that open calendar then
  // wrote its day back over the year or month chosen next (user report, 2026-11-12). So the page goes on closing it
  // after a pick, and the field's day is taken only while the calendar is open.
  const canCalendar = typeof date.showPicker === "function";
  const moment = $("#la-moment");
  let calOpen = false;
  /** Whether the browser says its calendar is open (`:open`), or null where it cannot say. */
  const browserSaysOpen = () => { try { return date.matches(":open"); } catch (e) { return null; } };
  const closeCalendar = () => {
    if (!calOpen) return;
    calOpen = false;
    date.blur();
    date.style.display = "none";
    requestAnimationFrame(() => { date.style.display = ""; });
  };
  // A finger's calendar opens when the field itself gets the focus: Safari's showPicker() on an iPad says nothing and opens nothing (iPadOS 26.5). So there the unseen field lies
  // over its button and takes the tap itself (css/app.css), and it is closed by Safari, with the focus.
  const byFinger = window.matchMedia("(pointer: coarse)");
  const openCalendar = () => { if (byFinger.matches) { date.focus({ preventScroll: true }); return; } try { date.showPicker(); calOpen = true; } catch (e) { yearDD.btn.focus(); } };
  date.addEventListener("focus", () => { if (byFinger.matches) calOpen = true; });
  date.addEventListener("blur", () => { if (byFinger.matches) calOpen = false; });
  // The button again: closed if it is open (where the browser can say, it decides: a calendar that closed itself on a
  // pick opens again at once).
  const toggleCalendar = () => {
    if (calOpen && browserSaysOpen() !== false) { closeCalendar(); return; }
    calOpen = false;                                          // it closed itself after a pick
    openCalendar();
  };
  const inCalendarButtons = (t) => cal.contains(t) || moment.contains(t) || t === date;
  cal.hidden = !canCalendar;
  cal.addEventListener("click", toggleCalendar);
  window.addEventListener("pointerdown", (e) => { if (calOpen && !inCalendarButtons(e.target)) HsoDevice.after(e, closeCalendar); }, true);
  window.addEventListener("focusin", (e) => { if (calOpen && e.target !== date && !inCalendarButtons(e.target)) closeCalendar(); }, true);
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCalendar(); }, true);
  window.addEventListener("wheel", closeCalendar, { capture: true, passive: true });
  const fromCalendar = () => { if (calOpen && date.value) setDay(Date.parse(date.value + "T00:00:00Z")); };
  date.addEventListener("input", fromCalendar);
  date.addEventListener("change", fromCalendar);
  setDay(Date.UTC(shown.getUTCFullYear(), shown.getUTCMonth(), shown.getUTCDate()));
  time.value = shown.toISOString().slice(11, 16);
  // Now: in to real time; out again by loading a date and time, or an event
  const nowBtn = $("#live-now");
  if (nowBtn) {
    nowBtn.setAttribute("aria-pressed", String(NOW));
    nowBtn.title = NOW ? "Real time: the view follows the clock. Load a date and time, or pick an event, to leave it."
                       : "Real time: the present, following the clock, with NOAA's real-time solar wind";
    nowBtn.addEventListener("click", () => {                 // (no data windows in real time: ?open= is dropped)
      if (NOW) { window.dispatchEvent(new CustomEvent("hso-to-now")); return; }   // (the strip of time may have been moved: js/now-globe.js)
      const u = new URL(location.href), lens = window.Lens ? Lens.back(raw) : null; u.searchParams.set("t", "now"); u.searchParams.delete("open"); if (lens) u.searchParams.set("lens", lens); location.assign(u);   // (to the lens that the present was left with)
    });
  }
  if (NOW) {
    document.body.classList.add("now-mode");
    $("#la-moment").title = "Real time (UTC), following the clock: choose a moment to leave it";
    // a phone's bar at the present is one line: this button opens the date and Load under it (css/now-globe.css)
    const when = $("#live-when");
    when.addEventListener("click", () => when.setAttribute("aria-expanded", String(document.body.classList.toggle("ng-when"))));
    // The clock fills the date and the time (hso-now.js's tickClock calls HSO_showNow each minute) until the visitor
    // starts to change one: a press or a key in the date fields or the time, or a pick from the calendar.
    const edited = (e) => { if (!(e && e.key === "Tab")) time.dataset.edited = "1"; };
    for (const el of [$(".la-date"), time]) { el.addEventListener("pointerdown", edited); el.addEventListener("keydown", edited); }
    for (const ev of ["input", "change"]) date.addEventListener(ev, edited);
    window.HSO_showNow = (ms) => {
      if (time.dataset.edited || form.contains(document.activeElement)) return false;
      const d0 = ms - (ms % DAY);
      if (d0 > LAST) {                                       // past midnight UTC: the new day (and year) can be shown
        LAST = d0; date.max = ymd(LAST);
        const y = new Date(LAST).getUTCFullYear();
        if (![...yearSel.options].some(o => +o.value === y)) { yearSel.add(new Option(String(y), String(y))); }
      }
      setDay(d0);
      time.value = new Date(ms).toISOString().slice(11, 16);
      return true;
    };
  }
  // The time is typed on the 24-hour clock. (A type="time" field follows the visitor's locale, and in a 12-hour one
  // shows "02:41 PM" for 14:41 UTC.) 1441, 14:41 and 9:05 are all taken; the arrow keys step it by a minute.
  const hhmm = (s) => { const m = /^\s*(\d{1,2})(?::?(\d{2}))?\s*$/.exec(s); if (!m) return null; const h = +m[1], mi = +(m[2] || 0); return h < 24 && mi < 60 ? `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}` : null; };
  time.addEventListener("input", () => { time.setCustomValidity(""); const d = time.value.replace(/[^0-9]/g, "").slice(0, 4); if (!time.value.includes(":") && d.length === 4) time.value = `${d.slice(0, 2)}:${d.slice(2)}`; });
  time.addEventListener("blur", () => { const v = hhmm(time.value); if (v) time.value = v; });
  time.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const v = hhmm(time.value); if (!v) return;
    e.preventDefault();
    const t = ((+v.slice(0, 2) * 60 + +v.slice(3) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)) % 1440 + 1440) % 1440;
    time.value = `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = chosen();
    if (d === null) {
      day.setCustomValidity(`A day of ${M[+monSel.value]} ${yearSel.value}: 1 to ${dim(+yearSel.value, +monSel.value)}`);
      day.reportValidity(); return;
    }
    if (d < FIRST || d > LAST) {
      const f = new Date(FIRST);
      day.setCustomValidity(`Helios Live opens moments from ${f.getUTCDate()} ${M[f.getUTCMonth()]} ${f.getUTCFullYear()} to today`);
      day.reportValidity(); return;
    }
    const v = hhmm(time.value);
    if (!v) { time.setCustomValidity("A time in UTC on the 24-hour clock, such as 14:41"); time.reportValidity(); return; }
    time.value = v;
    go(`${ymd(d)}T${v}Z`);
  });
  // A date pasted anywhere in the bar (2017-07-11, 2017-07-11 22:34, 2017-07-11T22:34:00Z) fills the date and the time.
  form.addEventListener("paste", (e) => {
    const m = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2}))?/.exec(e.clipboardData?.getData("text") || "");
    if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > dim(+m[1], +m[2] - 1)) return;   // an ordinary paste
    e.preventDefault();
    setDay(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    const t = m[4] ? hhmm(`${m[4]}:${m[5]}`) : null;
    if (t) { time.value = t; time.setCustomValidity(""); }
  });
  const stamp = `${shown.getUTCDate()} ${M[shown.getUTCMonth()]} ${shown.getUTCFullYear()} ${shown.toISOString().slice(11, 16)} UTC`;
  document.title = NOW ? `Helios Live · Now · ${stamp}` : `Helios Live · ${stamp}`;
  $("#rail-day").textContent = `${M[shown.getUTCMonth()]} ${shown.getUTCDate()}`;
  $("#rail-year").textContent = shown.getUTCFullYear();
  $("#rail-hm").textContent = shown.toISOString().slice(11, 16);

  // the event menu (assets/data/live/events.json), grouped, with the one on screen selected
  fetch("assets/data/live/events.json").then(r => r.json()).catch(() => []).then((list) => {
    const groups = new Map();
    for (const ev of list) { if (!groups.has(ev.group)) groups.set(ev.group, []); groups.get(ev.group).push(ev); }
    for (const [g, evs] of groups) {
      const og = document.createElement("optgroup");
      og.label = g;
      for (const ev of evs) {
        const d = new Date(ev.t), o = document.createElement("option");
        o.value = ev.t;
        o.textContent = `${ev.short} · ${d.getUTCDate()} ${M[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
        o.title = `${ev.name} (${ev.ref})`;
        og.appendChild(o);
      }
      pick.appendChild(og);
    }
    const cur = NOW ? null : list.find(ev => Math.abs(Date.parse(ev.t) - at) < 60e3);
    if (cur) { pick.value = cur.t; ref.hidden = false; ref.textContent = `${cur.name} · ${cur.ref}`; ref.title = ref.textContent; }
  });
  // the listed events are MMS's. The present opens on the globe by itself, and MMS is not in that view: from there an event opens on the magnetosphere
  pick.addEventListener("change", () => { if (pick.value) go(pick.value, !(NOW && !/rung=(?!leo)/.test(location.hash))); });

  // ── what is loading: a pill in the bar, its list behind it ──
  const pill = $("#la-status"), pillText = $("span", pill), tasksEl = $("#la-tasks");
  const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const word = { loading: "fetching…", ok: "✓", none: "no data", error: "failed", short: "incomplete" };
  let failed = null;
  // The screen where the view is not up LIST_AFTER ms after the page's start, on a slow line or a slow machine: each fetch, and what became of it.
  // (js/hso-live.js opens the view about 2 s after the page's start, whatever the archives do. A list that came before that was gone again a moment later.)
  const stageLoad = $("#stage-loading"), stageEl = $("#stage");
  const mark = { loading: '<i class="ld-spin" aria-hidden="true"></i>', ok: '<i class="ld-ok" aria-hidden="true">✓</i>', none: '<i class="ld-none" aria-hidden="true">–</i>', error: '<i class="ld-err" aria-hidden="true">✕</i>', short: '<i class="ld-short" aria-hidden="true">!</i>' };
  const said = { loading: "fetching", ok: "done", none: "no data", error: "failed", short: "incomplete" };
  const LIST_AFTER = 3000;
  let listed = 0, latest = null;
  function loadingCard(tasks) {
    latest = tasks;
    if (!stageLoad || !stageEl || stageEl.classList.contains("ready") || failed || !tasks.length) return;
    const wait = LIST_AFTER - performance.now();
    if (wait > 0) { clearTimeout(listed); listed = setTimeout(() => loadingCard(latest), wait); return; }
    const done = tasks.filter(([, v]) => v !== "loading").length;
    stageLoad.innerHTML = `<span class="ld-card" role="status"><b class="ld-h">Fetching</b>`
      + `<span class="ld-sub">Requesting data from the following sources: ${done} of ${tasks.length} finished</span>`
      + `<span class="ld-bar"><u style="width:${(100 * done / tasks.length).toFixed(0)}%"></u></span>`
      + `<ul>${tasks.map(([k, v, , note]) => `<li class="${esc(v)}">${mark[v] || ""}<span>${esc(k)}</span><em>${esc(note || said[v] || "")}</em></li>`).join("")}</ul>`
      + `<span class="ld-foot">The view opens in a moment. What comes later is added.</span></span>`;
  }
  const narrow = window.matchMedia("(max-width: 1080px)");      // a phone's bar and a tablet's have room for a few letters: more of them would take the room of the list of events, and move the fields of the date
  let told = null;
  const lines = (tasks) => `<ul>${tasks.map(([k, v, , note]) => `<li class="${esc(v)}"><span>${esc(k)}</span><b>${esc(note || word[v] || "")}</b></li>`).join("")}</ul>`;
  /** NOAA's other files that the present's globe shows (the wind's, the monitor's position and Kp are among the tasks already), as lines of the list. */
  const NOAA = [["aurora", "Aurora forecast (NOAA SWPC, OVATION)"], ["kpFc", "Kp forecast (NOAA SWPC)"], ["xray", "X-rays (NOAA SWPC, GOES)"], ["prot", "Protons (NOAA SWPC, GOES)"]];
  const ofNoaa = () => { const st = (window.HSO_NOW || {}).state || {}; return NOAA.filter(([k]) => st[k]).map(([k, name]) => [name, st[k].fails ? "error" : st[k].fetched ? "ok" : "loading"]); };
  if (atNow) window.addEventListener("hso-now", () => { if (told && document.body.classList.contains("ng-leo")) tell(told); });
  for (const ev of ["hso-rung", "hso-pass"]) window.addEventListener(ev, () => setTimeout(() => { if (told) tell(told); }));   // (another view shows other things: js/now-globe.js sets ng-leo)
  narrow.addEventListener("change", () => { if (told) tell(told); });
  window.addEventListener("hso-live", tell);
  function tell(e) {
    told = e;
    // On the present's globe the bar speaks of what that view shows. The spacecraft's positions are the other views': they stand in the list, under their own head
    const { tasks: all, bytes, kept, short = "" } = e.detail, globe = document.body.classList.contains("ng-leo"), tasks = globe ? [...all.filter(q => !q[5]), ...ofNoaa()] : all, others = globe ? all.filter(q => q[5]) : [];
    const busy = tasks.filter(([, v]) => v === "loading").length, bad = tasks.filter(([, v]) => v === "error").length;
    const mb = `${((bytes + (kept || 0)) / 1e6).toFixed(1)} MB`, all0 = globe && !(bytes + (kept || 0));   // (NOAA's files are not in the count: "0.0 MB" beside a full globe)
    const size = all0 ? "Loaded" : mb, and = all0 ? "" : ` · ${mb}`;
    pill.classList.toggle("busy", busy > 0); pill.classList.toggle("bad", !busy && (bad > 0 || !!failed)); pill.classList.toggle("short", !busy && !bad && !failed && !!short);
    pillText.textContent = narrow.matches ? (failed ? "Failed" : busy ? `${busy} left` : bad ? `${bad} failed` : short ? "Incomplete" : size)
      : failed ? "Could not load" : busy ? `Loading ${busy}…` : bad ? `${bad} failed${and}` : short ? `Incomplete${and}` : size;
    pill.title = busy ? "Fetching from the archives: click for the list" : short || "What was fetched for this moment";
    tasksEl.innerHTML = `<p class="ls-h">${all0 ? "For this view" : `${(bytes / 1e6).toFixed(1)} MB from the archives${kept > 0 ? ` · ${(kept / 1e6).toFixed(1)} MB from this browser's copy` : ""}`}</p>`
      + (short ? `<p class="ls-short">${esc(short)}</p>` : "")
      + lines(tasks) + (others.length ? `<p class="ls-h">For the other views</p>${lines(others)}` : "");
    loadingCard(tasks);
  }
  window.addEventListener("hso-failed", (e) => { failed = e.detail || " "; pill.classList.remove("busy"); pill.classList.add("bad"); pillText.textContent = narrow.matches ? "Failed" : "Could not load"; });
  const showTasks = (on) => { tasksEl.hidden = !on; pill.setAttribute("aria-expanded", String(on)); };
  pill.addEventListener("click", (e) => { e.stopPropagation(); showTasks(tasksEl.hidden); });
  document.addEventListener("click", (e) => { if (!tasksEl.hidden && !tasksEl.contains(e.target)) showTasks(false); });

  // ── About, and the rail ──
  const about = $("#la-about");
  const openAbout = () => { if (about.open) return; about.showModal(); if (finger.matches) { about.tabIndex = -1; about.focus({ preventScroll: true }); } };   // (no keyboard's ring about its button before a finger)
  $("#la-about-btn").addEventListener("click", openAbout);
  $("#la-info").addEventListener("click", openAbout);
  // (a small screen has neither button at a past moment: View's sheet ends with one. css/app.css shows it there)
  window.addEventListener("hso-ready", () => { const v = $(".hv-panel"); if (!v || atNow) return; const b = document.createElement("button"); b.type = "button"; b.className = "hv-about"; b.textContent = "About the data"; b.addEventListener("click", openAbout); v.append(b); });
  about.addEventListener("click", (e) => { if (e.target === about) about.close(); });   // a click on the backdrop
  moment.addEventListener("click", () => { if (canCalendar) toggleCalendar(); else yearDD.btn.focus(); });
  $("#la-hso").addEventListener("click", () => {           // the screen as it opens: the top view, at the magnetosphere's scale
    $('#stage [data-rung="mag"]')?.click(); $('#stage [data-preset="top"]')?.click();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") showTasks(false); });
})();

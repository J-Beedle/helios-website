/* The magnetometers of the LEO view (2026-12-22): which station's data are asked for and when, the arrows on the globe, their key and hover cards, and what
 * the Ground card says. The stations, the servers and how a change is measured are in js/ground-data.js, a station's window in
 * js/ground-window.js. js/hsoview.js calls begin() once a redraw and then the drawing parts, each in its place among the view's own.
 *
 * What an arrow is
 *   - The change of the horizontal field from a quiet day near that date, drawn along the ground: its tip lies that way, at a great-circle
 *     distance that grows with the change. Near the edge of the globe the ground is seen at a slant, so an arrow there looks shorter. One scale
 *     for the hours of the time bar, held while it plays.
 *   - "Rotated 90°" turns it clockwise seen from above: the direction of the equivalent current, the horizontal current overhead that would make
 *     this change (Amm & Viljanen 1999, Earth Planets Space 51, 431–440, doi:10.1186/BF03352247). It has no currents along
 *     the field in it and none in the ground, and gives a direction and a pattern, not an ampere.
 *   - A square is a station: filled with a value at the minute on screen, open without one. Nothing is filled in between.
 *
 * What is asked for
 *   - The stations in view, the ones nearest the middle first: the moment's UT day, then the station's quiet day, then other days of the time bar.
 *     At most 3 requests are in flight, 3 a second, 2 at one server. Days of the past are kept in this browser for a month.
 *   - INTERMAGNET holds back the data of some stations. Canada's come a day late.
 */
(function (root) {
  "use strict";
  const D0 = root.GroundData || (typeof require !== "undefined" ? require("./ground-data.js") : null);
  const { BY_CODE, running, GRADES, listed, leftOut, parseGin, parseUsgs, parseMade, parseCda, intoDay, levelOf, LISTED, quietNear, parseQuietList, parseDaily, quietDays,
          along, azimuth, turned, pointName, distanceKm, spread, ARC_MAX, fullScale, LONGEST, arcAt, keyChange, dipole, axesOf, fits, sameZero, toNorth, magnetic,
          BGS, USGS, KYOTO, SWPC, CDAS, SERVERS, Gate, Kept, dayStart, isoDay, dayText, signed } = D0;
  const MIN = 60e3, HOUR = 3600e3, DAY = 864e5, DEG = Math.PI / 180;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16), isoMin = (ms) => new Date(ms).toISOString().slice(0, 16) + ":00Z";
  const INK = "240,240,250", C = { ink: "#f0f0fa", sec: "#c7c7c7" };
  /** How long a quiet day of the last 75 days that came without a value is left alone, by the number of times it came so: 10 minutes, 20, 40, then an hour. (The
   *  USGS service gave such answers for two minutes on 2026-12-25, with status 200. A station can also have nothing on that day.) */
  const emptyPause = (tries) => Math.min(60, 10 * 2 ** (tries - 1)) * MIN;
  const UI = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, sans-serif', MONO = 'ui-monospace, "SF Mono", Menlo, monospace';

  // ───────────────────────── the layer ─────────────────────────
  /** What the LEO view draws of the magnetometers. o: { request (draw again), span: () => [first, last] ms of the time bar, playing: () => bool,
   *  canOpen: a click opens a station's record }. */
  function layer(o) {
    const gate = Gate(), days = new Map(), memo = new Map();
    const st = { on: false, paused: false, arrows: "field", ms: 0, full: 0, seen: [], first: [], also: null, marks: [], told: "", timer: 0, version: 0, noUsgs: -1e15, tried: -1e15, scaled: null };
    const span = () => { const s = o.span && o.span(); return s || [st.ms - 2 * HOUR, st.ms + 2 * HOUR]; };
    const playing = () => !!(o.playing && o.playing());
    const changed = () => { st.version++; memo.clear(); o.request(); };

    // ── the magnetometers ──
    /** The present is read from the USGS service where it has the station; the past from INTERMAGNET. One source for a station's day and its quiet day.
     *  While the USGS service does not answer, INTERMAGNET stands in for it, for half an hour at a time, or until the time that the service named. Where INTERMAGNET has nothing for the day
     *  either, one request every two and a half minutes finds out whether the USGS service is back (askBack). */
    const isUsgs = (s) => !s.cda && s.usgs && Date.now() - span()[1] < 36 * HOUR, standsIn = (s) => isUsgs(s) && Date.now() - st.noUsgs <= 30 * MIN;
    const sourceOf = (s) => (s.cda ? "cda" : isUsgs(s) && !standsIn(s) ? "usgs" : "bgs");
    /** Whether a server is not waited for: it does not answer, or it asked for more than a minute's rest. */
    const dead = (src) => gate.down(SERVERS[src][0]) || gate.named(SERVERS[src][0]) > MIN;
    const idOf = (src, s, day) => `${src}|${s.code}|${isoDay(day)}`;
    /** Where a station's quiet day is kept: of CDAWeb's magnetometers only ten-minute means are read for it, a tenth of the size. */
    const quietSource = (s) => (s.cda ? "cda10" : sourceOf(s));
    /** The UT days the time bar covers, the moment's first. */
    const wanted = () => { const [a, b] = span(), d = dayStart(st.ms), out = [d]; for (let x = dayStart(a); x <= b; x += DAY) if (x !== d) out.push(x); return out; };
    /** (INTERMAGNET's server answers by whole UT days, the minutes that are not in yet as missing.) */
    const dayURL = (src, s, day, from = day, format = "json") => (src === "usgs" ? `${USGS}?id=${s.code}&elements=X,Y,Z&format=${format}&sampling_period=60&type=adjusted&starttime=${isoMin(from)}&endtime=${isoMin(Math.min(day + DAY - MIN, Date.now()))}`
      : `${BGS}?Request=GetData&observatoryIagaCode=${s.code}&samplesPerDay=Minute&dataStartDate=${isoDay(day)}&dataDuration=1&publicationState=Best%20available&orientation=XYZF&format=${format}`);
    /** A UT day of a CDAWeb ground magnetometer: CDAWeb is asked to make means of `every` minutes, says where it put them, and they are read there. A
     *  mean is centered on its time tag, so the one-minute means begin half a minute before the day. */
    async function cdaDay(s, day, every) {
      const a = day - (every === 1 ? MIN / 2 : 0), at = (ms) => new Date(ms).toISOString();
      // (the page's own requests to this service stand in one line, four at a time, since a sixth is refused: these stand in it too)
      const { cdasTurn: line = (f) => f(), cdaTurn: turn = async () => {} } = root.HSO_SOURCE || {};   // (turn: CDAWeb is sent three requests a second, the page's own before these)
      const file = await line(async () => { await turn(); return gate.ask(CDAS, "json", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ TextRequest: {
        TimeInterval: { Start: at(a), End: at(a + DAY) }, DatasetRequest: { DatasetId: s.cda, VariableName: [`thg_mag_${s.code.toLowerCase()}`] }, Compression: "Gzip", Format: "CSV",
        BinData: { Interval: every * 60, InterpolateMissingValues: false, SigmaMultiplier: 0, OverrideDefaultBinning: true } } }) }, parseMade); });
      if (!file) return { t: [], v: [], grade: "", by: "" };  // no data that day
      await turn();
      return gate.ask(file, "gzip", {}, (text) => parseCda(text, s, every));
    }
    async function loadDay(src, s, day) {
      const id = idOf(src, s, day), was = days.get(id), old = was && was.v ? was : null, settled = Date.now() - day > 46 * DAY;
      days.set(id, old ? Object.assign(old, { busy: true }) : { state: "loading" });
      try {
        if (settled && !old) { const k = await Kept.get(id); if (k && k.v.length === 4320) { const d = intoDay(day, { t: [], v: [], grade: k.grade, by: k.by, bad: k.cut.map(m => day + m * MIN) }, k.v); days.set(id, Object.assign(d, { state: d.n ? "ready" : "none", at: Date.now() })); return; } }
        const from = old && old.until ? Math.max(day, old.until - 5 * MIN) : day;   // (the USGS service: what is new)
        const got = s.cda ? await cdaDay(s, day, src === "cda10" ? 10 : 1) : await gate.ask(dayURL(src, s, day, from), "json", {}, src === "usgs" ? parseUsgs : parseGin);
        const d = intoDay(day, got, old ? old.v : undefined);
        days.set(id, Object.assign(d, { state: d.n ? "ready" : "none", at: Date.now() }, d.n ? {} : { tries: 1 + (was && was.state === "none" ? was.tries : 0) }));
        if (settled && d.n) Kept.put(id, d);
      } catch (e) {
        // An error whose words say that there are no data is an answer. After any other the day is asked for again, twice, after a pause, and then every
        // ten minutes; a server that is down is not the day's fault, so that does not count.
        const down = dead(src), tries = ((was && was.tries) || 0) + (down ? 0 : 1);
        if (down && src === "usgs") { const more = gate.named(USGS) - 30 * MIN; st.tried = Date.now(); st.noUsgs = st.tried + (gate.down(USGS) ? Math.max(0, more) : more); }
        if (old && e.none && old.state === "none") old.tries++;
        days.set(id, old ? Object.assign(old, { busy: false, at: Date.now() }) : e.none ? Object.assign(intoDay(day, { t: [], v: [] }), { state: "none", tries: 1, at: Date.now() }) : { state: "failed", tries, at: Date.now() });
      }
    }
    /* The quiet days to choose from. For a month of the page's own list nothing is asked. For a later one, the months since are asked of WDC Kyoto once
     * they are 30 days past, and NOAA's table for the last 75 days: so the present does not wait for Kyoto. */
    const later = { list: { data: [], at: 0, state: "" }, daily: { data: [], at: 0, state: "" } };
    let picked = { key: "", days: null };
    const wants = () => { const age = Date.now() - st.ms; return [age < 75 * DAY ? "daily" : "", st.ms >= LISTED && age > 30 * DAY ? "list" : ""].filter(Boolean); };
    async function loadLater(k) {
      const L = later[k];
      L.state = L.state === "ready" ? "again" : "loading";   // (what is here stays in use)
      try {
        const got = k === "daily" ? await gate.ask(SWPC, "text", {}, parseDaily) : await gate.ask(`${KYOTO}?id=month_qddays&time.min=${isoMin(LISTED)}&time.max=${isoMin(Date.now() - HOUR)}&format=csv`, "text", {}, parseQuietList);
        L.data = got;
        L.state = "ready";
      } catch (e) { L.state = L.data.length ? "ready" : "failed"; }
      L.at = Date.now();
    }
    /** The choices for the moment, or null while none is known. While the view plays they are held for up to 45 days, so that the zero does not change
     *  at 00 UT and no arrow has to wait for another day. */
    function quietNow() {
      const key = `${isoDay(st.ms)}|${later.list.at}|${later.daily.at}|${wants().join()}`;
      if (picked.key === key || (playing() && picked.days && Math.abs(picked.days[0].day - st.ms) < 45 * DAY)) return picked.days;
      if (wants().some(k => !later[k].at)) return null;
      const out = quietDays(st.ms, quietNear(st.ms).concat(later.list.data), later.daily.data, Date.now()).filter(q => Math.abs(q.day - st.ms) < 120 * DAY);
      picked = { key, days: out.length ? out : null };
      return picked.days;
    }
    /** A zero from another season: the main field changes by some nT in that time, and preliminary data can step. Between 2026-10-25 and
     *  2026-12-13 the level moved by 2 to 17 nT at 33 of 36 stations, by 31 nT at Scott Base and by 74 nT at Nurmijärvi. */
    const farZero = (day) => { const n = Math.round(Math.abs(day - st.ms) / DAY); return n > 35 ? ` That day is ${n} days away, so zero can be off by some tens of nT.` : ""; };
    /** No quiet day is known, and a server that has them did not answer. */
    const noQuiet = () => !quietNow() && wants().some(k => later[k].state === "failed");
    /** A station's quiet day: the first of the choices with at least three quarters of its minutes, and not left out by the station where it has
     *  better data for the moment's day. { day, says, v, level, grade } or what is missing. wait: it is not known yet; next: the day to ask for, once `after`.
     *  Without `wait` that is a recent day that came without a value: a server can answer so for some minutes, and until then the next quiet day stands in. */
    function quietOf(s) {
      const q = quietNow(), src = sourceOf(s), D = days.get(idOf(src, s, dayStart(st.ms))); let odd = false, next, after = Infinity;
      if (!q) return { wait: !noQuiet(), list: noQuiet() };
      for (const c of q) {
        const d = days.get(idOf(quietSource(s), s, c.day));
        if (!d || d.state === "loading") return { wait: true, next: c.day };
        if (d.state === "failed") { if (d.tries < 3) return { wait: true, next: c.day, after: d.at + 8e3 * d.tries }; continue; }
        if (d.state === "none" && !s.cda && !d.busy && Date.now() - c.day < 75 * DAY) { const t = d.at + emptyPause(d.tries); if (t < after) { next = c.day; after = t; } }
        if (D && D.v && GRADES.indexOf(D.grade) >= 2 && leftOut(c.day, d.grade, st.ms, D.grade, Date.now())) continue;
        if (d.n >= 1080) { if (!d.level) { d.level = levelOf(d.v); if (s.cda) d.level.axes = axesOf(s, d.level, c.day); d.level.odd = !fits(s, d.level, c.day, d.grade); } if (d.level.odd) { odd = true; continue; } return { day: c.day, says: c.says, v: d.v, level: d.level, grade: d.grade, first: c === q[0], next, after }; }
      }
      return { wait: false, odd, next, after };
    }
    /** Whether the day D of a station has the zero and the axes of its quiet day q. Worked out once for the two. */
    function same(s, D, day, q) {
      if (!D.same || D.same.day !== q.day) D.same = { day: q.day, ok: sameZero(s, D, day, q) };
      return D.same.ok;
    }
    const ODD = "Its north and east values do not fit the Earth's field there. No arrow is drawn.";
    /** The change at `ms`: { n, e, d (nT), at } from the station's quiet day, or { why } it is not known (busy: it may still come; down: its server does
     *  not answer; cut: its samples jump). It is the value of the clock's minute; while playing, between two minutes. */
    function changeAt(s, ms) {
      const src = sourceOf(s), day = dayStart(ms), dayOf = (d) => days.get(idOf(src, s, d)), D = dayOf(day), q = quietOf(s), L = q.level, A = L && L.axes;
      const at = (W, m) => {                                // the change in minute m of a day
        const k = 3 * m;
        if (!(W && W.v && m >= 0 && m < 1440 && Number.isFinite(W.v[k]) && Number.isFinite(W.v[k + 1]))) return null;
        const n = W.v[k] - L.x, e = W.v[k + 1] - L.y;
        return [...(A ? toNorth(n, e, A.turn) : [n, e]), W.v[k + 2] - L.z];
      };
      // the present: the newest minute stands in for the ones still on their way, and says so; just after 00 UT it is of the day before
      const newest = () => {
        if (!L || (A && !A.ok) || Date.now() - ms >= 20 * MIN) return null;
        const d0 = [day, day - DAY].find(d => { const W = dayOf(d); return W && W.until && ms >= W.until && ms - W.until <= 20 * MIN; }), W = d0 != null && dayOf(d0);
        if (!W || leftOut(d0, W.grade, q.day, q.grade, Date.now()) || !same(s, W, d0, q)) return null;
        const w = at(W, Math.round((W.until - d0) / MIN));
        return w && { n: w[0], e: w[1], d: w[2], at: W.until, late: true };
      };
      const mute = { why: `${SERVERS[src][1]} does not answer.`, down: true };
      if (!D || D.state === "loading" || D.state === "failed" || D.state === "none") {
        const w = newest(); if (w) return w;
        if (isHeld(s, ms) && (!D || D.state !== "failed")) return { why: heldSays(s) };
        if (!D || D.state === "loading") return dead(src) ? mute : { why: "Loading…", busy: true };
        if (D.state === "failed") return dead(src) ? mute : { why: `${SERVERS[src][1]} did not answer.`, down: true };
        const none = `${SERVERS[src][1]} has no data for this day${day + DAY > Date.now() ? " yet" : ""}.`;
        return standsIn(s) ? { why: `${SERVERS.usgs[1]} does not answer. ${none}`, down: true, of: "usgs" } : { why: none };   // (the silent one is named too)
      }
      if (!L && q.odd) return { why: ODD, left: true, axes: true };
      if (!L) return { why: q.list ? "The list of quiet days did not arrive." : !q.wait ? "Its server has no full quiet day near this one, so no change can be told." : dead(src) ? mute.why : "Loading its quiet day…", busy: !!q.wait && !dead(src), down: !!q.wait && dead(src) };
      if (leftOut(day, D.grade, q.day, q.grade, Date.now())) return { why: D.grade === "reported" ? "Only data as the station sent them. They have no fixed zero, so no change is drawn." : "The station left this day out of its quasi-definitive data. Its preliminary values are not drawn as an arrow.", left: true };
      if (A && !A.ok) return { why: "The axes of its data do not fit magnetic north. No arrow is drawn.", left: true, axes: true };
      if (!same(s, D, day, q)) return { why: ODD, left: true, axes: true };
      const f = (ms - day) / MIN, m = Math.floor(f);
      if (playing()) { const a = at(D, m), b = at(D, Math.ceil(f)), u = f - m; if (a && b) return { n: a[0] + (b[0] - a[0]) * u, e: a[1] + (b[1] - a[1]) * u, d: a[2] + (b[2] - a[2]) * u, at: ms }; }
      const v = at(D, m);
      if (v) return { n: v[0], e: v[1], d: v[2], at: day + m * MIN };
      if (D.cut && D.cut.has(m)) return { why: "Left out: the samples in this minute jump by thousands of nT.", cut: true };
      return newest() || { why: D.until && ms > D.until && day + DAY > Date.now() - 2 * DAY ? `The newest value is of ${hhmm(D.until)} UT.` : "No value at this minute." };
    }
    const heldSays = (s) => `Published ${s.cda ? "some days" : s.held >= 48 * HOUR ? `${Math.round(s.held / DAY)} days` : "a day"} later.`;
    const isHeld = (s, ms) => s.held > 0 && Date.now() - ms < s.held;
    /** A station's changes minute by minute over [a, b] ms: v: north, east, down of each minute from t0 on; w: the quiet day's own at the
     *  same times of day; got: minutes with a value; quiet: as quietOf; grade, by: of the data; left: some of them are not to be trusted (leftOut);
     *  cut: how many minutes are left out because their samples jump. */
    function record(s, a, b) {
      const k = `rec|${s.code}|${a}|${b}`;
      if (memo.has(k)) return memo.get(k);
      const i0 = Math.ceil(a / MIN), n = Math.max(0, Math.floor(b / MIN) - i0 + 1), q = quietOf(s), src = sourceOf(s), v = new Float32Array(3 * n).fill(NaN), w = new Float32Array(3 * n).fill(NaN);
      let got = 0, cut = 0, left = false, grade = "", by = "";
      if (q.level) {
        const l = [q.level.x, q.level.y, q.level.z], A = q.level.axes, turn = (a, i) => { if (A && A.ok) [a[i], a[i + 1]] = toNorth(a[i], a[i + 1], A.turn); };
        if (A && !A.ok) left = true;                        // (drawn in the window as it came)
        for (let day = dayStart(a); day <= b; day += DAY) {
          const D = days.get(idOf(src, s, day)), m0 = day / MIN;
          if (D && D.n) { if (leftOut(day, D.grade, q.day, q.grade, Date.now()) || !same(s, D, day, q)) left = true; if (!grade || GRADES.indexOf(D.grade) < GRADES.indexOf(grade)) grade = D.grade; by = by || D.by; }
          if (D && D.cut) for (const m of D.cut) if (m0 + m >= i0 && m0 + m < i0 + n) cut++;
          for (let i = Math.max(0, m0 - i0); i < n && i0 + i < m0 + 1440; i++) {
            const m = 3 * (i0 + i - m0);
            for (let c = 0; c < 3; c++) { w[3 * i + c] = q.v[m + c] - l[c]; if (D && D.v) v[3 * i + c] = D.v[m + c] - l[c]; }
            turn(v, 3 * i); turn(w, 3 * i);
            if (Number.isFinite(v[3 * i])) got++;
          }
        }
      }
      const out = { t0: i0 * MIN, n, v, w, got, cut, quiet: q, left, grade, by };
      memo.set(k, out);
      return out;
    }
    /** The change that 95 % of the values inside the time bar stay under, nT, over every station whose days are in: so the scale changes when
     *  data come, not when the globe turns. (The largest value would leave most arrows too short to read: on 2024-05-11, 4 to 8 UT, it is
     *  1,941 nT at Lycksele, and half of all values are under 320.) { nT, n: the stations with data } */
    function ordinary() {
      const [a, b] = span(), k = `scale|${a}|${b}`, all = [];
      if (memo.has(k)) return memo.get(k);
      let n = 0;
      for (const s of running(st.ms)) { const r = record(s, a, b); if (r.got && !r.left) n++; if (r.got && !r.left) for (let i = 0; i < r.n; i += 2) { const h = Math.hypot(r.v[3 * i], r.v[3 * i + 1]); if (Number.isFinite(h)) all.push(h); } }
      all.sort((p, q) => p - q);
      const out = { nT: all.length ? all[Math.min(all.length - 1, Math.floor(0.95 * all.length))] : 0, n };
      memo.set(k, out);
      return out;
    }
    /** The next request of the magnetometers to a server that `open` lets through, or null: station by station from the middle of the view, its day and
     *  then its quiet day. */
    function nextMag(open) {
      const first = st.also && !st.first.includes(st.also) ? [...st.first, st.also] : st.first, all = [...first, ...st.seen.filter(s => !first.includes(s))];   // a window's stations first
      if (!st.on || !all.length) return null;
      const now = Date.now();
      for (const k of wants()) {
        const L = later[k], url = k === "daily" ? SWPC : KYOTO;
        if (L.state !== "loading" && L.state !== "again" && now - L.at > (L.state === "failed" ? 60e3 : 6 * HOUR) && open(url)) return { url, run: () => loadLater(k) };
      }
      const need = (s, day, first) => {                     // null: nothing to ask; else how
        const src = first ? sourceOf(s) : quietSource(s), D = days.get(idOf(src, s, day));
        if (D && (D.state === "loading" || D.busy)) return null;
        const url = SERVERS[src][0];
        if (!open(url) || (s.cda && [...days].filter(([k, d]) => d.state === "loading" && k.startsWith("cda")).length >= 2)) return null;   // (two days of CDAWeb's at once: each is two requests)
        if (D && D.state === "failed" && now - D.at < (D.tries >= 3 ? 10 * MIN : 8e3 * D.tries)) return null;
        const more = !D || D.state === "failed" || !first ? true : day + DAY > (D.until || 0) + 2 * MIN && day + DAY > now - 2 * DAY && now - D.at > (src === "usgs" ? 2 : 10) * MIN && st.ms > (D.until || 0);
        if (!more || day > now) return null;
        if (!D && isHeld(s, Math.min(day + DAY - 1, span()[1])) && isHeld(s, Math.max(day, span()[0]))) return null;   // nothing of the time bar is out yet
        return { url, run: () => loadDay(src, s, day) };    // (a quiet day at hand is asked for again only when quietOf says so)
      };
      const D = wanted(), stateOf = (s, d) => (days.get(idOf(sourceOf(s), s, d)) || { state: "" }).state;
      // a station whose request failed is asked for again after the others, so that one that fails each time cannot keep the server at rest for all
      all.sort((a, b) => (stateOf(a, D[0]) === "failed") - (stateOf(b, D[0]) === "failed"));
      for (const s of all) {
        const j = need(s, D[0], true); if (j) return j;
        if (!D.some(d => !["", "none", "failed"].includes(stateOf(s, d)))) continue;   // held back, no data, or not here: its quiet day is of no use
        const q = quietOf(s); if (q.next != null && !(q.after > now)) { const k = need(s, q.next, false); if (k) return k; }
      }
      for (const s of all) for (const d of D.slice(1)) { const j = need(s, d, true); if (j) return j; }
      return askBack(all, D[0], open);
    }
    /** Two failures leave the USGS service alone for half an hour. For a station of which its stand-in has nothing that day that is too long: it is asked
     *  for one of them again, and with an answer all of them are read there again (on 2026-12-25 it answered seconds after it had not). */
    function askBack(all, day, open) {
      if (Date.now() - st.tried < 150e3) return null;
      const s = all.find(s => { const D = standsIn(s) && days.get(idOf("bgs", s, day)); return D && D.state === "none"; });
      if (!s || !open(SERVERS.usgs[0])) return null;
      return { url: SERVERS.usgs[0], run: () => { st.tried = Date.now(); return loadDay("usgs", s, day).then(() => { if (!dead("usgs") && (days.get(idOf("usgs", s, day)) || {}).state !== "failed") st.noUsgs = -1e15; }); } };
    }

    // ── asking, one thing at a time ──
    /** A server that has to wait (busy, resting, not answering) holds back its own requests and no other's. */
    function pump() {
      clearTimeout(st.timer); st.timer = 0;
      if (st.paused || !st.on) return;
      let later = Infinity;
      const open = (url) => { const w = gate.wait(url); if (w > 0) later = Math.min(later, w === Infinity ? 200 : w); return !(w > 0); };
      for (let k = 0; k < 4; k++) {
        const w = gate.wait();
        if (w > 0) { later = Math.min(later, w === Infinity ? 200 : w); break; }
        const j = nextMag(open);
        if (!j) break;
        j.run().then(() => { changed(); pump(); });
        later = Math.min(later, 345);
      }
      // the present goes on: looked at again every half minute; so are a server that did not answer and a quiet day that came empty
      const again = (s) => { const q = quietOf(s); return !q.wait && q.next != null; };
      if (later === Infinity && (Date.now() - span()[1] < HOUR || st.marks.some(m => m.c.down || m.c.busy) || [...st.first, ...st.seen, ...(st.also ? [st.also] : [])].some(again))) later = 30e3;
      if (later !== Infinity) st.timer = setTimeout(pump, Math.max(30, later));
    }

    // ── drawing ──
    /** v: { ctx, dpr, W, H, ms, e: the globe's middle, r: px of its radius, basis: { right, down, toward } and geo: geographic → GSE (as the view
     *  has them), zoom, hovered: a station's code }. Called once a redraw, before
     *  anything else here. */
    let V = null;
    function begin(v) {
      V = v; st.ms = v.ms; v.arc = arcAt(v.zoom);
      const M = v.geo, back = (b) => [M[0] * b[0] + M[3] * b[1] + M[6] * b[2], M[1] * b[0] + M[4] * b[1] + M[7] * b[2], M[2] * b[0] + M[5] * b[1] + M[8] * b[2]];      // GSE → geographic: the transpose
      const R = back(v.basis.right), D = back(v.basis.down), T = back(v.basis.toward);
      v.R = R; v.D = D; v.T = T;
      /** Where a place on the ground is drawn: x, y and how far toward the viewer (1 at the middle, 0 on the limb). */
      v.at = (lat, lon) => { const a = lat * DEG, b = lon * DEG, x = Math.cos(a) * Math.cos(b), y = Math.cos(a) * Math.sin(b), z = Math.sin(a); return { x: v.e[0] + v.r * (x * R[0] + y * R[1] + z * R[2]), y: v.e[1] + v.r * (x * D[0] + y * D[1] + z * D[2]), z: x * T[0] + y * T[1] + z * T[2] }; };
      st.seen = []; st.marks = [];
      if (st.on) {
        const out = [];
        for (const s of spread(running(v.ms), v.zoom * Math.min(1, v.r / v.zoom / 250))) {   // (a small globe, as on a phone: fewer)
          const p = v.at(s.lat, s.lon);
          if (p.z < 0.12 || p.x < -60 || p.y < -60 || p.x > v.W + 60 || p.y > v.H + 60) continue;
          out.push({ s, x: p.x, y: p.y, off: Math.hypot(p.x - v.e[0], p.y - v.e[1]) });
        }
        out.sort((a, b) => a.off - b.off);
        out.splice(60);
        st.seen = [...out.filter(m => !m.s.cda), ...out.filter(m => m.s.cda)].map(m => m.s);   // (CDAWeb takes 2 to 4 s to make a day's means: they come after the rest)
        // The scale: one for the hours of the time bar, held while it plays. It is set again when the bar has moved to other hours, and while their
        // data come in: with the first values, each time twice as many stations have them, and once more when all are here.
        for (const m of out) { m.c = changeAt(m.s, v.ms); st.marks.push(m); }
        const now = ordinary(), key = span().join("|"), was = st.scaled, all = !st.marks.some(m => m.c.busy);
        if (!playing() || !was || (now.n && (was.key !== key || now.n >= 2 * was.n || (all && now.n > was.n)))) { st.full = fullScale(now.nT); st.scaled = { key, n: now.n }; }
      }
      if (st.on && !st.paused && !st.timer) st.timer = setTimeout(pump, 30);
      tell();
    }

    /** The way an arrow points: the change itself, or turned to the current's direction. */
    const way = (c) => (st.arrows === "current" ? turned(c.n, c.e) : [c.n, c.e]);
    function line(ctx, pts, width, color) { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash([]); ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke(); ctx.lineCap = "butt"; ctx.lineJoin = "miter"; }
    /** A cased arrow through screen points, the last its tip. `whole` false: it goes on behind the limb, so it has no head. */
    function arrow(ctx, pts, whole, strong) {
      let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (len < 2.5) return len;
      const tip = pts[pts.length - 1], w = strong ? 2.4 : 1.7, hd = whole ? clamp(len * 0.42, 3.2, strong ? 9 : 7.5) : 0;
      // the shaft ends inside the head
      let cut = pts.slice(), left = hd * 0.75;
      while (left > 0 && cut.length > 1) { const a = cut[cut.length - 2], b = cut[cut.length - 1], q = Math.hypot(b.x - a.x, b.y - a.y); if (q > left) { cut[cut.length - 1] = { x: b.x + (a.x - b.x) * left / q, y: b.y + (a.y - b.y) * left / q }; left = 0; } else { cut.pop(); left -= q; } }
      const from = cut.length > 1 ? cut[cut.length - 1] : pts[0], q = Math.hypot(tip.x - from.x, tip.y - from.y) || 1, ux = (tip.x - from.x) / q, uy = (tip.y - from.y) / q, half = hd * 0.46;
      const head = () => { ctx.beginPath(); ctx.moveTo(tip.x, tip.y); ctx.lineTo(tip.x - ux * hd - uy * half, tip.y - uy * hd + ux * half); ctx.lineTo(tip.x - ux * hd + uy * half, tip.y - uy * hd - ux * half); ctx.closePath(); };
      line(ctx, cut, w + 2.4, "rgba(0,0,0,0.6)");
      if (hd) { head(); ctx.strokeStyle = "rgba(0,0,0,0.6)"; ctx.lineWidth = 2.4; ctx.lineJoin = "round"; ctx.stroke(); }
      line(ctx, cut, w, `rgba(${INK},${strong ? 1 : 0.95})`);
      if (hd) { head(); ctx.fillStyle = `rgba(${INK},${strong ? 1 : 0.95})`; ctx.fill(); }
      return len;
    }
    /** The arrows: under the camera marks, the longest first. */
    function drawArrows() {
      if (!st.on || !V) return;
      const rows = st.marks.filter(m => m.c.n != null).map(m => { const [n, e] = way(m.c), h = Math.hypot(n, e); return { m, h, az: azimuth(n, e), arc: V.arc * Math.min(LONGEST, h / st.full) }; }).sort((a, b) => b.h - a.h);
      for (const { m, h, az, arc } of rows) {
        const steps = Math.max(2, Math.ceil(arc / 1.5)), pts = [{ x: m.x, y: m.y }];
        let whole = h <= LONGEST * st.full;
        for (let k = 1; k <= steps; k++) { const [la, lo] = along(m.s.lat, m.s.lon, az, arc * k / steps), p = V.at(la, lo); if (p.z < 0) { whole = false; break; } pts.push(p); }
        m.h = h; m.az = az; m.pts = pts; m.len = arrow(V.ctx, pts, whole, m.s.code === V.hovered); m.tip = pts[pts.length - 1];
      }
    }
    /** Puts the boxes of the marks in `taken`, before the cameras' codes are placed: so a code takes the side where no magnetometer is. */
    function hold(taken) {
      if (!st.on || !V) return;
      for (const m of st.marks) {
        taken.push([m.x - 3.6, m.y - 3.6, 7.2, 7.2]);
        // and the first 24 px of its arrow
        if (m.pts) for (let k = 1, d = 0; k < m.pts.length && d < 24; k++) { const a = m.pts[k - 1], b = m.pts[k], q = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(q / 3)); for (let j = 1; j <= n && d + q * j / n <= 24; j++) taken.push([a.x + (b.x - a.x) * j / n - 1.5, a.y + (b.y - a.y) * j / n - 1.5, 3, 3]); d += q; }
      }
    }
    /** The marks, over the camera marks: a small square, filled with a value at the minute; without one smaller, open and faint. At a place with a camera it lies
     *  inside that camera's circle. `taken`: the boxes the view's own labels have; `size`: a camera mark's radius now; `named`: whether the
     *  cameras' codes are drawn; `cameras`: where their marks are, [x, y]. */
    function drawMarks(taken, size = 4.2, named = true, cameras = []) {
      if (!st.on || !V) return;
      const { ctx } = V, a = clamp(size * 0.6, 1.8, 2.6);
      for (const m of st.marks) {
        // at a camera (its circle holds the mark): smaller and without most of the dark edge, so that the circle's color shows around it
        const both = cameras.some(q => Math.hypot(q[0] - m.x, q[1] - m.y) < size), hov = m.s.code === V.hovered, has = m.c.n != null;
        if (both && !has && !hov) continue;                 // (without a value it would only hide the camera's mark: that camera's card says it)
        const k = hov ? 3.6 : both ? Math.max(1.3, size * 0.36) : has ? a : a * 0.8, c = both && !hov ? 0.6 : 1;
        ctx.fillStyle = `rgba(0,0,0,${has || hov ? 0.75 : 0.5})`; ctx.fillRect(m.x - k - c, m.y - k - c, 2 * (k + c), 2 * (k + c));
        if (has) { ctx.fillStyle = `rgb(${INK})`; ctx.fillRect(m.x - k, m.y - k, 2 * k, 2 * k); }
        else { ctx.strokeStyle = `rgba(${INK},${hov ? 0.9 : m.c.busy ? 0.35 : 0.5})`; ctx.lineWidth = 0.9; ctx.setLineDash([]); ctx.strokeRect(m.x - k + 0.45, m.y - k + 0.45, 2 * k - 0.9, 2 * k - 0.9); }
        if (taken) taken.push([m.x - a - 1, m.y - a - 1, 2 * a + 2, 2 * a + 2]);
      }
      // codes, once the globe is close enough for them, or for the one pointed at; a code that would cover something is left out
      ctx.font = `500 8.5px ${MONO}`;
      for (const m of st.marks.slice().sort((p, q) => (q.s.code === V.hovered) - (p.s.code === V.hovered))) {
        const hov = m.s.code === V.hovered;
        if (!hov && !(named && V.zoom >= 1.7)) continue;
        if (!hov && m.s.cda && cameras.some(q => Math.hypot(q[0] - m.x, q[1] - m.y) < 16)) continue;   // (it has its camera's name)
        const w = ctx.measureText(m.s.code).width, h = 9;
        for (const b of [[m.x + 6, m.y - h / 2], [m.x - 6 - w, m.y - h / 2], [m.x - w / 2, m.y + 6], [m.x - w / 2, m.y - 6 - h]]) {
          if (b[0] < 4 || b[1] < 4 || b[0] + w > V.W - 4 || b[1] + h > V.H - 4) continue;
          if (!hov && taken && taken.some(t => b[0] < t[0] + t[2] && b[0] + w > t[0] && b[1] < t[1] + t[3] && b[1] + h > t[1])) continue;
          if (!hov && st.marks.some(o2 => o2.tip && crosses(b, w, h, o2.pts))) continue;
          ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.95)"; ctx.shadowBlur = 3; ctx.fillStyle = `rgba(${INK},${hov ? 1 : 0.8})`; ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillText(m.s.code, b[0], b[1] + h / 2); ctx.restore();
          if (taken) taken.push([b[0] - 1.5, b[1] - 1, w + 3, h + 2]);
          break;
        }
      }
    }
    const crosses = (b, w, h, pts) => { for (let i = 1; i < pts.length; i++) for (let k = 0; k <= 4; k++) { const x = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k / 4, y = pts[i - 1].y + (pts[i].y - pts[i - 1].y) * k / 4; if (x > b[0] - 1 && x < b[0] + w + 1 && y > b[1] - 1 && y < b[1] + h + 1) return true; } return false; };
    const ARROW_SAYS = { field: "Change in the horizontal field", current: "Equivalent current direction" };
    /** What a key of the arrows holds: { nT: the change of an arrow `len` px long at the middle of the globe, says: what the arrows are, from: what the change is
     *  measured from, or what is missing; any: a value is on the globe }, or null while none is drawn. */
    function keyWords() {
      if (!st.on || !V || !st.marks.length) return null;
      const nT = keyChange(st.full, V.r, V.arc), len = V.r * Math.sin(V.arc * nT / st.full * DEG), q = quietNow(), any = st.marks.some(m => m.c.n != null);
      const from = !any ? (noQuiet() ? "The list of quiet days did not arrive." : st.marks.some(m => m.c.busy) ? "Loading…" : "No value at this minute") : `from the ${st.arrows === "current" ? "change since" : "quiet day"} ${q ? dayText(q[0].day) : ""}`.trim();
      return { nT, len, says: ARROW_SAYS[st.arrows], from, any, none: st.marks.some(m => m.c.n == null) };
    }
    /** Where the key on the figure stands, { x, y: its lower left, w, top }, or null while there is none. (x, y): its place; it stands higher where the
     *  Sun's mark, from sun[0] to its name at sun[1], would lie on it. */
    function keyPlace(x, y, sun) {
      const k = keyWords(); if (!k) return null;
      const { ctx } = V;
      ctx.font = `600 10px ${UI}`; const w1 = ctx.measureText(k.says).width; ctx.font = `10px ${UI}`; const w2 = ctx.measureText(k.from).width, w = Math.max(k.len + 58, w1, w2) + 20;
      if (sun) { const [a, b] = [0, 1].map(k => [Math.min(sun[0][k], sun[1][k]) - (k ? 6 : 11), Math.max(sun[0][k], sun[1][k]) + (k ? 6 : 11)]); if (a[0] < x + w && a[1] > x && b[0] < y && b[1] > y - 58) y = Math.round(b[0]) - 2; }
      return { x, y, w, top: y - 58 };
    }
    /** The key: an arrow of a stated length, what the arrows are, and what the change is measured from. */
    function drawKey(x0, y0, sun) {
      const k = keyWords(), at = k && keyPlace(x0, y0, sun); if (!at) return;
      const { ctx } = V, { nT, len, says, from } = k, { x, y, w } = at;
      ctx.fillStyle = "rgba(11,11,14,0.78)"; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y - 58, w, 58, 7); else ctx.rect(x, y - 58, w, 58); ctx.fill();
      ctx.strokeStyle = "rgba(240,240,250,0.12)"; ctx.lineWidth = 1; ctx.setLineDash([]); ctx.stroke();
      arrow(ctx, [{ x: x + 11, y: y - 44 }, { x: x + 11 + len, y: y - 44 }], true, false);
      const put = (s, px, py, font, color) => { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillText(s, px, py); };
      put(`${nT.toLocaleString("en-US")} nT`, x + 19 + len, y - 44, `600 10px ${MONO}`, C.ink); put(says, x + 10, y - 27, `600 10px ${UI}`, C.ink); put(from, x + 10, y - 12, `10px ${UI}`, C.sec);
    }

    /** The mark, or the arrow, under a point: { code, d: px from the mark, shaft: it is the arrow }. */
    function hit(x, y) {
      let best = null;
      for (const m of st.marks) { const d = Math.hypot(m.x - x, m.y - y); if (d < 7.5 && (!best || d < best.d)) best = { code: m.s.code, d, shaft: false }; }
      if (best) return best;
      for (const m of st.marks) if (m.pts && m.len > 10) for (let i = 1; i < m.pts.length; i++) {
        const a = m.pts[i - 1], b = m.pts[i], L = Math.hypot(b.x - a.x, b.y - a.y) || 1, u = clamp(((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / (L * L), 0, 1), d = Math.hypot(a.x + (b.x - a.x) * u - x, a.y + (b.y - a.y) * u - y);
        if (d < 4 && (!best || d < best.d)) best = { code: m.s.code, d, shaft: true };
      }
      return best;
    }
    const partsLine = (c) => `north ${signed(c.n)}, east ${signed(c.e)}, down ${Number.isFinite(c.d) ? signed(c.d) : "—"} nT`;
    const coords = (s) => `${Math.abs(s.lat).toFixed(2)}° ${s.lat >= 0 ? "N" : "S"} ${Math.abs(s.lon).toFixed(2)}° ${s.lon >= 0 ? "E" : "W"}`;
    const magLat = (s, ms) => { const m = magnetic(s.lat, s.lon, dipole(ms)); return Number.isFinite(m.lat) ? `${Math.abs(m.lat).toFixed(1)}° ${m.lat >= 0 ? "N" : "S"} magnetic (dipole)` : ""; };
    /** What the hover card of a station says: its lines, plain text. */
    function cardLines(code) {
      const s = BY_CODE.get(code), c = changeAt(s, st.ms), q = quietOf(s), h = c.n != null ? Math.hypot(c.n, c.e) : 0, out = [{ k: "coords", text: `${coords(s)} · ${magLat(s, st.ms)}` }];
      if (c.n != null) {
        out.push({ k: "overlay", text: `${hhmm(c.at)} UT${c.late ? ", the newest value" : ""}: ${partsLine(c)}` });
        if (h >= 1) out.push({ k: "data", text: `The horizontal field changed by ${Math.round(h)} nT toward the ${pointName(azimuth(c.n, c.e))} (${Math.round(azimuth(c.n, c.e))}°).` });
        if (st.arrows === "current" && h >= 1) out.push({ k: "data", text: `The arrow is turned 90° clockwise from that: ${Math.round(azimuth(...turned(c.n, c.e)))}°.` });
        if (h > LONGEST * st.full) out.push({ k: "data", text: `The arrow ends at ${(LONGEST * st.full).toLocaleString("en-US")} nT.` });
        out.push({ k: "note", text: `Change from ${dayText(q.day)}, ${q.says}.${s.cda ? " The zero can be off by some tens of nT." : ""}` });
      } else out.push({ k: "overlay", text: c.why });
      if (o.canOpen !== false) out.push({ k: "click", text: "Click for its record." });
      return out;
    }
    /** What a camera's card says of the magnetometer within 100 km: [line], or []. */
    function cameraNotes(lat, lon, ms) {
      const near = st.on ? nearestStation(lat, lon, ms) : null, c = near && changeAt(near.s, ms), q = near && quietOf(near.s);
      if (!near || (c.busy && !st.seen.includes(near.s))) return [];
      return [`Magnetometer ${near.s.code}, ${near.km < 1 ? "beside the camera" : `${Math.round(near.km)} km away`}, ${hhmm(c.n != null ? c.at : ms)} UT: ${c.n != null ? `${partsLine(c)}, changed since the quiet day ${dayText(q.day)}.` : c.why.replace(/^[A-Z](?=[a-z ])/, (x) => x.toLowerCase())}`];
    }
    function nearestStation(lat, lon, ms, most = 100) {
      let best = null;
      for (const s of running(ms)) { const km = distanceKm(lat, lon, s.lat, s.lon); if (km <= most && (!best || km < best.km)) best = { s, km }; }
      return best;
    }

    /** For the strip under a camera's keogram: the magnetometer within 100 km of `site`, { s, km }, asked for even when it has no mark at this zoom. Null
     *  while the magnetometers are off or none is near. */
    function beside(site, ms) {
      const near = st.on && site ? nearestStation(site.lat, site.lon, ms) : null;
      if (st.also !== (near && near.s)) { st.also = near && near.s; if (near && !st.timer && !st.paused) st.timer = setTimeout(pump, 30); }
      return near;
    }

    // ── what the side card says ──
    /** The largest horizontal change among the stations in view at the whole minute: { h: nT, code }, or null. */
    let top = { key: "", v: null };
    function largest() {
      const at = Math.floor(st.ms / MIN) * MIN, key = `${at}|${st.version}|${st.marks.map(m => m.s.code).join()}`;
      if (top.key !== key) { let v = null; for (const m of st.marks) { const c = changeAt(m.s, at), h = c.n != null ? Math.hypot(c.n, c.e) : -1; if (h >= 0 && (!v || h > v.h)) v = { h, code: m.s.code }; } top = { key, v }; }
      return top.v;
    }
    function info() {
      const q = quietNow(), have = st.marks.filter(m => m.c.n != null).length, busy = st.marks.filter(m => m.c.busy).length, held = st.marks.filter(m => m.c.n == null && /^Published/.test(m.c.why || "")).length, left = st.marks.filter(m => m.c.left && !m.c.axes).map(m => m.s.code), odd = st.marks.filter(m => m.c.axes).map(m => m.s.code), n = st.marks.length;
      const other = st.marks.filter(m => m.c.n != null && q && quietOf(m.s).day !== q[0].day).length, most = st.on && V ? largest() : null, cut = st.marks.filter(m => m.c.cut).map(m => m.s.code), mute = new Map();
      for (const m of st.marks) if (m.c.down) { const k = m.c.of || sourceOf(m.s); mute.set(k, (mute.get(k) || 0) + 1); }
      const few = (a) => (a.length > 3 ? a.length : listed(a)), have1 = (a) => (a.length === 1 ? "has" : "have");
      return {
        on: st.on, arrows: st.arrows,
        // what zero is, and where another day had to do
        base: !st.on ? "" : q ? `Zero is the station's median on ${dayText(q[0].day)}, ${q[0].says}.${farZero(q[0].day)}${other ? ` ${other} station${other === 1 ? " has" : "s have"} too little data then and use${other === 1 ? "s" : ""} another quiet day.` : ""}` : noQuiet() ? "The list of quiet days did not arrive. No change can be drawn." : "Finding a quiet day…",
        have: st.on ? have : 0, none: st.on ? n - have : 0,
        count: !st.on || !V ? "" : !n ? (st.ms < Date.UTC(1991, 0, 1) ? "INTERMAGNET's one-minute data begin in 1991." : "No station in view.")
          : [most ? `The largest change is ${Math.round(most.h).toLocaleString("en-US")} nT, at ${most.code}.` : "", busy ? `${busy} still loading.` : "", held ? `${held} publish${held === 1 ? "es" : ""} a day or more later.` : "",
             // (a server that is silent, or one that has answered for other stations in view)
             ...[...mute].map(([k, m]) => (!st.marks.some(x => x.c.n != null && sourceOf(x.s) === k) ? `${SERVERS[k][1]} does not answer: ${m} station${m === 1 ? "" : "s"} without a value.` : `${SERVERS[k][1]} did not answer for ${m} station${m === 1 ? "" : "s"}.`)),
             cut.length ? `At ${few(cut)}${cut.length > 3 ? " stations" : ""} this minute is left out: the samples jump.` : "",
             left.length ? `${few(left)} ${have1(left)} only preliminary data, not drawn.` : "",
             odd.length ? `${few(odd)} ${have1(odd)} data that do not fit the Earth's field there, not drawn.` : ""].filter(Boolean).join(" "),
        recent: st.on && Date.now() - st.ms < 75 * DAY,     // (NOAA's table of the last 30 days was read for the quiet day too)
        stations: !st.on ? [] : st.marks.map(m => ({ code: m.s.code, name: m.s.name, on: m.c.n != null })).sort((a, b) => (a.code < b.code ? -1 : 1)),
        usgs: st.on && st.marks.some(m => sourceOf(m.s) === "usgs"), cda: st.on && st.marks.some(m => m.s.cda && m.c.n != null),
      };
    }
    function tell() {
      const key = JSON.stringify(info());
      if (key === st.told) return;
      st.told = key;
      if (root.dispatchEvent && root.CustomEvent) root.dispatchEvent(new root.CustomEvent("hso-ground"));
    }

    return api.last = {
      set(on, arrows) { st.on = !!on; if (["field", "current"].includes(arrows)) st.arrows = arrows; st.told = ""; if (!st.on) { clearTimeout(st.timer); st.timer = 0; } o.request(); },
      get on() { return st.on; },
      /** Another view is on screen: nothing more is asked for until the LEO view is back. */
      pause(on) { st.paused = !!on; clearTimeout(st.timer); st.timer = 0; },
      begin, drawArrows, hold, drawMarks, drawKey, keyPlace, keyWords, hit, cardLines, cameraNotes, beside, info, nearestStation,
      // for the window: the record of a station, whether or not its mark is in view
      changeAt, quietOf, coords, magLat, farZero, stationOf: (code) => BY_CODE.get(code), running: () => running(st.ms), get version() { return `${st.version}|${st.on ? 1 : 0}`; },
      record, sourceOf, span, dayURL: (s, ms) => { const d = dayStart(ms); return s.cda ? `https://cdaweb.gsfc.nasa.gov/misc/NotesT.html#${s.cda}` : dayURL(sourceOf(s), s, d, d, "iaga2002"); },   // (the text form magnetometer data are exchanged in)
      /** The stations of an open window: they are asked for before the ones in view, wherever they are. */
      follow(list) { st.first = list || []; if (st.on && !st.paused) { clearTimeout(st.timer); st.timer = setTimeout(pump, 30); } },
      /** Checks: where a place is drawn: x, y (px) and how far toward the viewer (1 at the middle, 0 on the limb). */
      place: (lat, lon) => V && V.at(lat, lon),
      /** Checks: requests and bytes so far, the scale, the marks as last drawn. */
      get stats() { return Object.assign({}, gate.stats, { full: st.full, arc: V ? V.arc : ARC_MAX }); },
      get drawn() { return st.marks.map(m => ({ code: m.s.code, x: m.x, y: m.y, n: m.c.n, e: m.c.e, d: m.c.d, at: m.c.at, why: m.c.why, az: m.az, len: m.len, tip: m.tip && [m.tip.x, m.tip.y] })); },
    };
  }

  const api = {
    layer,
    /** Checks: the layer made last (a page has one). */
    last: null,
  };
  root.Ground = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

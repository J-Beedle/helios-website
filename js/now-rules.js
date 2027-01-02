/* The rules that turn the present's numbers into words and lines (app.html?t=now), without the page: no drawing, no
 * request, no clock of their own. tools/now_rules_check.js tests them in node.
 *
 * The words and the rules are those of the app's Home (HomeFacts, HomeHappenings, WindArrival there),
 * so that app and web say the same thing for the same values. Where the aurora is and from where it can be seen is
 * js/aurora-now.js's; which CMEs come to Earth, and when, is js/cme.js's (toEarth).
 */
(function (root) {
  "use strict";
  const RE_KM = 6371.2, MIN = 60e3, H = 3600e3, DAY = 864e5;
  const NOSE_RE = 14;                                       // where the wind is said to arrive: the nose of the bow shock, as the app takes it
  const GEO_RE = 6.6;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const pad = (n) => String(n).padStart(2, "0");
  const hm = (ms) => { const d = new Date(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const day = (ms) => { const d = new Date(ms); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
  /** The clock time, with the day in front of it where it is not today's: "05:38", "Dec 21 16:24". */
  const when = (ms, now) => (Math.floor(ms / DAY) === Math.floor(now / DAY) ? hm(ms) : `${day(ms)} ${hm(ms)}`);
  const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const thousands = (v) => Math.round(v).toLocaleString("en-US");
  /** "32 min", "1 h 05 min". */
  const span = (ms) => { const m = Math.max(0, Math.round(ms / MIN)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${pad(m % 60)} min` : ""}`; };
  const signed = (v, d = 0) => { const s = Math.abs(v).toFixed(d); return +s === 0 ? s : `${v < 0 ? "−" : "+"}${s}`; };
  const minus = (v, d = 0) => { const s = Math.abs(v).toFixed(d); return v < 0 && +s !== 0 ? `−${s}` : s; };
  const median = (a) => { const b = a.filter(isFinite).sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[n >> 1] : (b[n / 2 - 1] + b[n / 2]) / 2) : NaN; };
  const mean = (a) => { const b = a.filter(isFinite); return b.length ? b.reduce((s, v) => s + v, 0) / b.length : NaN; };

  // ── levels ──
  const WORD = ["", "minor", "moderate", "strong", "severe", "extreme"];
  /** Kp in thirds as the app writes it: 1, 5−, 6+. */
  const kpLabel = (k) => { if (!isFinite(k)) return "—"; const r = Math.round(k * 3) / 3, n = Math.round(r), d = Math.round((r - n) * 3); return `${n}${d > 0 ? "+" : d < 0 ? "−" : ""}`; };
  /** NOAA's G level for a Kp in thirds: 5− (4.67) is G1, 9− still G4. */
  const kpG = (k) => (k >= 8.99 ? 5 : k >= 7.66 ? 4 : k >= 6.66 ? 3 : k >= 5.66 ? 2 : k >= 4.66 ? 1 : 0);
  const kpWord = (k) => (!isFinite(k) ? "" : kpG(k) ? `${WORD[kpG(k)]} storm (G${kpG(k)})` : k >= 3.66 ? "active" : k >= 2.66 ? "unsettled" : "quiet");
  /** NOAA's R level of an X-ray flux [W/m²], 0.1–0.8 nm. */
  const xrayR = (f) => (f >= 2e-3 ? 5 : f >= 1e-3 ? 4 : f >= 1e-4 ? 3 : f >= 5e-5 ? 2 : f >= 1e-5 ? 1 : 0);
  /** A flux as a flare class, cut and not rounded, as NOAA writes it. */
  const flareClass = (f) => { if (!(f > 0)) return "—"; const [c, b] = f >= 1e-4 ? ["X", 1e-4] : f >= 1e-5 ? ["M", 1e-5] : f >= 1e-6 ? ["C", 1e-6] : f >= 1e-7 ? ["B", 1e-7] : ["A", 1e-8]; return `${c}${(Math.floor(f / b * 10 + 1e-9) / 10).toFixed(1)}`; };
  const classFlux = (s) => { const m = /^([ABCMX])(\d+(?:\.\d+)?)$/.exec(s || ""); return m ? { A: 1e-8, B: 1e-7, C: 1e-6, M: 1e-5, X: 1e-4 }[m[1]] * +m[2] : NaN; };
  /** NOAA's S level of the ≥10 MeV protons [pfu]. */
  const protonS = (v) => (v >= 1e5 ? 5 : v >= 1e4 ? 4 : v >= 1e3 ? 3 : v >= 100 ? 2 : v >= 10 ? 1 : 0);

  // ── NOAA's Kp at the present ──
  /** NOAA's Kp by its three-hour blocks, the newest last: its own list, and from its 1-minute estimate the block that has just
   *  ended (NOAA lists it some ten minutes later) and the one that runs. K is the range of the field within its three hours, so
   *  the estimate starts again from 0 with every block and mostly grows within it (NOAA also corrects it downward: 5.67 at 18:59,
   *  5.0 at 19:01 on 2026-12-24). A block's estimate is its newest minute, what NOAA says of it last.
   *  blocks: NOAA's list [{ t (its start), k }], those that have begun; minutes: the estimate [{ t, k }], up to KP_AHEAD ahead of the clock. The minute that
   *  is taken says how old it is, not the file's newest: of the block that runs one older than KP_OLD says nothing, nor of the ended one a minute more than
   *  ten before its end. A block NOAA lists before it has ended counts as the running one where there is no estimate of it.
   *  → [{ t, k, by: "list" | "estimate", running, at: the time of its value }] */
  const KP_OLD = 15 * MIN, KP_AHEAD = 5 * MIN;
  function kpBlocks({ blocks = [], minutes = [], now }) {
    const B = 3 * H, run = Math.floor(now / B) * B, out = blocks.filter(b => b.t <= run).map(b => ({ t: b.t, k: b.k, by: "list", running: b.t === run, at: Math.min(b.t + B, now) }));
    const known = minutes.filter(q => q.t <= now + KP_AHEAD);
    const lastOf = (a) => known.reduce((m, q) => (q.t >= a && q.t < a + B && !(m && q.t < m.t) ? q : m), null), put = (t, running, q) => { if (q) out.push({ t, k: q.k, by: "estimate", running, at: q.t }); };
    const e = lastOf(run - B), q = lastOf(run);
    if (e && e.t >= run - 10 * MIN && !out.some(b => b.t === run - B)) put(run - B, false, e);
    if (q && now - q.t <= KP_OLD) { if (out.some(b => b.running)) out.splice(out.findIndex(b => b.running), 1); put(run, true, q); }
    return out.sort((a, b) => a.t - b.t);
  }
  /** The Kp the page goes by at the present: that of the last full three hours, as in the app's Home, or that of the running
   *  three hours while it is as high. The new block alone would call every storm over at 00, 03, 06 … UTC (seen on 2026-12-24).
   *  → { kp, from, to (the hours it stands for), so: whether those still run, by: "list", or "estimate" for hours that have ended
   *  and that NOAA has not listed yet, at: the time of the value }, or null where the last value ended more than four hours ago. */
  function kpNow(q) {
    const list = kpBlocks(q), last = list[list.length - 1], run = last && last.running ? last : null, full = list.filter(b => !b.running && b.t + 3 * H >= q.now - 4 * H).pop();
    if (run && !(full && full.k > run.k)) return { kp: run.k, from: run.t, to: q.now, so: true, by: run.by, at: run.at };
    return full ? { kp: full.k, from: full.t, to: full.t + 3 * H, so: false, by: full.by, at: full.at } : null;
  }
  /** The newest Kp of NOAA's there is, however old: { k, t, to } for three hours of its list, { k, t } for a minute of its estimate that is newer; null without either. */
  function kpLast({ blocks = [], minutes = [], now }) {
    const newest = (a, b) => (!a || b.t > a.t ? b : a), b = blocks.filter(q => q.t <= now).reduce(newest, null), m = minutes.filter(q => q.t <= now + KP_AHEAD).reduce(newest, null);
    return b && !(m && m.t >= b.t + 3 * H) ? { k: b.k, t: b.t, to: b.t + 3 * H } : m ? { k: m.k, t: m.t } : null;
  }
  /** What is said where nothing of NOAA's counts for the present: from when its newest Kp is ("" where it has given none). last: kpLast's. */
  const kpOld = (last, now) => (!last ? "" : `NOAA's newest Kp is from ${day(last.t) === day(now) ? "" : `${day(last.t)}, `}${last.to ? hours(last.t) : `${hm(last.t)}\u00a0UTC`}.`);
  /** Whose a Kp is, and for when: "NOAA's Kp for 15:00–18:00 UTC", "NOAA's estimated Kp since 18:00 UTC", "NOAA's forecast for 21:00–00:00 UTC". k: kpNow's, or of
   *  another time { from, to, so, by: "list", "estimate" or "forecast" }. */
  const kpWhose = (k) => (k.by === "forecast" ? `NOAA's forecast for ${hm(k.from)}–${hm(k.to)} UTC` : `NOAA's ${k.by === "estimate" ? "estimated " : ""}Kp ${k.so ? `since ${hm(k.from)}` : `for ${hm(k.from)}–${hm(k.to)}`} UTC`);

  // ── the wind at Earth ──
  /** From when on a minute of the wind counts at Earth: its own arrival at the nose, or the half minute before it, for a minute's middle is 30 s after its start. */
  const HERE = 30e3;
  /** What a minute of the wind lacks to make its pressure of: "speed", "density", "speed and density", or "". */
  const noPressure = (w) => [!(w.v > 0) && "speed", !(w.n > 0) && "density"].filter(Boolean).join(" and ");
  const lacking = (why, of) => ({ line: `${why}: the boundaries are drawn for ${of}.`, why: `${why}.`, of });
  /** What the present's boundaries are drawn for where something of the wind is missing: { line: why, and what is assumed; why: the first of the two alone; of: what is assumed }, null where nothing is.
   *  w: { v, n, bz, bt }, NaN for what is missing, {} where no minute has arrived. Then, next: when the first of those still on their way arrives [ms]; untimed: why
   *  the measured ones have no time at Earth, "speed" (they have none), "asked" or "none" (the L1 monitor's position is still to come, or not to be had);
   *  asked: the wind itself is still asked for; time(ms): how the first arrival is written, its day's name first where it has one. */
  function assumed(w, { next = NaN, untimed = null, asked = false, time = (ms) => `${hm(ms)}\u00a0UTC` } = {}) {
    const bz = !isFinite(w.bz), bt = !isFinite(w.bt), no = noPressure(w);
    if (!no) {
      const of = [bz && "Bz 0", bt && "5 nT"].filter(Boolean).join(" and ");
      return of ? lacking(`${bz && bt ? "Bz and the field strength are" : bz ? "Bz is" : "The field strength is"} missing`, of) : null;
    }
    const of = `2 nPa${bz ? " and Bz 0" : ""}`;
    if (isFinite(w.v) || isFinite(w.n) || !bz) {             // a minute is there, and the pressure cannot be made of it
      const all = [...no.split(" and "), ...(bz ? ["Bz"] : [])], end = all.pop();
      return lacking(`The solar wind's ${all.length ? `${all.join(", ")} and ${end} are` : `${end} is`} missing`, of);
    }
    const why = isFinite(next) ? `The first wind measured reaches Earth ${time(next).replace(/^(?=\d)/, "at ")}.` : untimed === "speed" ? "The solar wind's speed is missing. Without it the wind cannot be timed to Earth."
      : untimed ? `NOAA's position of the L1 monitor ${untimed === "asked" ? "has not come yet" : "is missing"}. Without it the wind cannot be timed to Earth.`
      : asked ? "NOAA's solar wind has not come yet." : "";
    return why ? { line: `${why} The boundaries are drawn for ${of}.`, why, of } : { line: `No solar wind at Earth for this minute. The boundaries are drawn for an assumed ${of}.`, why: "No solar wind at Earth for this minute.", of };
  }
  /** The highest Kp of the last 24 hours as far as they are known without a gap back from now: { k, t, whole: all 24 hours are known, from,
   *  to: the hours that are }, or null. NOAA's list can be missing while its estimate, six hours of it, answers: "at most" is then
   *  said of those hours alone. blocks: kpBlocks'. (In the first minutes of a new block there is no estimate of it yet.) */
  function kpHighest(blocks, now) {
    const B = 3 * H, have = new Set(blocks.map(b => b.t)), run = Math.floor(now / B) * B, runs = have.has(run);
    if (!runs && !have.has(run - B)) return null;
    let from = runs ? run : run - B;
    while (from > now - DAY && have.has(from - B)) from -= B;
    const top = blocks.filter(b => b.t >= from && b.t + B > now - DAY).reduce((m, b) => (!m || b.k > m.k ? b : m), null);
    return { k: top.k, t: top.t, whole: from <= now - DAY && (runs || now - run < 15 * MIN), from, to: runs ? now : run };
  }
  /** "15 to 18 UTC": the hours of a three-hour block. */
  const hours = (t) => `${pad(new Date(t).getUTCHours())} to ${pad(new Date(t + 3 * H).getUTCHours())}\u00a0UTC`;
  /** NOAA's three levels now: G from that Kp, or NOAA's own scale where it is higher; R from the X-rays, S from the protons. */
  const levels = ({ kp, scaleG, xray, protons }) => ({ G: Math.max(isFinite(kp) ? kpG(kp) : 0, scaleG || 0), R: xrayR(xray), S: protonS(protons) });

  // ── the wind on its way ──
  /** The speed each L1 minute travels at (the app's WindArrival): the median of the five minutes around it, toward Earth
   *  where V_x is known; a minute without one takes the nearest within 30 minutes. → Float64Array, km/s, NaN where unknown.
   *  rows: sorted by t, { t [ms], v, vx [km/s], src: the monitor that measured them, where it is known }.
   *  The median is of one monitor's minutes, never of two: where NOAA changes from one to the other, each keeps its own speed (until 2026-12-30 the minutes beside
   *  a change had one that neither had measured, #33). of: whose speed is wanted for each row, by default that of its own src; a field can be another monitor's.
   *  Where that one measured none in the five minutes, the speed nearest in time is taken, whoever's it is, its own of two as near. by: an array that is told whose. */
  function speeds(rows, of = null, by = null) {
    const n = rows.length, u = rows.map(r => (isFinite(r.vx) && r.vx < -50 ? -r.vx : r.v)), whose = rows.map(r => r.src ?? null), out = new Float64Array(n).fill(NaN);
    const all = [...new Set(whose.filter((_, i) => isFinite(u[i])))], each = all.map(s => speedsOf(rows, all.length > 1 ? u.map((v, i) => (whose[i] === s ? v : NaN)) : u));
    for (let i = 0; i < n; i++) {
      const own = all.indexOf(of ? of[i] ?? null : whose[i]);
      let k = own;
      for (let j = 0; j < all.length; j++) if (k < 0 || each[j].off[i] < each[k].off[i]) k = j;
      if (k < 0 || !(each[k].off[i] <= 30 * MIN)) continue;
      out[i] = each[k].out[i]; if (by) by[i] = all[k];
    }
    return out;
  }
  /** The same of one monitor. u: its speeds, NaN in the minutes that are not its own. → { out: km/s, off: how far away in time the minute is whose median it is [ms] } */
  function speedsOf(rows, u) {
    const n = rows.length, med = new Float64Array(n).fill(NaN), out = new Float64Array(n).fill(NaN), off = new Float64Array(n).fill(Infinity);
    for (let i = 0; i < n; i++) {
      const w = [];
      for (let k = i; k >= 0 && rows[i].t - rows[k].t <= 2 * MIN; k--) w.push(u[k]);
      for (let k = i + 1; k < n && rows[k].t - rows[i].t <= 2 * MIN; k++) w.push(u[k]);
      med[i] = median(w);
    }
    const before = new Int32Array(n).fill(-1), after = new Int32Array(n).fill(-1);
    for (let i = 0, a = -1; i < n; i++) { if (med[i] > 50) a = i; before[i] = a; }
    for (let i = n - 1, b = -1; i >= 0; i--) { if (med[i] > 50) b = i; after[i] = b; }
    for (let i = 0; i < n; i++) {
      const p = before[i], q = after[i], dp = p >= 0 ? rows[i].t - rows[p].t : Infinity, dq = q >= 0 ? rows[q].t - rows[i].t : Infinity;
      if (Math.min(dp, dq) <= 30 * MIN) { out[i] = med[dp <= dq ? p : q]; off[i] = Math.min(dp, dq); }
    }
    return { out, off };
  }
  /** Faster wind catches the slower wind in front of it: a minute caught before it arrives never arrives as it was measured.
   *  It loses its time (r.arr NaN, r.caught), so the times only rise. rows: sorted by t.
   *  tracks(r) → { on, ahead }: where the rows are of more than one row of times. on: those in which r is caught by what comes behind it; ahead: those in which it catches. */
  function dropCaught(rows, tracks = null) {
    const next = new Map(), ONE = { on: [0], ahead: [0] };   // by track, from the last measured to the first
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i]; r.caught = false;
      if (!isFinite(r.arr)) continue;
      const { on, ahead } = tracks ? tracks(r) : ONE;
      if (on.some(k => r.arr >= (next.get(k) ?? Infinity))) { r.arr = NaN; r.caught = true; }
      else for (const k of ahead) next.set(k, Math.min(r.arr, next.get(k) ?? Infinity));
    }
    return rows;
  }
  /** When each L1 minute arrives: (X − nose) ÷ its speed, the caught ones left out. xAt(t) → R_E. Sets r.arr, r.xL1, r.u. */
  function arrivals(rows, xAt, nose = NOSE_RE) {
    const u = speeds(rows);
    rows.forEach((r, i) => { const x = xAt(r.t); r.u = u[i]; r.xL1 = x; r.arr = u[i] > 50 && isFinite(x) ? r.t + (x - nose) * RE_KM / u[i] * 1000 : NaN; });
    return dropCaught(rows);
  }
  /** The changes in the wind that matter and have not arrived yet, or arrived within `since` ms: from means of ten minutes
   *  before and after each minute (missing minutes left out; six are needed on each side).
   *    turn: B_z from above −2 nT to −5 nT or below, for ten minutes at least.
   *    jump: speed up by 50 km/s or more, with density and field each half as large again (what a shock does; whether it is
   *          one, the page does not say).
   *  → [{ kind, t (at L1), arr (at Earth), bz, v, dv }], in the order of time; one of a kind within 40 minutes. */
  function fronts(rows, now, since = 0) {
    // every measured minute counts, also those the faster wind behind them catches; the change arrives with the first minute that does
    const ok = rows.filter(r => isFinite(r.v) || isFinite(r.bz)), due = new Float64Array(ok.length), out = [];
    for (let i = ok.length - 1, a = NaN; i >= 0; i--) { if (isFinite(ok[i].arr)) a = ok[i].arr; due[i] = a; }
    const part = (i, a, b) => { const s = []; for (let k = i; k >= 0 && k < ok.length && ok[k].t >= ok[i].t + a; k--) if (ok[k].t < ok[i].t + b) s.push(ok[k]); for (let k = i + 1; k < ok.length && ok[k].t < ok[i].t + b; k++) if (ok[k].t >= ok[i].t + a) s.push(ok[k]); return s; };
    const m = (s, k) => (s.filter(r => isFinite(r[k])).length >= 6 ? mean(s.map(r => r[k])) : NaN);
    let best = { turn: null, jump: null };
    const push = (kind) => { if (best[kind]) out.push(best[kind].e); best[kind] = null; };
    for (let i = 0; i < ok.length; i++) {
      if (!(due[i] >= now - since)) continue;
      const A = part(i, -10 * MIN, 0), B = part(i, 0, 10 * MIN);
      const bz0 = m(A, "bz"), bz1 = m(B, "bz"), v0 = m(A, "v"), v1 = m(B, "v"), n0 = m(A, "n"), n1 = m(B, "n"), b0 = m(A, "bt"), b1 = m(B, "bt");
      const take = (kind, size) => {
        if (best[kind] && ok[i].t - best[kind].e.t > 40 * MIN) push(kind);
        if (!best[kind] || size > best[kind].size) best[kind] = { size, e: { kind, t: ok[i].t, arr: due[i], bz: bz1, v: v1, dv: v1 - v0 } };
      };
      if (bz0 > -2 && bz1 <= -5) take("turn", bz0 - bz1);
      if (v1 - v0 >= 50 && n1 >= 1.5 * n0 && b1 >= 1.5 * b0) take("jump", v1 - v0);
    }
    push("turn"); push("jump");
    // a turn that comes with a jump is one thing
    const jumps = out.filter(e => e.kind === "jump");
    return out.filter(e => e.kind !== "turn" || !jumps.some(j => Math.abs(j.t - e.t) <= 15 * MIN && (j.bz = Math.min(j.bz, e.bz), true))).sort((a, b) => a.t - b.t);
  }
  /** The lowest ten-minute mean of B_z that is still on its way: { bz, arr } or null. */
  function lowestAhead(rows, now) {
    const w = rows.filter(r => r.arr > now && isFinite(r.bz));
    let best = null;
    for (let i = 0; i + 9 < w.length; i++) {
      if (w[i + 9].t - w[i].t > 14 * MIN) continue;
      const v = mean(w.slice(i, i + 10).map(r => r.bz));
      if (!best || v < best.bz) best = { bz: v, arr: w[i].arr };
    }
    return best;
  }

  // ── the magnetopause (Shue et al. 1998), as the app's fact ──
  const pressure = (n, v) => (n > 0 && v > 0 ? 2e-6 * n * v * v : NaN);
  const standoff = (dp, bz) => (dp > 0 ? (10.22 + 1.29 * Math.tanh(0.184 * ((isFinite(bz) ? bz : 0) + 8.14))) * Math.pow(Math.max(dp, 0.01), -1 / 6.6) : NaN);

  // ── the state, in words ──
  /** The highest of NOAA's three scales now, else the word for Kp. m: { kp, kpT, G, S, R, answered } (levels null while
   *  unknown). → { head, level, kind, more: [sentences], same: [names of further storms of that level] } */
  function state(m) {
    const G = Math.max(m.G ?? 0, isFinite(m.kp) ? kpG(m.kp) : 0), S = m.S ?? 0, R = m.R ?? 0;
    const on = [["G", G, "geomagnetic storm"], ["S", S, "radiation storm"], ["R", R, "radio blackout"]].filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const name = ([k, v, w]) => `${WORD[v]} ${w} (${k}${v})`;
    if (!isFinite(m.kp) && m.G == null) return { head: m.answered === false ? "No answer from NOAA" : "Asking NOAA", level: 0, kind: null, more: [], same: [] };
    if (on.length) return { head: upper(name(on[0])), level: on[0][1], kind: on[0][0], more: on.slice(1).map(x => upper(name(x))), same: on.slice(1).filter(x => x[1] === on[0][1]).map(x => `${x[2]} (${x[0]}${x[1]})`) };
    const head = isFinite(m.kp) ? upper(kpWord(m.kp)) : "No storm";
    const none = [m.G != null || isFinite(m.kp) ? (m.S != null ? "storms" : "geomagnetic storm") : "", m.R != null ? "radio blackout" : ""].filter(Boolean);
    return { head, level: 0, kind: null, more: none.length ? [`No ${none.join(", no ")}`] : [], same: [] };
  }

  // ── what is coming and what happened (HomeHappenings) ──
  /** The days on which CMEs may arrive, in words: "Dec 25", "Dec 25 and 26", "Dec 30 to Jan 2". times [ms]. */
  function days(times) {
    const d = [...new Set(times.map(t => Math.floor(t / DAY)))].sort((a, b) => a - b).map(x => x * DAY);
    if (!d.length) return "";
    const same = d.every(t => new Date(t).getUTCMonth() === new Date(d[0]).getUTCMonth()), short = (t) => (same ? String(new Date(t).getUTCDate()) : day(t));
    return d.length === 1 ? day(d[0]) : `${day(d[0])} ${d.length === 2 ? "and" : "to"} ${short(d[d.length - 1])}`;
  }
  /** "may arrive", "may graze Earth" where each of the CMEs is only glancing, or both where some are (as in the Sun's view, js/now-views.js, may). list: [{ glancing }]. */
  const mayCome = (list) => { const g = list.filter(c => c.glancing).length; return !g ? "may arrive" : g < list.length ? "may reach or graze\u00a0Earth" : "may graze Earth"; };
  /** "A CME may arrive Dec 25", "2 CMEs may arrive Dec 25 and 26", "A CME may graze Earth Dec 25", "2 CMEs may reach or graze Earth Dec 25", or that they are due; and that no model run has come yet, where that is so
   *  of all of them. list: js/cme.js's toEarth. on(times, past): the days in words, where they are to be the reader's own (js/now-words.js, ownDays). */
  function cmesText(list, now, on = days) {
    if (!list.length) return "";
    const late = list.every(c => c.arrival <= now), n = list.length;
    return `${n > 1 ? `${n}\u00a0CMEs` : "A CME"} ${late ? (list.every(c => c.glancing) ? "may have grazed Earth" : `${n > 1 ? "were" : "was"} due`) : mayCome(list)} ${on(list.map(c => c.arrival), late).replace(/ /g, "\u00a0")}${list.every(c => c.runs === 0) ? ", no model run yet" : ""}`;
  }
  /** NOAA SWPC's messages (products/alerts.json) as what is in effect: a warning until its "Valid To" (or "Now Valid Until"), a watch
   *  through the last day it names, an alert or summary for a day after it is issued. The newest of a product decides, in effect
   *  or not, and an extension stands in the place of what it extends; so where the newest is canceled, nothing of that product is
   *  left. Watches are one product at whatever level: each says that it supersedes all before it. Text from the feed is kept as
   *  text, cut to 120 characters.
   *  → [{ kind, text, issued, until, days (a watch's, in words), gDays: [{ t, g }], k, kMore (a K-index warning's), s (a proton
   *  warning's S level), code }], and `reached`: [{ k, t }] the K alerts of the list, whenever they were */
  function messages(list, now) {
    const out = [], canceled = new Set(), seen = new Set(), reached = [], tag = (s) => (typeof s === "string" && /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?Z?$/.test(s.trim()) ? Date.parse(s.trim().replace(" ", "T").replace(/Z?$/, "Z")) : NaN);
    const when = (s) => {                                      // "2026 Nov 10 1200 UTC"
      const m = /(\d{4}) ([A-Z][a-z]{2}) (\d{1,2}) (\d{2})(\d{2}) UTC/.exec(s || ""), mo = m ? MON.indexOf(m[2]) : -1;
      return mo < 0 ? NaN : Date.UTC(+m[1], mo, +m[3], +m[4], +m[5]);
    };
    const rows = [];
    for (const r of (Array.isArray(list) ? list : []).slice(0, 200)) {
      if (!r || typeof r.message !== "string" || r.message.length >= 8000) continue;
      const msg = r.message, issued = tag(r.issue_datetime), head = /^(CANCEL )?((?:EXTENDED |CONTINUED )?(WARNING|ALERT|WATCH|SUMMARY)):[ \t]*(.{3,160})$/m.exec(msg);
      if (!head || !isFinite(issued) || now - issued > 7 * DAY || issued > now + H) continue;
      const kind = head[3].toLowerCase(), id = typeof r.product_id === "string" && /^[A-Z0-9]{2,8}$/.test(r.product_id) ? r.product_id : head[4].slice(0, 40);
      const code = kind === "watch" && /Geomagnetic Storm/.test(head[4]) ? "watch" : id, serial = (/^Serial Number:\s*(\d+)/m.exec(msg) || [])[1], cancels = (/Cancel Serial Number:\s*(\d+)/i.exec(msg) || [])[1];
      if (cancels) canceled.add(`${code}|${cancels}`);
      if (!head[1]) rows.push({ msg, issued, kind, code, serial, head: head[4] });
      if (kind === "alert" && !head[1]) { const m = /Geomagnetic K-index of ([4-9])/.exec(head[4]), t = when((/^Threshold Reached:\s*(.+)$/m.exec(msg) || [])[1]); if (m && isFinite(t)) reached.push({ k: +m[1], t }); }
    }
    for (const { msg, issued, kind, code, serial, head } of rows.sort((a, b) => b.issued - a.issued)) {
      if (seen.has(code)) continue;
      seen.add(code);
      if (serial && canceled.has(`${code}|${serial}`)) continue;
      const until = when((/^(?:Now Valid Until|Valid To|Valid Until):\s*(.+)$/m.exec(msg) || [])[1]);
      const kw = kind === "warning" ? /Geomagnetic K-index of ([4-9])( or greater)? expected/.exec(head) : null, pw = kind === "warning" ? /Proton 10 ?MeV Integral Flux above ([\d,]{1,7}) ?pfu/.exec(head) : null;
      let live = now - issued < DAY, days = "", gDays = null;
      if (kind === "warning" && isFinite(until)) live = until > now;
      if (kind === "watch") {                                  // "Nov 14:  G1 (Minor)   Nov 15:  None (Below G1)"
        const y = new Date(issued).getUTCFullYear(), got = [];
        for (const m of msg.matchAll(/([A-Z][a-z]{2}) (\d{1,2}):\s+(G[1-5]|None)/g)) {
          const mo = MON.indexOf(m[1]); if (mo < 0) continue;
          let t = Date.UTC(y, mo, +m[2]); if (t < issued - 200 * DAY) t = Date.UTC(y + 1, mo, +m[2]);
          got.push({ t, g: m[3] === "None" ? 0 : +m[3][1] });
        }
        if (got.length) {
          gDays = got; live = got.some(d => d.g && d.t + DAY > now);   // (its quiet days after the storm do not keep it alive)
          days = got.filter(d => d.g && d.t + DAY > now).map(d => `G${d.g} on ${new Date(d.t).getUTCDate()} ${MON[new Date(d.t).getUTCMonth()]}`).join(", ");
        } else live = now - issued < 2 * DAY;
      }
      if (live) out.push({ kind, code, text: head.replace(/[^\x20-\x7E–−≥≤°µ]/g, "").trim().slice(0, 120), issued, until: kind === "warning" ? until : NaN, days, gDays, k: kw ? +kw[1] : 0, kMore: !!(kw && kw[2]), s: pw ? protonS(+pw[1].replace(/,/g, "")) : 0 });
    }
    const order = { warning: 0, watch: 1, alert: 2, summary: 3 };
    return { inEffect: out.sort((a, b) => order[a.kind] - order[b.kind] || b.issued - a.issued), reached };
  }
  /** The week's flares, with NOAA's latest one where the list does not have it yet: [{ max, maxT, sat, on: it has not ended }]. */
  function flaresOf(list, latest, now) {
    const out = (list || []).slice(), f = latest;
    if (!f || !f.max || !isFinite(f.maxT) || f.maxT > now + 5 * MIN) return out;
    const on = !(f.endT <= now), k = out.findIndex(q => Math.abs(q.maxT - f.maxT) < 3 * MIN);
    if (k < 0) out.push({ max: f.max, maxT: f.maxT, sat: f.sat ?? null, on });
    else if (on) out[k] = { ...out[k], on };
    return out;
  }
  /** NOAA's warning in effect, else its watch, in the app's words: { text, by } or null. */
  function chip(m) {
    const w = (m.warnings || []).filter(q => q.k >= 5 && q.until > m.now).sort((a, b) => b.k - a.k)[0];
    if (w) { const g = Math.min(5, w.k - 4); return { level: g, by: "Warning", more: !!w.more, until: w.until, text: `${upper(WORD[g])} storm${w.more ? " or stronger" : ""} (G${g}) expected until ${when(w.until, m.now)}` }; }
    const d = (m.watches || []).flatMap(q => q.days || []).filter(q => q.t + DAY > m.now && q.g > 0).sort((a, b) => b.g - a.g || a.t - b.t)[0];
    return d ? { level: d.g, by: "Watch", day: d.t, text: `${upper(WORD[d.g])} storm (G${d.g}) possible ${day(d.t)}` } : null;
  }
  /** m: { now, watches: [{ days: [{ t, g }], issued }], warnings: [{ k, more, until }], kpHist: [{ t, k }], flares: [{ max, maxT, sat }],
   *  kp: kpBlocks' in the place of kpHist, reached: the K alerts [{ k, t }], coming: js/cme.js's toEarth, left: [{ start, speed, arrival or null, glancing, link: its page at DONKI }], days: as cmesText's on, shocks: [{ time }], fronts, inside: [{ from, to, more: it may have lasted longer }], sMax: { level, t, flux (where the storm was on before), src } }
   *  → { next: [...], past: [...] }: { t, time (as written), text, src, kind, w (its weight), look (a storm's: the time to show it at), link (a CME's page at DONKI) } newest first; next: the soonest last. */
  function happened(m) {
    const now = m.now, next = [], past = [], from = now - DAY, on = m.days || days;
    // changes in the wind. One line for one thing: a jump that DONKI lists as a shock is the shock's line, and of the day's
    // southward turns the strongest alone stands
    const jump = (f) => f.kind === "jump", listed = (f) => (m.shocks || []).some(s => Math.abs(s.time - f.t) <= 40 * MIN);
    const turns = (m.fronts || []).filter(f => !jump(f) && f.arr <= now).sort((a, b) => a.bz - b.bz).slice(1);
    for (const f of (m.fronts || []).filter(f => !turns.includes(f) && !(jump(f) && listed(f)))) {
      const e = { t: f.arr, kind: "wind", w: 6, src: f.arr > now ? "estimate" : "NOAA, L1" };
      if (f.kind === "turn") e.text = f.arr > now ? `Bz turns south at Earth, to ${minus(f.bz, 0)} nT` : `Bz turned south, to ${minus(f.bz, 0)} nT`;
      else e.text = `${f.arr > now ? "Faster wind reaches" : "Faster wind reached"} Earth, ${thousands(f.v)} km/s${f.bz <= -5 ? `, Bz ${minus(f.bz, 0)} nT` : ""}`;
      (f.arr > now ? next : past).push(e);
    }
    if ((m.coming || []).length) { const c = m.coming.find(q => q.arrival > now) || m.coming[m.coming.length - 1]; next.push({ t: Math.max(c.arrival, now + 3), time: day(c.arrival), kind: "cme", w: 8, src: "NASA DONKI", text: cmesText(m.coming, now, on) }); }
    // NOAA's warning in effect: a K index of 5 is G1, of 9 G5
    const w5 = (m.warnings || []).filter(w => w.k >= 5 && w.until > now).sort((a, b) => b.k - a.k)[0];
    if (w5) { const g = Math.min(5, w5.k - 4); next.push({ t: now + 1, time: "Now", kind: "warning", w: 9, level: g, src: "NOAA warning", text: `${upper(WORD[g])} storm${w5.more ? " or stronger" : ""} (G${g}) expected until ${when(w5.until, now)}` }); }
    // a CME that left within the day and may come to Earth, with the day alone (the app's words); several are one line
    const left = (m.left || []).filter(c => c.start > from && c.start <= now && isFinite(c.arrival ?? NaN)).sort((a, b) => b.speed - a.speed);
    if (left.length > 2) past.push({ t: left[0].start, kind: "cme", w: 8, src: "NASA DONKI", text: `${left.length} CMEs left the Sun, the fastest at ${thousands(left[0].speed)} km/s, and ${mayCome(left)} ${on(left.map(c => c.arrival))}` });
    else for (const c of left) past.push({ t: c.start, kind: "cme", w: 8, src: "NASA DONKI", text: `CME at ${thousands(c.speed)} km/s, ${mayCome([c])} ${on([c.arrival])}`, ...(c.link ? { link: c.link } : {}) });
    // a watch: the day with the highest level (the other days are in the Kp forecast); it happened when NOAA issued it
    for (const w of m.watches || []) for (const d of (w.days || []).filter(q => q.t + DAY > now && q.g > 0).sort((a, b) => b.g - a.g || a.t - b.t).slice(0, 1)) {
      if (w.issued > from) past.push({ t: w.issued, kind: "watch", w: 6, src: "NOAA", text: `Watch: ${WORD[d.g]} storm (G${d.g}) possible ${day(d.t)}` });
      next.push({ t: Math.max(d.t, now + 2), time: day(d.t), kind: "watch", w: 6, src: "NOAA watch", text: `${upper(WORD[d.g])} storm (G${d.g}) possible` });
    }
    for (const s of m.shocks || []) if (s.time > from && s.time <= now) past.push({ t: s.time, kind: "shock", w: 8, src: "NASA DONKI", text: "Shock measured at L1" });
    // storms: when each level was first reached. NOAA's K alert has the minute; without one the three hours stand
    let top = 0;
    const reached = [];
    for (const k of m.kp || m.kpHist || []) { const g = kpG(k.k); if (k.t + 3 * H > from && k.t <= now && g > top) { reached.push({ g, k }); top = g; } }
    for (const { g, k } of reached.slice(-2)) {
      const at = (m.reached || []).filter(a => a.k === g + 4 && a.t >= k.t && a.t <= Math.min(now, k.t + 3 * H + 5 * MIN)).map(a => a.t).sort((x, y) => x - y)[0];
      const t = Math.max(at ?? Math.min(k.t + 1.5 * H, now), from);
      // (NOAA's alert can come in the minutes after its three hours: `look` is a time within them, where Kp is the one named here)
      past.push({ t, look: Math.max(k.t, from, Math.min(t, k.t + 3 * H - MIN)), time: at ? "" : `${Math.floor(k.t / DAY) === Math.floor(now / DAY) ? "" : `${day(k.t)}, `}${hours(k.t)}`, utc: !at, kind: "storm", w: 9 + g, level: g, src: "NOAA",
        text: `${upper(WORD[g])} geomagnetic storm (G${g}), Kp ${kpLabel(k.k)}${k.running ? " so far" : ""}` });
    }
    if (m.sMax && m.sMax.level > 0) past.push({ t: m.sMax.t, kind: "storm", w: 9 + m.sMax.level, level: m.sMax.level, src: m.sMax.src || "GOES", text: `${upper(WORD[m.sMax.level])} radiation storm (S${m.sMax.level})${m.sMax.flux ? `, protons up to ${thousands(m.sMax.flux)} pfu` : ""}` });
    for (const i of m.inside || []) past.push({ t: i.from, kind: "mp", w: 7, src: "model", text: i.to ? `Magnetopause inside geosynchronous orbit for ${i.more ? "at least " : ""}${span(i.to - i.from)}` : "Magnetopause inside geosynchronous orbit" });
    // flares: class M and X, several as one line; else the largest
    const fl = (m.flares || []).filter(f => f.maxT > from && f.maxT <= now && classFlux(f.max) > 0).sort((a, b) => classFlux(b.max) - classFlux(a.max));
    const big = fl.filter(f => classFlux(f.max) >= 1e-5), src = (f) => (f.sat ? `GOES-${f.sat}` : "GOES");
    const flare = (f) => { const r = xrayR(classFlux(f.max)); return { t: f.maxT, kind: "flare", level: r, w: 5 + r, src: src(f), text: r ? `${f.max} flare${f.on ? " so far" : ""}, ${WORD[r]} radio blackout (R${r})` : `${f.max} flare${f.on ? " so far" : ""}, the largest of these 24 hours` }; };
    if (big.length) { past.push(flare(big[0])); if (big.length === 2) past.push(flare(big[1])); else if (big.length > 2) past.push(Object.assign(flare(big[1]), { text: `${big.length - 1} more flares, up to ${big[1].max}` })); }
    else if (fl.length) past.push(flare(fl[0]));
    next.sort((a, b) => b.t - a.t); past.sort((a, b) => b.t - a.t);
    for (const e of next.concat(past)) if (!e.time) e.time = when(e.t, now);
    return { next, past };
  }

  // ───────────────────────── NOAA's Kp list, for a past moment ─────────────────────────
  /** The days that NOAA's list of Kp goes back. */
  const KP_DAYS = 7;
  /** NOAA's list as sent ([{ time_tag, Kp, … }]) → [{ t: ms its three hours begin, k }], oldest first. */
  function kpRows(list) {
    const out = [];
    for (const r of Array.isArray(list) ? list : []) {
      const s = String((r && r.time_tag) || "").replace(" ", "T"), t = Date.parse(/Z$/.test(s) ? s : `${s}Z`), k = r && r.Kp != null && r.Kp !== "" ? Number(r.Kp) : NaN;
      if (isFinite(t) && k >= 0 && k <= 9) out.push({ t, k });
    }
    return out.sort((a, b) => a.t - b.t);
  }
  /** What sizes the oval of a past moment: the archives' Kp of its three hours, OMNI2's before the MMS files', then NOAA's, which has the last days that no
   *  archive has yet; else 2, assumed. rows: kpRows. → { kp, from } */
  function kpPast(ms, omni2, mec, rows) {
    if (omni2 != null) return { kp: omni2, from: "OMNI2" };
    if (mec != null) return { kp: mec, from: "MEC" };
    const r = (rows || []).find(q => ms >= q.t && ms < q.t + 3 * H);
    return r ? { kp: r.k, from: "NOAA" } : { kp: 2, from: "assumed" };
  }

  // ───────────────────────── a server that refuses ─────────────────────────
  /** How long the server of a refused request wants to be left alone [ms from now]: its Retry-After, in whole seconds or as an HTTP date (in any of its three forms, of which one names no
   *  zone and is UTC too), against the server's own clock where it gives it. 0 where it names no time, or none that can be read: a page reads this header of another site only where that site
   *  allows it. HELD_MOST at most: a header that is wrong ("in the year 2099") does not leave the page without its data for longer than a quarter of a day. */
  const HELD_MOST = 6 * H;
  function retryAfter(headers, now) {
    const read = (k) => ((headers && headers.get(k)) || "").trim(), v = read("retry-after");
    if (/^\d+$/.test(v)) return Math.min(Number(v) * 1000, HELD_MOST);
    const t = /^[A-Z][a-z]{2,8},? .*\d\d:\d\d:\d\d/.test(v) ? Date.parse(/\d{4}$/.test(v) ? `${v} GMT` : v) : NaN, own = Date.parse(read("date"));
    return isFinite(t) ? Math.min(Math.max(0, t - (isFinite(own) ? own : now)), HELD_MOST) : 0;
  }
  /** What is left at `now` of a server's rest until `until` [ms], else 0. More than HELD_MOST is no rest: the computer's clock was set back. */
  const restLeft = (until, now) => { const left = until - now; return left > 0 && left <= HELD_MOST ? left : 0; };

  // ───────────────────────── the page opens afresh ─────────────────────────
  /** What the present's page hands to itself when it opens afresh after its two hours: the view, the line that is open, the place asked about, where the reader put
   *  its card, and the side of the globe. `text`: as it was kept, by JSON; it counts for a minute, and only what this page can have written.
   *  parts: the names of the parts that a line can open (js/now-globe.js, PARTS). */
  const VIEWS = ["leo", "mag", "moon", "l1", "sun", "mercury", "mars", "jupiter", "interstellar"];
  const handed = (text, t, parts = ["wind", "aurora", "ahead", "day", "sun", "craft", "all"]) => {
    let o = null;
    try { o = JSON.parse(text); } catch (e) { return null; }
    if (!o || !(t - o.t >= 0 && t - o.t < 60e3)) return null;
    const p = o.place, k = o.card, one = (v, list, not) => (list.includes(v) ? v : not);
    return { rung: one(o.rung, VIEWS, "leo"), opened: one(o.opened, parts, null), hemi: one(o.hemi, ["north", "south", "cameras"], "north"), held: o.held !== false,
      place: p && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 360 ? { ...(typeof p.name === "string" ? { name: p.name.slice(0, 60) } : {}), lat: +p.lat, lon: +p.lon } : null,
      ...(p && Array.isArray(k) && k.length === 2 && k.every(v => Number.isFinite(v) && Math.abs(v) < 2e4) ? { card: k } : {}) };
  };

  const api = { KP_OLD, KP_AHEAD, HERE, kpLast, kpOld, kpWhose, noPressure, assumed, RE_KM, NOSE_RE, GEO_RE, MON, hm, day, when, span, signed, minus, thousands, upper, median, mean, WORD, kpLabel, kpG, kpWord, xrayR, flareClass, classFlux, protonS,
    speeds, dropCaught, arrivals, fronts, lowestAhead, pressure, standoff, state, days, cmesText, chip, happened, kpBlocks, kpNow, kpHighest, hours, levels, messages, flaresOf, KP_DAYS, kpRows, kpPast, HELD_MOST, retryAfter, restLeft, handed };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.NowRules = api;
})(typeof window !== "undefined" ? window : globalThis);

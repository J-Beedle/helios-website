/* OMNI's 1-minute solar wind, read from its two versions, checked and joined, and the wind at a time. The one place for these rules: the
 * OMNI window, the 3-D view's boundaries and their words all take them from here, so they cannot tell two stories. No page, no request and
 * no clock of its own: tools/omni_check.js runs it in node. The Mac app follows the same rules (its OmniClient).
 *
 * HRO2 is the later processing, HRO the earlier one, which runs months further. They are two measurements, not copies: on 20 January 2026
 * the same minute's pressure differs by 12 % (median), by 46 % for one minute in ten. A minute is named by its UTC start.
 *
 *   field      |B|, Bx, By, Bz: HRO2's row where it has them, else HRO's.
 *   plasma     V, n, T, pressure, Ey, beta and both Mach numbers: one row of one version, never V of one and n of the other.
 *              HRO2's own where V and n are there; none of HRO's where HRO2 has plasma within HOLD minutes (HRO2's own rhythm: its neighbor is nearer the truth than HRO,
 *              0.09 against 0.12 in |ln p| on that day, and from three minutes on HRO is); else HRO's row of the same minute. R0 and Ey take the
 *              Bz of the same row, or the minute's where that row has none.
 *   indices    AE, AL, AU, SYM-H: HRO2's value, else HRO's. The PC index is in HRO alone and stays on its own minute.
 *   at a time  V and n from one minute, the field from one minute, each from the minute that holds the time where that has it, else from the one
 *              whose middle is nearest, at most REACH from the time asked for. Past that it is not known, and whoever draws for a default has to
 *              say so (words()).
 *   a source   is usable, empty (it answered that it has nothing here), failed (no answer, refused, not understood) or not in yet. None of the four is
 *              ever shown as another, and failed is never kept as empty. One whose answer was cut short, and whose rest did not come, is usable with
 *              `stopped`, the minute of its last row: what came is drawn, and it is asked again as one that failed. `more`: the rest is on its way.
 */
(function (root) {
  "use strict";
  const MIN = 60e3, HOLD = 2, REACH = 1800, FRESH = 300;     // ms, minutes, s, s
  const DEFAULT = { dp: 2, bz: 0 };                         // nPa, nT: what the boundaries are drawn for without a wind
  // the parameter, its name here, its fill
  const TABLE = [["F", "bt", 9999.99], ["BX_GSE", "bx", 9999.99], ["BY_GSM", "by", 9999.99], ["BZ_GSM", "bz", 9999.99], ["flow_speed", "v", 99999.9], ["proton_density", "np", 999.99],
    ["T", "tp", 9999999], ["Pressure", "pdyn", 99.99], ["E", "ey", 999.99], ["Beta", "beta", 999.99], ["Mach_num", "ma", 999.9], ["Mgs_mach_num", "mms", 99.9],
    ["AE_INDEX", "ae", 99999], ["AL_INDEX", "al", 99999], ["AU_INDEX", "au", 99999], ["SYM_H", "symh", 99999], ["PC_N_INDEX", "pcn", 999.99]];
  const KEY = new Map(TABLE.map(([p, k]) => [p, k])), FILL = new Map([...TABLE.map(([p, , f]) => [p, f]), ["IMF", 99], ["PLS", 99], ["KP1800", 99], ["DST1800", 99999]]);   // (and the indices window's: who measured, Kp, Dst)
  const FIELD = ["bt", "bx", "by", "bz"], PLASMA = ["v", "np", "tp", "pdyn", "ey", "beta", "ma", "mms"], INDEX = ["ae", "al", "au", "symh"];
  // What is asked of each, in the archive's order. CDAWeb refuses a request that names a parameter the set lacks, and HRO2 has no PC index
  // (the Na/Np ratio sits in its place).
  const HRO = { id: "OMNI_HRO_1MIN", name: "HRO", params: ["F", "BX_GSE", "BY_GSM", "BZ_GSM", "flow_speed", "proton_density", "T", "Pressure", "E", "Beta", "Mach_num", "Mgs_mach_num", "AE_INDEX", "SYM_H", "PC_N_INDEX"] };
  const HRO2 = { id: "OMNI_HRO2_1MIN", name: "HRO2", params: HRO.params.slice(0, -1) };
  const VIEW = ["F", "BX_GSE", "BY_GSM", "BZ_GSM", "flow_speed", "proton_density", "Pressure"];   // what the 3-D view asks for
  HRO.bare = HRO2.params;                                   // asked for where HRO is refused with 1407 (it may lose the PC index too: its values are worth more)
  const NAME = ["", "HRO", "HRO2"];                         // a product as the columns below hold it: 0 none, 1 HRO, 2 HRO2

  // ───────────────────────── one version's answer ─────────────────────────
  const failed = (why, code = NaN) => ({ state: "failed", rows: [], params: [], why, code, tail: "" });
  const empty = (why = "") => ({ state: "empty", rows: [], params: [], why, tail: "" });
  /** A HAPI status body: 1201 is "no data", and so is 1405, a time outside the set, which asking again cannot change; every other code, and a body that is
   *  no status, is a failure (1406 and 1407: the question was wrong). */
  function status(text) {
    let s = null;
    try { s = JSON.parse(text).status; } catch (e) { return failed("an answer that could not be read"); }
    const code = s ? Number(s.code) : NaN;
    if (code === 1201 || code === 1405) return empty(String(s.message || ""));
    return failed(isFinite(code) ? `HAPI ${code}${s.message ? ` ${String(s.message).slice(0, 160)}` : ""}` : "an answer that could not be read", code);
  }
  /** A UTC time as HAPI writes it → ms; NaN where it cannot be read, or names a day or an hour there is not. */
  function timeOf(s) {
    const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(\.\d*)?)?Z?$/.exec(s);
    if (!m) return NaN;
    const [y, mo, d, h, mi, se] = [m[1], m[2], m[3], m[4], m[5], m[6] || 0].map(Number), ms = Date.UTC(y, mo - 1, d, h, mi, se);
    return h > 23 || mi > 59 || se > 59 || new Date(ms).getUTCDate() !== d || mo < 1 || mo > 12 ? NaN : ms + (m[7] ? Number(`0${m[7]}`) * 1000 || 0 : 0);
  }
  /** A cell's number; NaN for a blank, for the archive's generic fills, and for the column's own fill as written or in single precision. (Not "nearly
   *  the fill": 99.95 nPa is a pressure.) */
  function value(cell, fill) {
    const s = cell.trim(), x = s === "" ? NaN : Number(s);
    return !(Math.abs(x) < 1e30) || x === fill || Math.fround(x) === Math.fround(fill) ? NaN : x;
  }
  /**
   * One answer's CSV, asked for `params` over [start, stop) in ms: { state, rows: [[ms, values…]], params, why, tail }, by the minute, in order, each minute
   * once. A row is left out whose time cannot be read, is off the whole minute, outside the span asked for (CDAWeb answers an empty span with the nearest
   * record) or came before, or whose cells are not as many as were asked for: a value must never sit in its neighbor's column. HRO's PC index may be
   * missing as the last cell, but only from an answer none of whose rows has it: beside whole rows, one that is a cell short may have lost any of them.
   * An answer none of whose lines can be read is failed. `tail`: a row at the end without its line end, which the answer may have been cut in ("-8.7" may
   * have been -8.75, "4" may have been 48). It is not among the rows; whole() finds out.
   */
  function read(text, params, start, stop) {
    const all = String(text ?? ""), body = all.trim();
    if (!body) return empty();
    if (body[0] === "{") return status(body);
    const tail = /(?:^|\n)(\d[^\n]*)$/.exec(all), n = params.length;
    const lines = (tail ? all.slice(0, all.length - tail[1].length) : all).split("\n").map(l => l.replace(/\r$/, "")).filter(l => l.trim() && l[0] !== "#").map(l => l.split(","));
    const short = params[n - 1] === "PC_N_INDEX" && !lines.some(c => c.length === n + 1), at = new Map(), fills = params.map(p => FILL.get(p));
    let odd = 0, outside = 0;
    for (const c of lines) {
      const ms = timeOf(c[0].trim());
      if (!isFinite(ms) || !(c.length === n + 1 || (short && c.length === n))) odd++;
      else if (ms < start || ms >= stop) outside++;
      else if (ms % MIN) odd++;
      else if (!at.has(ms)) at.set(ms, params.map((_, k) => (k + 1 < c.length ? value(c[k + 1], fills[k]) : NaN)));
    }
    const rest = { tail: tail ? tail[1] : "" };
    if (!at.size) return Object.assign((odd || tail) && !outside ? failed("an answer that could not be read") : empty(), rest);
    return Object.assign(answer(at, params), rest);
  }
  /** Rows by their time ({ ms → values }) as an answer. */
  function answer(at, params) {
    const rows = [...at].sort((a, b) => a[0] - b[0]).map(([ms, v]) => [ms, ...v]);
    return { state: rows.some(r => r.some((x, k) => k && isFinite(x))) ? "usable" : "empty", rows, params, why: "", tail: "" };
  }
  const byTime = (rows) => new Map(rows.map(([ms, ...v]) => [ms, v])), lastOf = (r) => (r.rows.length ? r.rows[r.rows.length - 1][0] : NaN);
  /** Whether rows reach the end of the span: to the last but one of their steps. */
  const reaches = (r, stop, step = MIN) => lastOf(r) >= stop - 2 * step;
  /** What came of a version whose rest did not: usable and `stopped` at its last row's minute, or failed where nothing in it can be drawn. */
  const cutShort = (r, why) => (r && r.state === "usable" ? Object.assign({}, r, { why, tail: "", more: undefined, stopped: lastOf(r) }) : failed(why));
  /** The same while its rest is asked for. */
  const goingOn = (r) => Object.assign({}, r, { stopped: undefined, more: lastOf(r) });
  /** Whether a version has to be asked again: it failed, or it stopped. */
  const lacks = (r) => !!r && (r.state === "failed" || r.stopped !== undefined);
  /**
   * One version over [start, stop), whole. ask(from) promises the text of the answer over [from, stop), or rejects. An answer that was cut short looks like
   * one that has no more: CDAWeb's HAPI server ends both without a word. So where the rows stop before the span does, or the last has no line end, the rest is
   * asked for, from the last row on. If nothing but that row comes back, or the same end without a line end, the set ends there; if more comes, that is
   * looked at likewise, up to TURNS requests; if no answer comes, the version has stopped there. `had`: a version that stopped, to go on from. It never
   * rejects. `heard`: told what is in hand after each answer.
   */
  const TURNS = 5;
  async function whole(ask, params, start, stop, { step = MIN, had = null, heard = null } = {}) {
    const at = byTime(had ? had.rows : []);
    let r = had, tail = null, why = "the answer was cut short";
    for (let k = 0; k < TURNS; k++) {
      const end = r ? lastOf(r) : NaN, on = isFinite(end), size = at.size;
      let text, got;
      try { text = await ask(on ? end : start); } catch (e) { return cutShort(r, (e && e.message) || String(e)); }
      got = read(text, params, on ? end : start, stop);
      if (got.state === "failed" && !got.tail) return on ? cutShort(r, got.why) : got;
      const same = got.tail !== "" && got.tail === tail;     // the same end twice: this server sends its last row so
      if (same) got = read(`${text}\n`, params, on ? end : start, stop);
      for (const [ms, ...v] of got.rows) if (!at.has(ms)) at.set(ms, v);
      if (!at.size && !got.tail) return got;                 // it has nothing here, or its one row cannot be read
      if (at.size) r = answer(at, params);
      if (heard) heard(r);
      if (same || (!got.tail && (reaches(r, stop, step) || (on && at.size === size)))) return r;
      tail = got.tail;
    }
    return cutShort(r, why);
  }
  /** An answer as text to be kept, which reads as it does: CSV, and a last line that says that no more is to come. */
  const ENDS = "# whole";
  const csv = (r) => (r.rows.length ? `${r.rows.map(([ms, ...v]) => [new Date(ms).toISOString(), ...v.map(x => (isFinite(x) ? x : ""))].join(",")).join("\n")}\n${ENDS}\n` : JSON.stringify({ status: { code: 1201, message: r.why || "no data" } }));
  /** Whether a kept text is a whole answer: "no data", or rows that say so or reach the end of the span. */
  function settled(text, params, start, stop, step = MIN) {
    const r = read(text, params, start, stop);
    return r.state !== "failed" && !r.tail && (!r.rows.length || String(text).trimEnd().endsWith(ENDS) || reaches(r, stop, step));
  }

  // ───────────────────────── the two joined ─────────────────────────
  /** OMNI's own flow pressure [nPa] (its factor allows for 4 % alphas); NaN without a speed and a density above 0. */
  const pressure = (v, n) => (v > 0 && n > 0 ? 2e-6 * n * v * v : NaN);
  /** The pressure of a row [nPa]: of its V and n; the archive's own where one of the two is missing; none where one is 0 or below. */
  const pressureOf = (v, n, own) => (v <= 0 || n <= 0 ? NaN : v > 0 && n > 0 ? pressure(v, n) : own > 0 ? own : NaN);
  /** Shue et al. (1998): the magnetopause's distance at the nose [R_E]; NaN where the pressure is not above 0 or Bz is missing. */
  const shue = (dp, bz) => (dp > 0 && isFinite(dp) && isFinite(bz) ? (10.22 + 1.29 * Math.tanh(0.184 * (bz + 8.14))) * Math.pow(dp, -1 / 6.6) : NaN);
  /**
   * HRO2's and HRO's answers (read(); null where one has not come) as one row a minute: { n, ms, bt … pcn, r0 } as columns, and beside them which version
   * each part is from (1 HRO, 2 HRO2, 0 nothing there): field, plasma, and from.ae, from.symh … for the indices. bzp: the Bz r0 is worked out with, the
   * plasma's row's own (05:59 on 20 January 2026: HRO's, 8.6 nT from HRO2's), or the minute's where that row has none.
   */
  function join(two, one) {
    const src = [two, one].map((s) => {
      const at = new Map(), k = {};
      if (s) { s.params.forEach((p, i) => { k[KEY.get(p)] = i + 1; }); for (const r of s.rows) at.set(r[0], r); }
      const get = (r, key) => (r && k[key] !== undefined ? r[k[key]] : NaN);
      return { at, get, some: (r, keys) => !!r && keys.some(q => isFinite(get(r, q))), all: (r, keys) => !!r && keys.every(q => isFinite(get(r, q))), flows: (r) => get(r, "v") > 0 && get(r, "np") > 0 };
    });
    const [A, B] = src, ms = [...new Set([...A.at.keys(), ...B.at.keys()])].sort((p, q) => p - q), n = ms.length;
    const flows2 = new Set([...A.at].filter(([, r]) => A.flows(r)).map(([t]) => t)), col = () => new Float64Array(n).fill(NaN), tag = () => new Uint8Array(n);
    const out = { n, ms: Float64Array.from(ms), field: tag(), plasma: tag(), from: {}, r0: col(), bzp: col() };
    for (const k of [...FIELD, ...PLASMA, ...INDEX, "pcn"]) out[k] = col();
    for (const k of INDEX) out.from[k] = tag();
    ms.forEach((t, i) => {
      const a = A.at.get(t), b = B.at.get(t), rows = [null, [B, b], [A, a]];
      const put = (keys, w) => { if (w) for (const k of keys) out[k][i] = rows[w][0].get(rows[w][1], k); return w; };
      out.field[i] = put(FIELD, A.all(a, FIELD) ? 2 : B.all(b, FIELD) ? 1 : A.some(a, FIELD) ? 2 : B.some(b, FIELD) ? 1 : 0);
      const own = A.some(a, PLASMA) ? 2 : 0;                 // (a speed alone, say, is still drawn)
      const near = () => { for (let d = 1; d <= HOLD; d++) if (flows2.has(t - d * MIN) || flows2.has(t + d * MIN)) return true; return false; };
      const w = out.plasma[i] = put(PLASMA, A.flows(a) ? 2 : near() ? own : B.flows(b) ? 1 : own || (B.some(b, PLASMA) ? 1 : 0));
      out.pdyn[i] = pressureOf(out.v[i], out.np[i], out.pdyn[i]);
      const bz = w ? rows[w][0].get(rows[w][1], "bz") : NaN;  // of the row the plasma came from, where it has one
      out.bzp[i] = isFinite(bz) ? bz : out.bz[i];
      out.r0[i] = shue(out.pdyn[i], out.bzp[i]);
      if (!isFinite(out.ey[i])) out.ey[i] = -1e-3 * out.v[i] * out.bzp[i];   // (km/s × nT → mV/m)
      for (const k of INDEX) out.from[k][i] = put([k], isFinite(A.get(a, k)) ? 2 : isFinite(B.get(b, k)) ? 1 : 0);
      out.pcn[i] = B.get(b, "pcn");
    });
    return out;
  }
  /** The version behind a column of join() at its minute i. */
  const versionOf = (j, key, i) => (FIELD.includes(key) ? j.field[i] : key === "r0" || PLASMA.includes(key) ? j.plasma[i] : j.from[key] ? j.from[key][i] : key === "pcn" && isFinite(j.pcn[i]) ? 1 : 0);

  // ───────────────────────── the wind at a time ─────────────────────────
  /**
   * The wind of a joined set { t (the minutes' starts, s), v, n, b, by, bz, bzp, plasma, field, t0 } at any time tt (s): { v, n, bz, by, bt } with NaN for what
   * is not known, t: the middle of the minute tt is in, ms: tt as UTC, and plasma, field: { t (its minute's middle), age (s, tt less that), from ("HRO2",
   * "HRO") } or null. mpBz: the Bz the boundaries are drawn with, the plasma's row's where both are of one minute, so that the view and the figure's R0 give
   * one number; else bz.
   */
  function winds(om) {
    const n = om.t.length, mid = Array.from(om.t, x => x + 30), all = Array.from(mid, (_, i) => i), from = (src, i) => (src ? NAME[src[i]] : "");
    const flow = all.filter(i => om.v[i] > 0 && om.n[i] > 0), field = all.filter(i => isFinite(om.bz[i])), phase = n ? ((om.t[0] % 60) + 60) % 60 : 0;
    const nearest = (idx, tt) => {                          // the minute that holds tt (at 08:05:00 the one that begins then), else the nearest middle, of two as near the earlier
      let lo = 0, hi = idx.length - 1;
      if (hi < 0) return -1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (mid[idx[m]] <= tt) lo = m; else hi = m; }
      const holds = [idx[lo], idx[hi]].find(k => om.t[k] <= tt && tt < om.t[k] + 60);
      if (holds !== undefined) return holds;
      const i = idx[Math.abs(mid[idx[hi]] - tt) < Math.abs(mid[idx[lo]] - tt) ? hi : lo];
      return Math.abs(mid[i] - tt) <= REACH ? i : -1;
    };
    return {
      at(tt) {
        const p = nearest(flow, tt), f = nearest(field, tt);
        return { v: p < 0 ? NaN : om.v[p], n: p < 0 ? NaN : om.n[p], bz: f < 0 ? NaN : om.bz[f], by: f < 0 ? NaN : om.by[f], bt: f < 0 ? NaN : om.b[f],
                 mpBz: f < 0 ? NaN : p === f ? om.bzp[p] : om.bz[f], t: Math.floor((tt - phase) / 60) * 60 + phase + 30, ms: om.t0 + tt * 1000, joined: true,
                 plasma: p < 0 ? null : { t: mid[p], age: tt - mid[p], from: from(om.plasma, p) }, field: f < 0 ? null : { t: mid[f], age: tt - mid[f], from: from(om.field, f) } };
      },
    };
  }
  /** join()'s minutes as the 3-D view takes them; t in s after t0 (ms). */
  const forView = (j, t0) => ({ t: Float64Array.from(j.ms, x => (x - t0) / 1000), b: j.bt, bx: j.bx, by: j.by, bz: j.bz, bzp: j.bzp, v: j.v, n: j.np, p: j.pdyn, plasma: j.plasma, field: j.field, t0, joined: true,
                                cols: { t: 1, b: 1, bx: 1, by: 1, bz: 1, v: 1, n: 1, p: 1 } });

  // ───────────────────────── what is said of it ─────────────────────────
  const NAMES = ["HRO2", "HRO"], hm = (ms) => new Date(ms).toISOString().slice(11, 16);
  /** What two sources (whole(); null: not in yet) come to: status "ok", "none" (OMNI has nothing here), "error" (not known: at least one did not answer) or
   *  "wait"; failed, wait, empty: the names of those that are; stopped, more: { name: ms of its last row }; lacks: one has to be asked again; noPC: HRO's answer came
   *  without the PC index; say: what is missed, "" where nothing is. */
  function verdict(two, one) {
    const src = [two, one], s = src.map(x => (x ? x.state : "wait")), of = (k) => NAMES.filter((_, i) => s[i] === k), bad = of("failed"), wait = of("wait");
    const ends = (k) => Object.fromEntries(src.flatMap((x, i) => (x && x[k] !== undefined ? [[NAMES[i], x[k]]] : []))), stopped = ends("stopped");
    const out = { status: "ok", failed: bad, wait, empty: of("empty"), stopped, more: ends("more"), lacks: src.some(lacks), noPC: !!one && one.state === "usable" && !!one.params && one.params.length > 0 && !one.params.includes("PC_N_INDEX"), say: "" };
    const cut = Object.keys(stopped).map(k => `${k}'s answer stops at ${hm(stopped[k])}.`);
    if (s.includes("usable")) out.say = [!bad.length ? "" : bad[0] === "HRO2" ? "HRO2 did not answer." : "HRO did not answer: no PC index, and nothing fills HRO2's gaps.", ...cut].filter(Boolean).join(" ");
    else if (wait.length) out.status = "wait";
    else if (!bad.length) { out.status = "none"; out.say = "OMNI has no data here."; }
    else { out.status = "error"; out.say = bad.length === 2 ? "OMNI did not answer." : `OMNI's ${bad[0]} did not answer, and ${bad[0] === "HRO" ? "HRO2" : "HRO"} has no data here.`; }
    return out;
  }
  /** Whose values these columns of join() hold over [a, b] in ms: { two, one } (HRO2's, HRO's), and pcn where the PC index, HRO's always, is among them. */
  function drawn(j, keys, a = -Infinity, b = Infinity) {
    const out = { two: false, one: false, pcn: false };
    for (let i = 0; i < j.n; i++) if (j.ms[i] + MIN > a && j.ms[i] < b) for (const k of keys) {
      if (!isFinite(j[k][i])) continue;
      if (k === "pcn") out.pcn = true; else if (versionOf(j, k, i) === 2) out.two = true; else out.one = true;
    }
    return out;
  }
  /** The OMNI figure's note: the version drawn and what fills it, from drawn() of its rows and the sources' verdict(). A version that did not answer is
   *  named by the verdict's own line beside it; one that is not in yet, here. */
  function note(d, v) {
    const more = v.wait.map(k => ` ${k} has not come yet.`).join("") + Object.keys(v.more).map(k => ` The rest of ${k} has not come yet.`).join("") + (d.pcn ? " The PC index is in HRO alone." : v.noPC ? " The PC index did not come." : "");
    const quiet = v.empty.includes("HRO2") ? " HRO2 has no data here." : v.failed.includes("HRO2") || v.wait.includes("HRO2") ? "" : " HRO2 has no value in these rows.";
    if (d.two && d.one) return `OMNI HRO2, 1-minute. In gray, HRO: where HRO2 has no value, or no plasma within ${HOLD} minutes.${more}`;
    if (d.two) return `OMNI HRO2, 1-minute.${more}`;
    if (d.one) return `OMNI HRO, 1-minute.${quiet}${more}`;
    if (d.pcn) return `OMNI HRO, 1-minute.${more}`;
    const in_ = NAMES.filter(k => !v.failed.includes(k) && !v.wait.includes(k));
    return `OMNI${in_.length === 1 ? ` ${in_[0]}` : ""}, 1-minute${in_.length ? ": nothing in this range" : ""}.${more}`;
  }
  /** The name over a saved figure. */
  const title = (d) => (d.two && d.one ? "OMNI HRO2, HRO in gray" : d.one || (d.pcn && !d.two) ? "OMNI HRO" : d.two ? "OMNI HRO2" : "OMNI");
  const mins = (s) => Math.round(Math.abs(s) / 60), when = (p) => `${mins(p.age)} min ${p.age < 0 ? "later" : "earlier"}`, old = (p) => !!p && Math.abs(p.age) > FRESH, of = (p) => (p.from ? ` (OMNI ${p.from})` : " (OMNI)");
  /**
   * What the 3-D view has to say of the wind it is drawn for: w from winds().at(), v the sources' verdict(). Nothing while both parts are there, at most
   * 5 minutes from the time, and no version is missed.
   *   line    the scene's own line: what is missing and what is assumed, how old the wind is and whose, which version is not in yet, did not answer or
   *           stopped before the time
   *   brief   the same where there is room for a few words, "" where the line has nothing to say
   *   drawn   of it, the sentence on what is assumed (with a space before it), for a line that begins otherwise
   *   short   for a card, beside a region's name: ["for an assumed 2 nPa"], ["wind of 18 min earlier"]
   *   none    why nothing at all is known: "wait" (no version is in yet), "error" (none answered), or ""
   *   again   asking again could change it
   */
  function words(w, v = null) {
    const p = w.plasma, f = w.field, bad = v ? v.failed : [], wait = v ? v.wait : [], say = [], short = [], bare = !p && !f;
    const past = (ends) => NAMES.filter(k => w.ms >= ends[k] + MIN), ended = v ? past(v.stopped) : [], rest = v ? past(v.more) : [];   // that end before the time drawn for, so far or for good
    const what = bare ? "2 nPa and Bz 0" : !p ? "2 nPa" : !f ? "Bz of 0" : "", lost = what && `an assumed ${what}`, drawn = lost ? ` The boundaries are drawn for ${lost}.` : "";
    const late = wait.length === 2 ? "The solar wind has not come yet." : [...wait.map(k => `OMNI's ${k} has not come yet.`), ...rest.map(k => `The rest of OMNI's ${k} has not come yet.`)].join(" "), stops = ended.map(k => `OMNI's ${k} answer stops at ${hm(v.stopped[k])}.`);
    let missed = false;
    if (lost) {
      const why = late ? (bad.length && wait.length ? `OMNI's ${bad[0]} did not answer, and ${wait[0]} has not come yet.` : [...stops, late].join(" "))
        : bare && v && (v.status === "error" || v.status === "none") ? v.say : `No ${p ? "IMF" : f ? "solar wind plasma" : "solar wind"} within ${REACH / 60} minutes.`;
      say.push(why + drawn); short.push(`for ${lost}`);
    }
    if (old(p) && old(f) && p.t === f.t && p.from === f.from) { say.push(`Solar wind measured ${when(p)}${of(p)}.`); short.push(`solar wind of ${when(p)}`); }
    else {
      if (old(p)) { say.push(`Solar wind plasma measured ${when(p)}${of(p)}.`); short.push(`solar wind plasma of ${when(p)}`); }
      if (old(f)) { say.push(`IMF measured ${when(f)}${of(f)}.`); short.push(`IMF of ${when(f)}`); }
    }
    if (!lost && say.length && late) say.push(late);         // (while the wind is there and fresh, one that is not in yet is not missed)
    if (v && v.status === "ok" && !(lost && late)) {
      if (bad.length && (say.length || bad[0] === "HRO2")) {   // (nor HRO, while HRO2's wind is there and fresh)
        missed = true;
        say.push(bad[0] === "HRO2" && !lost ? "OMNI's HRO2 did not answer: the boundaries are drawn from its HRO." : `OMNI's ${bad[0]} did not answer.`);
      }
      const cut = ended.filter(k => say.length || k === "HRO2" || ended.length === 2);
      if (cut.length) { missed = true; say.push(...cut.map(k => (k === "HRO2" && !say.length ? `OMNI's HRO2 answer stops at ${hm(v.stopped[k])}: the boundaries are drawn from its HRO.` : `OMNI's ${k} answer stops at ${hm(v.stopped[k])}.`))); }
    }
    const brief = lost ? `Assumed ${what}` : old(p) ? `Wind of ${when(p)}` : old(f) ? `IMF of ${when(f)}` : missed ? "Drawn from OMNI's HRO" : "";
    return { line: say.join(" "), brief: brief && `${brief}.`, drawn, short, none: !bare || !v ? "" : wait.length === 2 ? "wait" : v.status === "error" && bad.length === 2 ? "error" : "",
             again: missed || (!!v && !!lost && (bad.length > 0 || ended.length > 0)) };
  }

  const api = { HOLD, REACH, FRESH, DEFAULT, HRO, HRO2, VIEW, NAME, FIELD, PLASMA, INDEX, failed, empty, status, timeOf, value, read, lacks, whole, cutShort, goingOn, reaches, csv, settled, pressure, pressureOf, shue, join, versionOf, winds, forView, verdict, drawn, note, title, words };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.Omni = api;
})(typeof window !== "undefined" ? window : globalThis);

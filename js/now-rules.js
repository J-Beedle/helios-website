/* The rule for the present's Kp (app.html?t=now), without the page: no drawing, no request, no clock of its own.
 * tools/now_rules_check.js tests it in node. The app's Home goes by the same rule (Home/KpNow.swift), so that app and web
 * say the same Kp for the same values.
 */
(function (root) {
  "use strict";
  const MIN = 60e3, H = 3600e3;

  // ── NOAA's Kp at the present ──
  /** NOAA's Kp by its three-hour blocks, the newest last: its own list, and from its 1-minute estimate the block that has just
   *  ended (NOAA lists it some ten minutes later) and the one that runs. K is the range of the field within its three hours, so
   *  the estimate starts again from 0 with every block and mostly grows within it (NOAA also corrects it downward: 5.67 at 18:59,
   *  5.0 at 19:01 on 2026-12-24). A block's estimate is its newest minute, what NOAA says of it last.
   *  blocks: NOAA's list [{ t (its start), k }]; minutes: the estimate [{ t, k }]. The minute that is taken says how old it is,
   *  not the file's newest: of the block that runs one older than 15 minutes says nothing, nor of the ended one a minute more than
   *  ten before its end. A minute more than 5 minutes ahead of the clock is left out. A block NOAA lists before it has ended
   *  counts as the running one where there is no estimate of it.
   *  → [{ t, k, by: "list" | "estimate", running }] */
  function kpBlocks({ blocks = [], minutes = [], now }) {
    const B = 3 * H, run = Math.floor(now / B) * B, mins = minutes.filter(q => q.t <= now + 5 * MIN);
    const out = blocks.filter(b => b.t < run).map(b => ({ t: b.t, k: b.k, by: "list", running: false }));
    const lastOf = (a, b) => mins.reduce((m, q) => (q.t >= a && q.t < b && !(m && q.t < m.t) ? q : m), null);
    const before = lastOf(run - B, run), est = lastOf(run, run + B), listed = blocks.find(b => b.t === run);
    if (before && before.t >= run - 10 * MIN && !out.some(b => b.t === run - B)) out.push({ t: run - B, k: before.k, by: "estimate", running: false });
    if (est && now - est.t <= 15 * MIN) out.push({ t: run, k: est.k, by: "estimate", running: true });
    else if (listed) out.push({ t: run, k: listed.k, by: "list", running: true });
    return out.sort((a, b) => a.t - b.t);
  }
  /** The Kp the page goes by at the present: that of the last full three hours, as in the app's Home, or that of the running
   *  three hours while it is as high. The new block alone would call every storm over at 00, 03, 06 … UTC (seen on 2026-12-24).
   *  → { kp, from, to (the hours it stands for), so: whether those still run, by: "list", or "estimate" for hours that have ended
   *  and that NOAA has not listed yet }, or null where the last value ended more than four hours ago. */
  function kpNow(q) {
    const list = kpBlocks(q), last = list[list.length - 1], run = last && last.running ? last : null, full = list.filter(b => !b.running && b.t + 3 * H >= q.now - 4 * H).pop();
    if (run && !(full && full.k > run.k)) return { kp: run.k, from: run.t, to: q.now, so: true, by: run.by };
    return full ? { kp: full.k, from: full.t, to: full.t + 3 * H, so: false, by: full.by } : null;
  }

  const api = { kpBlocks, kpNow };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.NowRules = api;
})(typeof window !== "undefined" ? window : globalThis);

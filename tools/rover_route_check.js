#!/usr/bin/env node
/* Checks how the Mars view asks for a rover's route, keeps it and tells about it (js/mars.js TR, with hso-live.js's json and
   the lines of hsoview.js and hso.js that write the marker, the card and the window). Both scripts run whole, in an app of
   their own for each case, with a clock, a network and a Cache Storage made here: no request leaves this computer.
   Run: node tools/rover_route_check.js */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8"), SRC = { mars: read("js/mars.js"), omni: read("js/omni.js"), live: read("js/hso-live.js"), view: read("js/hsoview.js"), win: read("js/hso.js") };
let n = 0, bad = 0;
const same = (what, got, want) => { n++; const pass = JSON.stringify(got) === JSON.stringify(want); if (!pass) bad++; console.log(`${pass ? "ok  " : "FAIL"} ${what}${pass ? "" : `: ${JSON.stringify(got)} (expected ${JSON.stringify(want)})`}`); };
// the page's own lines
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error(`not found: ${a.trim().slice(0, 60)}`); return s.slice(i, j); };
const MARK = new Function("sc", "hidden", "open", `${cut(SRC.view, "      const marks = [];\n", "      if (sc.mro) {")} return marks;`), CARD = new Function("sc", `let mv = ""; ${cut(SRC.view, "      // a rover whose route", "      if (marsFailed)")} return mv;`);
const HEAD = new Function("M", "kind", "cur", "l1s", "l2", "setFacts", `const rover = true; ${cut(SRC.win, "    function header() {", "    function chips() {")} header();`);
// a Mars window's own lines, from what it asks for to its closing: { onTime(), press() (its ↻), close(), tips() (the tooltips of its name and of ↻) }
const MW = SRC.win.slice(SRC.win.indexOf("  function MarsWindow(host, kind) {"));
const WINDOW = new Function("M", "SRC", "kind", "cur", "el", "document", "$", `const rover = true, pinned = null, view = () => null, owner = {}, utcDay = null, W = {}, st = { gen: 0 }, followEl = {}, near = { disconnect() {} }, sized = near, idEl = $(), draw = () => { if (!dead) tips(); };
  let dead = false, resting = 0, lastStrip, lastFrame;
  ${cut(MW, "    const idTip = rover ?", "    if (rover) { l1b")}${cut(MW, "    /** What the window asks for at the moment", '        if (kind === "curiosity" && (st.wxState')} } }
  function tips() { ${cut(MW, "      if (rover) { const t = M.route(kind,", "      const fb = frameBody();")} }
  ${cut(MW, "    const onTable = ", "    const sized = ")}${cut(MW, "    W.onTime = ", "    load();\n    return W;")} load();
  return { onTime: W.onTime, press: W.reload, close: W.destroy, tips: () => [idEl.title, reEl.title] };`);
// the globe's own line: it hears of a change, and asks for what it shows
const GLOBE = new Function("MV", "o", "ms", "shows", cut(SRC.view, "      if (o.marsJson) MV.loadTraverses(", "\n"));
const P = "perseverance", C = "curiosity", MIN = 60e3, DAY = 864e5, NOON = Date.parse("2026-12-25T12:00:00Z");

/** An app: { M, ask(key, again), net: { key: answer }, asked, tick(ms), look(key, sol), … }. An answer: { status, rows or raw, wait (ms) }, an Error, or a
 *  function of the request's number. recent: the page shows the present (nothing is kept in the browser). */
function app({ store = new Map(), recent = false, now = NOON, small = true, noStore = false } = {}) {
  let clock = now, id = 0;
  const timers = new Map(), asked = [], net = {}, seen = [];
  class Clock extends Date { constructor(...a) { a.length ? super(...a) : super(clock); } static now() { return clock; } }
  const ctx = vm.createContext({ Date: Clock, URL, URLSearchParams, TextEncoder, TextDecoder, Response, AbortController, AbortSignal, DOMException, CustomEvent: class {}, console: { warn() {}, log: console.log },
    location: { search: recent ? "?t=2026-12-25T12:00Z" : "?t=2022-03-10T12:00Z" }, document: { body: null, hidden: false }, requestIdleCallback() {}, dispatchEvent() {},
    setTimeout: (f, ms = 0) => { timers.set(++id, { f, at: clock + ms }); return id; }, clearTimeout: (i) => timers.delete(i),
    caches: noStore ? undefined : { open: async () => ({ match: async (u) => { const x = store.get(u); return x && x.clone(); }, put: async (u, x) => { store.set(u, x.clone()); }, keys: async () => [...store.keys()], delete: async (u) => store.delete(u) }) },
    fetch: async (u, o = {}) => {
      if (/config\.json$/.test(u)) return new Response("{}");
      const k = [P, C].find(k => ctx.Mars.ROVERS[k].traverse === u);
      if (!k) throw new Error(`asked for ${u}`);
      asked.push({ k, t: clock - now, cache: o.cache });
      const a = typeof net[k] === "function" ? net[k](asked.filter(x => x.k === k).length) : net[k];
      if (a && a.wait) await new Promise((res, rej) => { ctx.setTimeout(res, a.wait); if (o.signal) o.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))); });
      if (!a || a instanceof Error) throw a || new TypeError("Failed to fetch");
      return new Response(a.raw ?? JSON.stringify({ features: a.rows }), { status: a.status || 200 });
    } });
  ctx.window = ctx; ctx.addEventListener = () => {};
  for (const js of [SRC.mars, SRC.omni, SRC.live]) vm.runInContext(js, ctx);
  const M = ctx.Mars;
  if (small) for (const k of [P, C]) M.ROVERS[k].known = { first: k === P ? 13 : 3, last: 30, n: 3, read: "2026-12-25" };   // what the small routes here have
  M.onChange(() => seen.push(clock - now));
  const flush = async () => { for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r)); };
  /** Time passes: every timer in its turn, and what follows from it. */
  const tick = async (ms) => { const end = clock + ms; await flush(); for (;;) { const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) break; timers.delete(next[0]); clock = Math.max(clock, next[1].at); next[1].f(); await flush(); } clock = end; };
  const ask = (k, again = false) => M.loadTraverses(ctx.HSO_SOURCE.json, { keys: [k], again });
  /** What the reader sees on a sol: { mark, card, win: the texts; sol: where the rover is drawn from, lat }. */
  const look = (k, s) => {
    const R = M.ROVERS[k], ms = R.landing + Math.round(s * 88775244), sc = M.scene(ms), all = sc.rovers; sc.rovers = all.filter(r => r.key === k);
    const l1 = {}; let win = ""; HEAD(M, k, () => ms, l1, {}, (_, f) => { win = f.filter(Boolean).join(" · "); });
    return { mark: MARK(sc, () => false, () => null)[0].title.split(` · sol ${s} · `)[1].replace(/ · open the raw images of sol \d+$/, ""), card: CARD(sc).replace(/<\/p>/g, "|").replace(/<[^>]*>/g, "").replace(/\|$/, ""), win, wp: sc.rovers[0].wp, tip: M.route(k, "Its") };
  };
  const json = ctx.HSO_SOURCE.json, noon = Date.UTC(2022, 2, 10, 12);
  /** The globe at a moment with these rovers on; k's window ({ el, document } as it sees them, at.ms: the view's moment). */
  const globe = (keys, ms = noon) => { const show = () => GLOBE(M, { marsJson: json }, ms, (k) => keys.includes(k)); M.onChange(show); show(); };
  const win = (k) => { const el = { hidden: false }, doc = { hidden: false }, at = { ms: noon }, W = WINDOW(M, { json }, k, () => at.ms, el, doc, () => ({ title: "Ask mars.nasa.gov again" })); return { ...W, el, doc, at }; };
  return { M, ask, net, asked, seen, store, tick, look, flush, ctx, now: () => clock, globe, win };
}
const row = (k, sol, i, lat = 0) => ({ properties: { sol, lat: (k === P ? 18.44 : -4.59) + i / 100 + lat, lon: (k === P ? 77.45 : 137.44) + i / 100, dist_total_m: 1000 * i } });
const F = (k) => { const a = row(k, k === P ? 13 : 3, 0), b = row(k, 20, 1), c = row(k, 30, 2), d = row(k, 40, 3), no = { properties: { sol: 40, lat: 99, lon: 0 } };
  return { good: { rows: [c, a, b] }, twice: { rows: [c, a, b, row(k, 20, 1.5)] }, full: { rows: [c, b, d, a] }, short: { rows: [a, b] }, late: { rows: [c, d] }, hole: { rows: [a, c] }, gap: { rows: [a, c, d] }, empty: { rows: [] }, useless: { rows: [no, null, {}] }, mixed: { rows: [a, b, c, no] }, moved: { rows: [a, b, row(k, 30, 7)] }, part: { rows: [a, b, c, d], status: 206 }, busy: { status: 503, raw: "" }, html: { raw: "<!doctype html><p>Sorry" }, odd: { raw: "{}" } }; };
const N = { [P]: "Perseverance", [C]: "Curiosity" }, ONE = "The one fetched on 2026-12-25 at 12:00 UTC is shown.";

(async () => {
  for (const k of [P, C]) {
    const G = F(k), O = k === P ? C : P, first = k === P ? 13 : 3, name = N[k];
    { // a healthy route: no word on the card, the localized sol where it is another one, the end of the file, the landing site before its first position
      const A = app(); A.net[k] = G.good; A.ask(k);
      same(`${name}: while its route is on its way`, [A.look(k, 24).card, A.look(k, 24).mark.split(", ")[1], A.look(k, 24).win], [`Loading ${name}'s route. Until then it is drawn at its landing site.`, "its landing site (its route is loading)", "Loading its route…"]);
      await A.tick(0);
      const at = [first - 1, 20, 24, 30, 31, 300].map(s => A.look(k, s));
      same(`${name}: a healthy route adds nothing to the card`, at.map(x => x.card).join(""), "");
      same(`${name}: the marker says the localized sol where it is another, and where the file ends`, at.map(x => x.mark.replace(/^[^,·]*(, | · )?/, "")), ["its landing site", "", "last localized on sol 20", "", "last localized on sol 30 · the route file ends on sol 30", "last localized on sol 30 · the route file ends on sol 30"]);
      same(`${name}: the window says the same`, at.map(x => x.win.split(" · ").slice(1).join(" · ")), ["landing site", "1.00 km driven · localized sol 20", "1.00 km driven · last localized on sol 20", "2.00 km driven · localized sol 30", "2.00 km driven · last localized on sol 30 · the route file ends on sol 30", "2.00 km driven · last localized on sol 30 · the route file ends on sol 30"]);
      same(`${name}: the window's tooltip gives the reach and the time`, A.M.route(k).about, `The route has 3 positions, from sol ${first} to sol 30. It was fetched on 2026-12-25 at 12:00 UTC.`);
      same(`${name}: the server is asked whether the browser's copy holds`, A.asked.map(x => x.cache), ["no-cache"]);
      await A.tick(10 * MIN); A.ask(k); await A.tick(0);
      same(`${name}: a healthy route is not asked for again within the day`, A.asked.length, 1);
      A.net[k] = G.moved; A.ask(k, true); await A.tick(0);
      same(`${name}: ↻ on a healthy route asks the server whether the browser's copy holds, too`, A.asked.map(x => x.cache), ["no-cache", "no-cache"]);
      same(`${name}: corrected positions of the same sols are taken`, [A.look(k, 30).wp.dist, A.M.traverseState(k), A.look(k, 30).card], [7000, "good", ""]);
    }
    // a route that is held, and a worse answer to ↻ at 12:05: the held one stays on every sol, and what came is said
    for (const [what, came, says, short] of [["fails", "busy", "could not be loaded again (HTTP 503)", "HTTP 503"], ["comes as a web page", "html", "could not be loaded again (unusable answer)", "unusable answer"], ["comes without a list", "odd", "could not be loaded again (unusable answer)", "unusable answer"],
      ["gets no answer", null, "could not be loaded again (no answer)", "no answer"], ["comes empty", "empty", "came without positions", "no positions"], ["comes with unusable rows only", "useless", "came without usable positions", "no usable positions"], ["comes shorter", "short", "came incomplete", "incomplete"],
      ["comes without its start", "late", "came incomplete", "incomplete"], ["comes with a hole", "hole", "came incomplete", "incomplete"], ["reaches farther, with a hole", "gap", "new route file lacks a sol that the page has", "a sol missing"], ["comes with fewer positions of the same sols", "good", "came incomplete", "incomplete"], ["comes as HTTP 206", "part", "came incomplete", "incomplete"]]) {
      const A = app(), had = came === "good" ? G.twice : G.good; A.net[k] = had; A.ask(k); await A.tick(0);
      const kept = [...A.store.values()].length, was = [first, 20, 24, 30, 37].map(s => A.look(k, s).wp);
      await A.tick(5 * MIN); A.net[k] = came ? G[came] : null; A.ask(k, true); await A.tick(12e3);
      const now = [first, 20, 24, 30, 37].map(s => A.look(k, s));
      same(`${name}'s next route ${what}: the held one stays`, now.map(x => x.wp), was);
      same(`${name}'s next route ${what}: the card, on every sol`, [...new Set(now.map(x => x.card))], [`${name}'s ${came === "gap" ? "" : "route "}${says}. ${ONE}`]);
      same(`${name}'s next route ${what}: the window's line`, now[3].win.split(" · ").slice(2), ["localized sol 30", "route fetched 2026-12-25 12:00 UTC", `not renewed (${short})`]);
      same(`${name}'s next route ${what}: no word of a landing site`, now.some(x => /landing/.test(x.mark + x.win + x.card)), false);
      same(`${name}'s next route ${what}: the browser keeps the good one`, [kept, [...A.store.values()].length, (await [...A.store.values()][0].clone().json()).features.length], [1, 1, had.rows.length]);
      // … it is asked for again by itself after a minute, past both caches, and a good one clears the words
      A.globe([k]); A.net[k] = G.full; const asked = A.asked.length;
      await A.tick(MIN + 1000);
      same(`${name}'s next route ${what}, then comes whole: asked once more, taken, no word left`, [A.asked.length - asked, A.asked.at(-1).cache, A.look(k, 40).wp.sol, A.look(k, 40).card, A.look(k, 40).win.split(" · ").length], [1, "reload", 40, "", 3]);
    }
    { // nothing is held: the landing site, with the reason; one line for each rover with a problem
      const A = app(); A.net[k] = G.busy; A.net[O] = F(O).empty; A.ask(k); A.ask(O); await A.tick(12e3);
      same(`${name}: a first route that fails`, [A.look(k, 24).card, A.look(k, 24).mark.replace(/^[^,]*, /, ""), A.look(k, 24).win], [`${name}'s route could not be loaded (HTTP 503). It is drawn at its landing site.`, "its landing site (its route could not be loaded)", "Its route could not be loaded (HTTP 503)"]);
      same(`${N[O]}: a first route without positions, at the same time`, [A.look(O, 24).card, A.look(O, 24).win], [`${N[O]}'s route file has no positions. It is drawn at its landing site.`, "Its route file has no positions"]);
      same("both: each in its own line", CARD(A.M.scene(Date.UTC(2022, 2, 10, 12))).split("</p>").length - 1, 2);
      A.net[O] = F(O).useless; A.ask(O, true); await A.tick(0);
      same(`${N[O]}: a first route with unusable rows only`, A.look(O, 24).card, `${N[O]}'s route file has no usable positions. It is drawn at its landing site.`);
    }
    { // a first route that is less than NASA's file had when this version was made: used, and said; a part that starts late claims no landing site
      const A = app(); A.net[k] = G.short; A.ask(k); await A.tick(0);
      same(`${name}: a first route that is short is used, and the card says so`, [A.look(k, 24).wp.sol, A.look(k, 24).card, A.look(k, 24).win.split(" · ").at(-1), A.store.size], [20, `${name}'s route came incomplete. It now ends on sol 20. It ended on sol 30 before.`, "incomplete route", 0]);
      A.net[k] = { rows: G.short.rows.slice(0, 1) }; A.ask(k, true); await A.tick(0);
      same(`${name}: … then a smaller part: the larger one stays, and is not taken for the one that came`, [A.look(k, 24).wp.sol, A.look(k, 24).card], [20, `${name}'s route came incomplete. The incomplete one fetched on 2026-12-25 at 12:00 UTC is shown.`]);
      A.net[k] = G.busy; A.ask(k, true); await A.tick(12e3);
      same(`${name}: a part is held, then a failure`, A.look(k, 24).card, `${name}'s route could not be loaded again (HTTP 503). The incomplete one fetched on 2026-12-25 at 12:00 UTC is shown.`);
      const B = app(); B.net[k] = G.late; B.ask(k); await B.tick(0);
      same(`${name}: a part that starts late: sol 20 is not called the landing site, sol ${first - 1} is`, [B.look(k, 20).mark.replace(/^[^,]*, /, ""), B.look(k, 20).win.split(" · ").slice(1).join(" · "), B.look(k, first - 1).mark.replace(/^[^,]*, /, "")], ["localized on sol 30 · the route file starts on sol 30", "localized on sol 30 · the route file starts on sol 30 · incomplete route", "its landing site"]);
      B.net[k] = G.full; B.ask(k, true); await B.tick(0);
      same(`${name}: … then the whole one`, [B.look(k, 20).wp.sol, B.look(k, 20).card, B.M.route(k).held.whole], [20, "", true]);
    }
    { // a smaller file that stays on NASA's server: the held route stays for a day; then the file is taken, and the card goes on saying it
      const A = app(); A.net[k] = G.full; A.globe([k]); await A.tick(0);
      await A.tick(5 * MIN); A.net[k] = G.good; A.ask(k, true); await A.tick(0);
      const holds = async (ms) => { await A.tick(ms); const x = A.look(k, 40); return [x.wp.sol, x.card, x.win.split(" · ").slice(3).join(" · ")]; }, kept = [40, `${name}'s route came incomplete. ${ONE}`, "route fetched 2026-12-25 12:00 UTC · not renewed (incomplete)"];
      same(`${name}: a file that ends earlier: a minute later, an hour later and just within the day the held route stays, and it is said`, [await holds(MIN + 1000), await holds(60 * MIN), await holds(DAY - 62 * MIN)], [kept, kept, kept]);
      same(`${name}: … meanwhile it is asked for, at most every 30 minutes in the end`, A.asked.slice(-4).map((x, i, all) => (i ? Math.round((x.t - all[i - 1].t) / MIN) : 30)), [30, 30, 30, 30]);
      const more = `${name}'s route came incomplete. It now ends on sol 30. It ended on sol 40 before.`, line = "the route file ends on sol 30 · incomplete route";
      same(`${name}: … after a day it is taken, and the card says where the route ends and ended`, await holds(40 * MIN), [30, more, line]);
      same(`${name}: … and goes on saying it, asking on`, [await holds(DAY), Date.parse("2026-12-27T12:00Z") - A.M.route(k).held.at < 90 * MIN], [[30, more, line], true]);
      same(`${name}: … the browser keeps the whole one`, (await A.store.values().next().value.clone().json()).features.length, 4);
      A.net[k] = { rows: [...G.good.rows, row(k, 35, 2.5)] }; await A.tick(31 * MIN);
      same(`${name}: … a file that grew, still short of the end it had: taken, and said`, [A.look(k, 40).wp.sol, A.look(k, 40).card], [35, `${name}'s route came incomplete. It now ends on sol 35. It ended on sol 40 before.`]);
      A.net[k] = { rows: [...G.full.rows, row(k, 45, 4)] }; await A.tick(31 * MIN);
      same(`${name}: … and one that reaches it: whole, and no word left`, [A.look(k, 45).wp.sol, A.look(k, 45).card, A.M.traverseState(k), A.look(k, 45).win.split(" · ").length], [45, "", "good", 3]);
      const B = app(); B.net[k] = G.full; B.ask(k); await B.tick(0); B.net[k] = G.good; B.ask(k, true); await B.tick(DAY / 2);
      B.net[k] = G.hole; B.ask(k, true); await B.tick(DAY / 2 + MIN); B.net[k] = G.good; B.ask(k, true); await B.tick(0);
      same(`${name}: another smaller file in between: the day starts again`, [B.look(k, 40).wp.sol, B.M.traverseState(k)], [40, "incomplete"]);
      await B.tick(DAY + MIN); B.net[k] = G.short; B.ask(k, true); await B.tick(0);
      same(`${name}: a day after one smaller file comes another: not taken either`, [B.look(k, 40).wp.sol, B.M.traverseState(k)], [40, "incomplete"]);
      const D = app(); D.net[k] = G.twice; D.ask(k); await D.tick(0); D.net[k] = G.good; D.ask(k, true); await D.tick(DAY); D.ask(k, true); await D.tick(0);
      same(`${name}: a file without some positions of a sol, for a day: taken, and said`, [D.M.route(k).held.n, D.look(k, 30).card], [3, `${name}'s route came incomplete. The part that came is shown.`]);
      const E = app(); E.net[k] = G.full; E.ask(k); await E.tick(0); E.net[k] = { ...G.short, status: 206 };
      for (let i = 0; i < 4; i++) { E.ask(k, true); await E.tick(DAY); }
      same(`${name}: a part (HTTP 206) never replaces a whole one, however long it comes`, [E.look(k, 40).wp.sol, E.M.traverseState(k)], [40, "incomplete"]);
      const X = app(); X.net[k] = G.full; X.ask(k); await X.tick(0); X.net[k] = G.good; X.ask(k, true); await X.tick(MIN); X.net[k] = G.full; X.ask(k, true); await X.tick(DAY); X.net[k] = G.good; X.ask(k, true); await X.tick(0);
      same(`${name}: a smaller file, the whole one, and a day later the smaller one again: its day starts anew`, [X.look(k, 40).wp.sol, X.M.traverseState(k)], [40, "incomplete"]);
      const Y = app(), far = { rows: [...G.gap.rows, row(k, 40, 3.5), row(k, 45, 4), row(k, 50, 5)] }; Y.net[k] = G.full; Y.globe([k]); await Y.tick(0); Y.net[k] = far; Y.ask(k, true); await Y.tick(DAY - MIN);
      const wait = [Y.look(k, 50).wp.sol, Y.look(k, 50).card]; Y.ask(k, true); await Y.tick(2 * MIN);
      same(`${name}: a file that reaches farther but lacks a sol waits the day, too, and is the whole route then`, [wait, Y.look(k, 50).wp.sol, Y.look(k, 50).card, Y.M.traverseState(k), (await Y.store.values().next().value.clone().json()).features.length], [[40, `${name}'s new route file lacks a sol that the page has. ${ONE}`], 50, "", "good", 6]);
      const two = { rows: [far.rows[0], ...[46, 47, 48].map(s => row(k, s, 4.5)), ...far.rows.slice(4)] }, says = () => [Y.look(k, 50).card.split(". ")[0], Y.look(k, 50).win.split(" · ").at(-1)];
      Y.net[k] = two; Y.ask(k, true); await Y.tick(0);
      same(`${name}: … and one that lacks two sols (three positions)`, says(), [`${name}'s new route file lacks 2 sols that the page has`, "not renewed (2 sols missing)"]);
      Y.net[k] = { ...two, status: 206 }; Y.ask(k, true); await Y.tick(0);
      same(`${name}: … as HTTP 206 it is a part of the file, and says nothing about the file`, says(), [`${name}'s route came incomplete`, "not renewed (incomplete)"]);
      const Q = app(); Q.net[k] = G.short; Q.globe([k]); await Q.tick(62 * MIN);
      same(`${name}: a first route shorter than this version knew: an hour later the card still says so`, [Q.asked.length, Q.look(k, 24).card], [7, `${name}'s route came incomplete. It now ends on sol 20. It ended on sol 30 before.`]);
    }
    { // an hour of failure, with the globe and the rover's window: when it is asked for, and how
      const A = app({ recent: true }); A.net[k] = G.busy; A.globe([k]); A.win(k).press(); A.win(k); await A.tick(62 * MIN);
      const mine = A.asked.filter(x => x.k === k).map(x => x.t / 1000);
      same(`${name}: an hour of HTTP 503: four tries at first, then one after 1, 2, 4, 8, 16 and 30 minutes`, mine.map(Math.round), [0, 2, 5, 11, 71, 191, 431, 911, 1871, 3671]);
      same(`${name}: the other rover was not asked for`, A.asked.length, mine.length);
      same(`${name}: past the browser's cache after the first`, [...new Set(A.asked.slice(4).map(x => x.cache))], ["reload"]);
      const B = app({ recent: true }); B.net[k] = G.busy; B.ask(k); await B.tick(62 * MIN);
      same(`${name}: where nothing on screen shows it, it is not asked for again`, B.asked.length, 4);
    }
    { // the window alone (another view is on screen): it asks when the route is due, as the moment moves and on ↻; not while it is away
      const A = app({ recent: true }), late = async (a, ms) => { const was = a.asked.length; await a.tick(ms); return a.asked.length - was; };
      A.net[k] = G.busy; const W = A.win(k); await A.tick(12e3);
      same(`${name}'s window asks as it opens, and again by itself after a minute`, [A.asked.length, await late(A, MIN + 1000)], [4, 1]);
      W.el.hidden = true; same(`${name}'s window in the dock does not ask`, await late(A, 40 * MIN), 0);
      W.el.hidden = false; W.onTime(); same(`${name}'s window asks once it is back`, await late(A, 0), 1);
      W.doc.hidden = true; same(`${name}'s window does not ask while the page is hidden`, await late(A, 40 * MIN), 0);
      W.doc.hidden = false; W.at.ms += 60e3; W.onTime(); same(`${name}'s window asks as the moment moves within the sol, when the route is due`, await late(A, 0), 1);
      W.at.ms += 60e3; W.onTime(); same(`${name}'s window does not ask as the moment moves, when it is not due`, await late(A, 0), 0);
      W.at.ms = A.M.ROVERS[k].landing - 864e5; W.onTime(); same(`${name}'s window asks for no route before the landing`, await late(A, 40 * MIN), 0);
      W.at.ms = Date.UTC(2022, 2, 10, 12); W.onTime(); A.net[k] = G.good; W.press(); await A.tick(12e3);
      same(`${name}'s window: ↻ asks at once`, [A.M.traverseState(k), A.asked.at(-1).cache], ["good", "reload"]);
      same(`${name}'s window: the tooltip of ↻ says what is held and when it was fetched`, W.tips()[1], `Ask mars.nasa.gov again. The route has 3 positions, from sol ${first} to sol 30. ${A.M.route(k).about.split(". ")[1]}`);
      same(`${name}'s window: the tooltip of its name says what the position is`, /^Mission sol .+ Position: the last localization on NASA's MMGIS traverse, or the landing site before the first\.$/.test(W.tips()[0]), true);
      A.net[k] = G.busy; const at = new Date(A.now()).toISOString(); W.press(); await A.tick(12e3);
      same(`${name}'s window: … and what is wrong with it`, W.tips()[1], `Ask mars.nasa.gov again. Its route could not be loaded again (HTTP 503). The one fetched on ${at.slice(0, 10)} at ${new Date(A.M.route(k).held.at).toISOString().slice(11, 16)} UTC is shown. The route has 3 positions, from sol ${first} to sol 30.`);
      W.close(); same(`${name}'s window asks no more once it is closed`, await late(A, 62 * MIN), 0);
      const B = app({ recent: true }); B.net[k] = G.busy; const V = B.win(k); await B.tick(12e3);
      same(`${name}'s window with no route: the tooltip of ↻ has the reason`, V.tips()[1], "Ask mars.nasa.gov again. Its route could not be loaded (HTTP 503). It is drawn at its landing site.");
    }
    { // the globe asks for a rover once it has landed at the moment shown, and only while it is on in View ▸ Missions
      const A = app(); A.net[P] = F(P).good; A.net[C] = F(C).good;
      A.globe([k], A.M.ROVERS[k].landing - 60e3); await A.tick(0); const before = A.asked.length;
      A.globe([], Date.UTC(2022, 2, 10)); await A.tick(0); const off = A.asked.length;
      A.globe([k], A.M.ROVERS[k].landing); await A.tick(0);
      same(`the globe asks for ${name}'s route from its landing on, and only where it is on`, [before, off, A.asked.map(x => x.k)], [0, 0, [k]]);
    }
    { // the reader's own presses do not lengthen the wait
      const A = app({ recent: true }); A.net[k] = G.busy; A.globe([k]); await A.tick(20 * MIN);
      for (let i = 0; i < 4; i++) { A.ask(k, true); await A.tick(12e3); }
      const n0 = A.asked.length; await A.tick(MIN + 1000);
      same(`${name}: after presses of ↻ that failed, asked again by itself after a minute`, A.asked.length - n0, 1);
    }
    { // the listeners hear the start and the end; requests at one time are one
      const A = app({ recent: true }); A.net[k] = { ...G.good, wait: 5000 }; A.ask(k); A.ask(k, true); A.ask(k);
      const start = A.seen.length; await A.tick(4000); A.ask(k, true); const mid = A.seen.length; await A.tick(1500);
      same(`${name}: listeners hear the start and the end of a request, and three askers make one`, [start, mid, A.seen.length, A.asked.length], [1, 1, 2, 1]);
      A.net[k] = { ...G.full, wait: 5000 }; A.ask(k, true); await A.tick(1000);
      same(`${name}: while a held route is renewed, it is shown and nothing is said`, [A.M.traverseState(k), A.look(k, 30).wp.sol, A.look(k, 30).card, A.look(k, 30).win.split(" · ").length], ["loading", 30, "", 3]);
      await A.tick(5000);
      await A.tick(DAY - 7000); A.ask(k); await A.tick(0); const early = A.asked.length; await A.tick(8000); A.ask(k); await A.tick(0);
      same(`${name}: a route that is a day old is asked for again when it is needed`, [early, A.asked.length], [2, 3]);
    }
    { // one rover fails and the other is renewed, then the first recovers: each by itself
      const A = app(); A.net[k] = G.good; A.net[O] = F(O).good; A.ask(k); A.ask(O); await A.tick(0);
      A.net[k] = G.busy; A.net[O] = F(O).full; A.ask(k, true); A.ask(O, true); await A.tick(12e3);
      same(`${name} fails while ${N[O]} is renewed`, [A.look(k, 40).wp.sol, A.look(k, 40).card, A.look(O, 40).wp.sol, A.look(O, 40).card], [30, `${name}'s route could not be loaded again (HTTP 503). ${ONE}`, 40, ""]);
      const other = A.asked.filter(x => x.k === O).length; A.globe([k, O]); A.net[k] = G.full; await A.tick(MIN + 1000);
      same(`${name} recovers, ${N[O]} is not touched`, [A.look(k, 40).wp.sol, A.look(k, 40).card, A.asked.filter(x => x.k === O).length - other], [40, "", 0]);
    }
    { // the browser's own copy: its age stays its own, and it repairs nothing
      const store = new Map(), A = app({ store }); A.net[k] = G.good; A.ask(k); await A.tick(0);
      const B = app({ store, now: NOON + 3600e3 }); B.net[k] = G.full; B.ask(k); await B.tick(0);
      same(`${name}: a copy an hour old is used, with its own age, and nothing is asked`, [B.asked.length, B.M.route(k).held.from, B.M.route(k).about.split(". ")[1], B.look(k, 30).card], [0, "copy", "It was fetched on 2026-12-25 at 12:00 UTC and kept in this browser.", ""]);
      const D = app({ store, now: NOON + 2 * DAY }); D.net[k] = { ...G.full, wait: 3000 }; D.ask(k); await D.tick(1000);
      same(`${name}: a copy two days old is shown at once while NASA is asked`, [D.asked.length, D.look(k, 40).wp.sol, D.look(k, 40).card, D.M.traverseState(k)], [1, 30, "", "loading"]);
      await D.tick(3000);
      same(`${name}: … and the new file takes its place, in the browser too`, [D.look(k, 40).wp.sol, D.M.route(k).held.from, (await store.values().next().value.clone().json()).features.length], [40, "net", 4]);
      const E = app({ store, now: NOON + 4 * DAY }); E.net[k] = G.busy; E.ask(k); await E.tick(12e3);
      same(`${name}: … or NASA fails: the copy stays, with its date`, E.look(k, 40).card, `${name}'s route could not be loaded again (HTTP 503). The one fetched on 2026-12-27 at 12:00 UTC is shown.`);
      E.globe([k]); await E.tick(MIN + 1000);
      same(`${name}: … and the copy does not count as the repair`, [E.M.traverseState(k), E.asked.length], ["failed", 5]);
      // a copy that reaches past what this version knew (NASA's file has grown since), then a file that has only that
      const grew = async (rows) => { const kept = new Map(), V = app({ store: kept, now: NOON - 2 * DAY }); V.net[k] = rows; V.ask(k); await V.tick(0); const X = app({ store: kept }); X.net[k] = G.good; X.globe([k]); await X.tick(0); return X; };
      const X = await grew(G.full), size = async (a) => (await a.store.values().next().value.clone().json()).features.length, words = `${name}'s route came incomplete. The one fetched on 2026-12-23 at 12:00 UTC is shown.`;
      same(`${name}: a copy two days old reaches farther than this version knew, and NASA's file only as far: the copy stays, and it is said`, [X.look(k, 40).wp.sol, X.look(k, 40).card], [40, words]);
      await X.tick(DAY + 70 * MIN);
      same(`${name}: … a day later the file is taken, and the card goes on saying where the route ended`, [X.look(k, 40).wp.sol, X.look(k, 40).card, X.M.traverseState(k), await size(X)], [30, `${name}'s route came incomplete. It now ends on sol 30. It ended on sol 40 before.`, "incomplete", 4]);
      const U = await grew(G.twice);
      same(`${name}: … a copy with more positions of the same sols stays as well`, [U.M.route(k).held.n, U.look(k, 30).card, await size(U)], [4, words, 4]);
      // a short copy an older version of the page kept
      const old = new Map([[A.M.ROVERS[k].traverse, new Response(JSON.stringify({ features: G.short.rows }), { headers: { "x-kept": String(NOON - 3600e3) } })]]);
      const Q = app({ store: old }); Q.net[k] = G.good; Q.ask(k); await Q.tick(0);
      same(`${name}: a short copy from before is not enough: NASA is asked at once`, [Q.asked.length, Q.look(k, 30).wp.sol, Q.look(k, 30).card], [1, 30, ""]);
      const Z = app({ noStore: true }); Z.net[k] = G.good; Z.ask(k); await Z.tick(0);
      same(`${name}: a browser that keeps nothing`, [Z.asked.length, Z.look(k, 30).card], [1, ""]);
    }
    { // who asks: the page past its own kept copy only after trouble, the reader's ↻ always
      const says = [], B = app({ recent: true }), F2 = (u, l, o) => { says.push(o.again); return Promise.reject(new Error("HTTP 503")); };
      B.M.loadTraverses(F2, { keys: [k] }); await B.tick(0); B.M.onChange(() => B.M.loadTraverses(F2, { keys: [k] })); await B.tick(MIN + 1000); B.M.loadTraverses(F2, { keys: [k], again: true }); await B.tick(0);
      same(`${name}: the first request, the repeat after a minute, ↻: past the kept copy`, says, [false, true, true]);
    }
    { // a kept copy that is no answer, asked for by one who does not judge it (the image lists): thrown away, and what came instead is what is read
      const A0 = app();
      const url = A0.M.ROVERS[k].traverse, store = new Map([[url, new Response('{"features":[]}', { headers: { "x-kept": String(NOON - 3600e3) } })]]), A = app({ store }); A.net[k] = G.good;
      let got = null; A.ctx.HSO_SOURCE.json(url, "", { worth: (d) => d.features.length > 0 }).then((d) => { got = d.features.length; }); await A.tick(0);
      same(`${name}: an empty answer kept from before is asked for again, and the new one is read`, [A.asked.length, got], [1, 3]);
    }
    { // a file with some unusable rows: taken, and the tooltip says how many
      const A = app(); A.net[k] = G.mixed; A.ask(k); await A.tick(0);
      same(`${name}: a row without a usable position is counted in the tooltip`, [A.look(k, 30).card, A.M.route(k).about.split(" UTC. ")[1]], ["", "1 row of the file has no usable position."]);
    }
  }
  same("the help text says what the page does with a smaller route, now and after a day in an open page", read("app.html").includes("When NASA's site does not answer, or sends less of a traverse than the page has, the page keeps the one it has, and the card says so. If the page stays open and the smaller one is still the same a day later, the page draws it, and the card still says so."), true);
  { // before a landing there is no rover, no route and no words; and the real files' reach
    const A = app({ small: false }), sc = A.M.scene(Date.UTC(2010, 0, 1));
    same("before both landings: no rover and no word", [sc.rovers.length, CARD(sc)], [0, ""]);
    same("what NASA's files had on 2026-12-25", [A.M.ROVERS[P].known, A.M.ROVERS[C].known], [{ first: 13, last: 2072, n: 712, read: "2026-12-25" }, { first: 3, last: 5109, n: 1400, read: "2026-12-25" }]);
    const long = { rows: Array.from({ length: 712 }, (_, i) => row(P, i < 710 ? 13 + i : 1361 + i, 0)) }, less = { rows: long.rows.slice(0, 711).concat(row(P, 2071, 0)) };
    A.net[P] = less; A.ask(P); await A.tick(0); const one = A.M.traverseState(P); A.net[P] = long; A.ask(P, true); await A.tick(0);
    same("a first route one sol short of that is incomplete, one that reaches it is whole", [one, A.M.traverseState(P)], ["incomplete", "good"]);
  }
  console.log(bad ? `${bad} of ${n} FAILED` : `all ${n} passed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

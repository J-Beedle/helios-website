/* Where the line from a place's mark to its card ends, and where a card may stand (js/now-seat.js); the signs of the weather and what is drawn over the sky (js/now-weather.js). Nothing is asked, no browser.
 *   node tools/now_seat_check.js
 */
"use strict";
const path = require("path"), js = (f) => require(path.join(__dirname, "../js", f)), S = js("now-seat.js"), X = js("now-weather.js"), C = js("now-clouds.js");
let bad = 0, n = 0;
const ok = (name, yes, got = "") => { n++; if (!yes) bad++; console.log(`${yes ? "ok " : "NOT"}  ${name}${yes || got === "" ? "" : `  (${got})`}`); }, near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

// ── the line ──
{ const box = [100, 100, 200, 300], at = (x, y) => (S.nearest(box, [x, y]) || ["in"]).join();
  ok("it meets the nearest point of the card's edge: beside, above, at a corner", at(20, 250) === "100,250" && at(400, 250) === "300,250" && at(150, 20) === "150,100" && at(20, 20) === "100,100" && at(500, 900) === "300,400", [at(20, 250), at(400, 250), at(150, 20), at(20, 20)].join(" "));
  ok("a mark under the card has no line", at(150, 150) === "in"); }
{ const e = [500, 400], r = 300, front = S.end([600, 350, 0.8], e, r); ok("in sight: it ends at the mark's head, in full", front.seen && near(front.at[0], 600) && near(front.at[1], 350 - S.HEAD) && front.alpha === 1);
  let on = true, falls = true, last = 1; for (let z = 0; z >= -1; z -= 0.05) { const k = Math.sqrt(1 - z * z), v = S.end([500 + 300 * k * 0.6, 400 - 300 * k * 0.8, z], e, r); on = on && !v.seen && near(Math.hypot(v.at[0] - 500, v.at[1] - 400), r, 1e-6) && near(v.at[0], 680, 1e-6); falls = falls && v.alpha <= last; last = v.alpha; }
  ok("behind the Earth: it ends at the limb, on the place's side", on); ok("and fades the farther the place turns away, to nothing", falls && last === 0, last); ok("a place right behind the middle breaks nothing", S.end([500, 400, -1], e, r).at.every(isFinite)); }

// ── the window ──
{ const W = 1000, H = 700, all = [[-500, -500], [5000, 5000], [300, 200], [990, 0]].map(p => S.inside(p, 268, 340, W, H)); ok("a card stays in the window, wherever it is dragged", all.every(([x, y]) => x >= 0 && y >= 0 && x + 268 <= W && y + 340 <= H) && all[2].join() === "300,200", JSON.stringify(all));
  ok("one that is taller than the window keeps its top, with its Close button, in it", S.inside([10, 400], 268, 900, W, H)[1] >= 0 && S.inside([10, 400], 268, 900, W, H)[1] < 20); }

// ── the signs ──
{ const kinds = ["clear", "partly", "high", "cloudy", "fog", "rain", "snow"]; ok("a sign for every weather that js/now-clouds.js can tell", kinds.every(k => X.svg(k).startsWith("<svg")) && new Set(kinds.map(k => X.svg(k))).size === 7);
  ok("the Sun by day, the Moon by night", ["clear", "partly", "high"].every(k => X.svg(k, true) !== X.svg(k, false)) && X.svg("cloudy", true) === X.svg("cloudy", false)); ok("no sign for what is not known", X.svg(null) === "" && X.svg("x") === "");
  ok("what falls comes before the cloud", X.signOf({ kind: "cloudy", falls: "snow" }) === "snow" && X.signOf({ kind: "fog", falls: null }) === "fog");
  const h = X.row({ cells: [{ sign: "clear", day: false, label: "now", title: "a \"b\" <c>" }, { sign: "snow", day: false, label: "20", title: "" }], best: { from: 0.5, to: 2, title: "x" } }); ok("the row: a sign and an hour each, the line under the best ones, and no markup from words", (h.match(/<li/g) || []).length === 2 && /left:25\.0%;width:75\.0%/.test(h) && !/<c>/.test(h), h.slice(0, 200)); }

// ── what is drawn over the sky ──
{ const T = Date.UTC(2026, 11, 28, 3), H = 36e5, t = [...Array(48).keys()].map(i => T / 1000 - 12 * 3600 + i * 3600), all = (v) => t.map(() => v), F = (o = {}) => C.read({ hourly_units: { time: "unixtime", cloud_cover: "%", cloud_cover_low: "%", cloud_cover_mid: "%", cloud_cover_high: "%", weather_code: "wmo code", temperature_2m: "°C", precipitation: "mm" },
    hourly: { time: t, cloud_cover: all(o.all ?? 80), cloud_cover_low: all(o.low ?? 80), cloud_cover_mid: all(0), cloud_cover_high: all(o.high ?? 30), weather_code: all(o.code ?? 3), temperature_2m: all(-5), precipitation: all(o.mm ?? 0) } });
  const f = X.sky(F(), null, "", T), s = X.sky(F({ code: 73, mm: 0.8 }), null, "", T); ok("the forecast's cloud at the time shown", f.from === "forecast" && near(f.near, 0.8, 0.01) && near(f.high, 0.3, 0.01) && !f.falls && !f.fog, JSON.stringify(f)); ok("and its snow", s.falls === "snow" && s.mm > 0, JSON.stringify(s));
  ok("and its fog", X.sky(F({ code: 45 }), null, "", T).fog === true);
  const r = X.sky(F({ low: 100, all: 100 }), { state: "clear", falls: null, limit: "" }, "clear", T); ok("an airport's report comes before it", r.from === "report" && r.near === 0 && r.high === 0, JSON.stringify(r)); ok("high cloud that its station does not see is the forecast's", near(X.sky(F(), { state: "sct", limit: "sees no higher" }, "partly", T).high, 0.3, 0.01));
  ok("nothing is drawn where nobody has said", X.sky(null, null, "", T) === null && X.sky(F(), null, "", T + 900 * H) === null); }
console.log(bad ? `${bad} of ${n} NOT met` : `all ${n} met`); process.exitCode = bad ? 1 : 0;

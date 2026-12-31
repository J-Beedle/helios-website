/* The cloud forecast for a place at the present (js/now-clouds.js) and its words (js/now-words.js, clouds and place): what is sent, how often, how an answer is
 * read, what is said of it, and what a failure does. Made-up answers of Open-Meteo's shape; nothing is asked. node tools/now_clouds_check.js
 */
"use strict";
const path = require("path"), js = (f) => require(path.join(__dirname, "../js", f)), C = js("now-clouds.js"), W = js("now-words.js"), A = js("aurora-now.js");
let bad = 0, n = 0;
const ok = (name, yes, got = "") => { n++; if (!yes) bad++; console.log(`${yes ? "ok " : "NOT"}  ${name}${got === "" ? "" : `  (${got})`}`); }, is = (v, want, name) => ok(name, v === want, v === want ? "" : `"${v}", wanted "${want}"`);
const H = 36e5, NOW = Date.UTC(2026, 11, 28, 3, 10), clock = () => "";
const answer = (f, from = NOW - 27 * H, hours = 120) => { const t0 = Math.floor(from / H) * H, t = [...Array(hours).keys()].map(i => t0 + i * H), c = t.map(x => f((x - NOW) / H));
  return { hourly_units: { time: "unixtime", cloud_cover: "%", cloud_cover_low: "%", cloud_cover_mid: "%", cloud_cover_high: "%" }, hourly: { time: t.map(x => x / 1000), cloud_cover: c.map(x => Math.max(...x)), cloud_cover_low: c.map(x => x[0]), cloud_cover_mid: c.map(x => x[1]), cloud_cover_high: c.map(x => x[2]) } }; };
const CLEAR = [3, 0, 5], CLOUD = [95, 40, 20], HIGH = [4, 5, 90], PART = [45, 10, 10];

// ── what is sent ──
{ const p = C.rounded(51.0447, -114.0719), u = new URL(C.address(p));
  ok("a place is rounded to a quarter of a degree", p.lat === 51 && p.lon === -114); is(u.origin + u.pathname, "https://api.open-meteo.com/v1/forecast", "the address");
  is(u.searchParams.get("latitude") + " " + u.searchParams.get("longitude"), "51 -114", "the request holds the rounded place alone"); ok("and nothing of the exact one", !/51\.0|0447|0719/.test(u.search));
  let off = 0; for (let i = 0; i < 4000; i++) { const la = 90 - i * 0.045, lo = i * 0.31 - 500, r = C.rounded(la, lo); off = Math.max(off, A.km(la, ((lo % 360) + 540) % 360 - 180, r.lat, r.lon)); if (r.lat % 0.25 || r.lon % 0.25 || Math.abs(r.lat) > 90 || r.lon <= -180 || r.lon > 180 || Object.is(r.lat, -0) || Object.is(r.lon, -0)) off = NaN; }
  ok("everywhere on Earth, at most 20 km from the place", off < 20, `${off.toFixed(1)} km`); }

// ── how an answer is read ──
{ const kind = (c) => C.read(answer(() => c))[0].kind;
  is([CLEAR, CLOUD, HIGH, PART, [0, 0, 0], [100, 100, 100], [0, 100, 0], [0, 0, 100]].map(kind).join(), "clear,cloudy,high,partly,clear,cloudy,cloudy,high", "clear, cloudy, high and partly");
  const no = (v) => { try { C.read(v); return false; } catch (e) { return true; } }, a = answer(() => CLEAR);
  ok("what is not a forecast is refused", [null, {}, { error: true, reason: "x" }, { ...a, hourly_units: { ...a.hourly_units, time: "iso8601" } }, { ...a, hourly: { ...a.hourly, cloud_cover_low: [1] } }, { ...a, hourly: { ...a.hourly, time: [] } }].every(no));
  const holes = answer(() => CLEAR); for (const k of ["cloud_cover", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high"]) holes.hourly[k][5] = null; holes.hourly.cloud_cover_high[7] = 180;
  ok("an hour without a number is left out, and no other", C.read(holes).length === 119, C.read(holes).length);
  const F = C.read(a); ok("the hour nearest a time", C.at(F, NOW).t === Date.UTC(2026, 11, 28, 3) && C.at(F, NOW + 500 * H) === null); }

// ── the sentence ──
const night = { from: NOW, to: NOW + 9 * H, now: true, all: false }, sky = (f) => ({ state: "ready", hours: C.read(answer(f)), read: NOW, sent: { lat: 51, lon: -114 } }), say = (f, o = {}) => W.clouds(sky(f), { t: NOW, now: NOW, night, clock, ...o });
const plain = (s) => s.replace(/\u00a0/g, " ");
is(say(() => CLOUD).say, "Forecast cloudy until it gets light.", "cloudy all night"); is(say(() => CLEAR).say, "Forecast clear until it gets light.", "clear all night"); is(say(() => PART).say, "Forecast partly cloudy until it gets light.", "partly");
is(say(() => HIGH).say, "Forecast high cloud until it gets light, with little below it. Bright aurora can show through.", "high cloud is told apart");
is(plain(say((h) => (h < 4.5 ? CLOUD : CLEAR)).say), "Forecast cloudy until about 08:00 UTC, then clearing.", "it clears");
is(plain(say((h) => (h < 4.5 ? CLEAR : CLOUD)).say), "Forecast clear until about 08:00 UTC, then cloudy.", "it closes in");
{ const long = { from: NOW, to: NOW + 14 * H, now: true, all: false }, turns = (...k) => plain(say((h) => k[Math.max(0, Math.min(k.length - 1, Math.floor((h + 0.2) / 3.5)))], { night: long }).say);
  is(turns(CLOUD, PART, CLOUD, CLEAR), "Forecast changeable, clearest from about 14:00 UTC.", "four changes: changeable, with the clearest hours"); is(turns(CLEAR, CLOUD, PART, CLOUD), "Forecast changeable, clearest until about 07:00 UTC.", "the clearest hours have begun"); is(turns(CLOUD, HIGH, CLOUD, HIGH), "Forecast changeable, with only high cloud from about 07:00 to 10:00 UTC.", "none that is clear: the hours with high cloud alone, and when they end");
  is(turns(PART, HIGH, PART, HIGH), "Forecast changeable, with only high cloud from about 07:00 to 10:00 UTC.", "and it is not called cloudy where no hour is"); is(turns(CLOUD, CLEAR, CLOUD, PART), "Forecast changeable, clearest from about 07:00 to 10:00 UTC.", "clear hours between cloudy ones have an end"); }
is(plain(say((h) => (h < 4.5 ? CLOUD : CLEAR), { night: null }).say), "Forecast cloudy until about 08:00 UTC, then clearing.", "where it does not get dark: no twelve hours beside a change");
{ const s = plain(say((h) => [CLOUD, CLEAR, CLOUD, PART][Math.max(0, Math.min(3, Math.floor((h + 0.5) / 3)))], { night: { ...night, to: NOW + 12 * H }, clock: (ms) => new Date(ms - 9 * H).toISOString().slice(11, 16) }).say);
  ok("a stretch with two ends has them so on the reader's clock too", /from about 0\d:00 to \d\d:00 UTC \(2\d:00 to 0\d:00 on your clock\)/.test(s), s); }
{ const T = NOW - 6 * H, U = NOW + 6 * H; is(say(() => CLOUD, { t: T, night: null }).say, "By the forecast model: cloudy in the 12 hours that follow.", "another time of the strip, where it does not get dark: the hours after that time");
  is(say(() => CLOUD, { t: U, night: { from: U, to: U + 24 * H, now: true, all: true } }).say, "Forecast cloudy in the 24 hours that follow.", "and in the polar night"); is(say(() => CLOUD, { night: { from: NOW + 5 * H, to: NOW + 29 * H, now: false, all: true } }).say, "Forecast cloudy tonight.", "a polar night that begins later is not the next 24 hours"); }
is(say(() => CLOUD, { night: { from: NOW + 14 * H, to: NOW + 27 * H, now: false, all: false } }).say, "Forecast cloudy tonight.", "by day: the night to come");
is(say(() => CLOUD, { night: null }).say, "Forecast cloudy for the next 12 hours.", "where it does not get dark"); is(say(() => CLOUD, { night: { from: NOW, to: NOW + 24 * H, now: true, all: true } }).say, "Forecast cloudy for the next 24 hours.", "the polar night");
is(say(() => CLEAR, { t: NOW + 90 * H, night: { from: NOW + 95 * H, to: NOW + 105 * H, now: false, all: false } }).say, "The cloud forecast does not reach the next night.", "it reaches the time shown, not the night after it");
{ const far = say(() => CLEAR, { t: NOW + 95 * H, night: { from: NOW + 95 * H, to: NOW + 105 * H, now: true, all: false } }), at = NOW + 88 * H, part = say(() => CLEAR, { t: at, night: { from: at, to: at + 12 * H, now: true, all: false } }), past = say(() => CLEAR, { t: NOW - 6 * H, night: { from: NOW - 6 * H, to: NOW + 9 * H, now: true, all: false } });
  is(far.say, "The cloud forecast does not reach this time.", "beyond the forecast"); ok("and no row is drawn there", far.line === null && far.now === null && far.during(NOW + 95 * H, NOW + 99 * H) === null);
  ok("a night that it reaches in part: its end is said, and nothing up to dawn", /^Forecast clear\. The forecast ends at \d\d:00.UTC, /.test(part.say), part.say); ok("a past time is not called a forecast, and does not judge", /^By the forecast model: clear/.test(past.say) && past.now === null, past.say); }
is(W.clouds({ state: "asked", hours: null }, { t: NOW, now: NOW, night }).say, "Asking Open-Meteo for the cloud forecast.", "while it is asked"); is(W.clouds({ state: "failed", hours: null }, { t: NOW, now: NOW, night }).say, "The cloud forecast did not come.", "a failure is one short sentence"); ok("nothing asked, nothing said", W.clouds(null, { t: NOW, now: NOW, night }) === null);
ok("the row has words of its own", /^Cloud by the hour, forecast, UTC: cloudy from 03:10, clear from 08:00, to 12:10\. Dark from 03:10 to 12:10\.$/.test(say((h) => (h < 4.5 ? CLOUD : CLEAR)).line.about), say((h) => (h < 4.5 ? CLOUD : CLEAR)).line.about);
ok("whose it is, when it was read and what was sent", /Open-Meteo\.com, read 03:10.UTC\. Sent to it: 51\.00° N, 114\.00° W, rounded\./.test(W.cloudsBy(sky(() => CLEAR)).join("")), W.cloudsBy(sky(() => CLEAR)).join(""));

// ── the card's judgment ──
{ const sets = require("./conditions_sets.js"), g = A.ovation(sets.ovation(NOW, 47, 72, 17)), X = A.forecast(g), at = { lat: 50, lon: -97.2 }, f = A.place(X, at.lat, at.lon, NOW), base = { at: g.at, t: NOW, clock };
  const head = (fn, report = null) => W.place(f, { ...base, sky: fn && say(fn), rep: report }), rep = (state, words) => ({ sky: words, state, limit: "", station: "CYWG", km: 5, t: NOW - 10 * 60e3 });
  is(head(null).head, "Aurora may be overhead.", "without a forecast the card is as it was"); is(head(() => CLOUD).head, "Aurora may be overhead, but the sky is forecast cloudy.", "cloud is taken in"); is(head(() => CLEAR).head, "Aurora may be overhead, and the sky is forecast clear.", "a clear sky too"); is(head(() => HIGH).head, "Aurora may be overhead, but high cloud is forecast.", "high cloud");
  is(head(() => CLEAR, rep("clear", "clear")).head, "Aurora may be overhead, and the airport reports little cloud.", "a report of now comes before the forecast"); const d = head(() => CLEAR, rep("ovc", "overcast"));
  ok("where they contradict, neither judges, and that is said", d.head === "Aurora may be overhead." && d.differ === "The airport's report and the forecast differ.", d.differ);
  { const auto = { ...rep("clear", "no cloud below about 3,700 m"), limit: "The station is automatic and sees no higher." }; is(head(() => CLOUD, auto).head, "Aurora may be overhead, but the sky is forecast cloudy.", "a station that sees no higher than 3,700 m does not call the sky clear"); is(head(() => CLOUD, auto).differ, "", "and does not contradict a forecast of higher cloud"); is(head(null, auto).head, "Aurora may be overhead.", "nor judges alone"); is(head(() => CLEAR, { ...auto, state: "ovc", sky: "overcast", limit: "" }).differ, "The airport's report and the forecast differ.", "an overcast sky does"); }
  const failed = W.place(f, { ...base, sky: W.clouds({ state: "failed", hours: null }, { t: NOW, now: NOW, night }) }); ok("after a failure: the card of before", failed.head === "Aurora may be overhead." && /Cloud is not known here/.test(failed.note)); }

// ── how it is asked: one at a time, rounded, kept, and with patience ──
(async () => {
  const realFetch = globalThis.fetch, realTimeout = globalThis.setTimeout, realClear = globalThis.clearTimeout; let t = NOW, jobs = [], id = 0;
  globalThis.document = { hidden: false }; globalThis.setTimeout = (f, ms) => { jobs.push({ id: ++id, at: t + ms, f }); return id; }; globalThis.clearTimeout = (i) => { jobs = jobs.filter(j => j.id !== i); };
  const turn = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); }, pass = async (ms) => { const end = t + ms; for (;;) { jobs.sort((a, b) => a.at - b.at); if (!jobs.length || jobs[0].at > end) break; const j = jobs.shift(); t = Math.max(t, j.at); j.f(); await turn(); } t = end; await turn(); };
  let asked = [], reply = () => ({ ok: true, json: async () => answer(() => CLEAR) }); globalThis.fetch = async (u, o) => { asked.push([new URL(u).searchParams.get("latitude"), o, t]); return reply(); };
  const make = () => { asked = []; jobs = []; return C.create({ now: () => t, changed() {} }); };
  let c = make(); await pass(H); ok("nothing is asked before a place is chosen", asked.length === 0);
  c.want(51.04, -114.07); c.want(51.04, -114.07); await pass(2000); ok("one request for a place that is drawn many times", asked.length === 1 && c.of(51.04, -114.07).state === "ready");
  ok("without cookies, with the site's origin at most, and not stored", asked[0][1].credentials === "omit" && asked[0][1].referrerPolicy === "strict-origin" && asked[0][1].cache === "no-store" && !!asked[0][1].signal);
  c.want(51.1, -114.1); await pass(5000); ok("a neighbor that rounds to the same place asks nothing", asked.length === 1); for (let i = 0; i < 59; i++) { c.want(51.04, -114.07); await pass(6e4); } ok("kept for an hour", asked.length === 1); await pass(6e4); c.want(51.04, -114.07); await pass(2000); ok("then asked again", asked.length === 2);
  c = make(); for (let i = 0; i < 20; i++) { c.want(40 + i, 10); await pass(100); } await pass(2000); ok("twenty places in two seconds: the last alone", asked.length === 1 && asked[0][0] === "59", asked.map(a => a[0]).join());
  c = make(); c.want(51, -114); c.rest(); await pass(1e4); ok("a card closed at once asks nothing", asked.length === 0); document.hidden = true; c.want(51, -114); await pass(1e4); ok("nor does a page that is not in front", asked.length === 0); document.hidden = false;
  let slow; reply = () => new Promise(r => { slow = r; }); c = make(); c.want(51, -114); await pass(1000); c.want(60, 10); await pass(3000); c.want(61, 10); await pass(3000); ok("one at a time", asked.length === 1); reply = () => ({ ok: true, json: async () => answer(() => CLEAR) }); slow(reply()); await turn(); await pass(2000); ok("and after it the last place asked about", asked.length === 2 && asked[1][0] === "61", asked.map(a => a[0]).join());
  const no = (status, head = {}, reason = "") => () => ({ ok: false, status, headers: { get: (k) => head[k] ?? null }, text: async () => JSON.stringify({ error: true, reason }) }), gaps = async (span) => { const from = t; for (let i = 0; i < span; i++) { c.want(51, -114); await pass(1000); } return asked.map(a => Math.round((a[2] - from) / 1000)); };
  reply = no(503); c = make(); { const g = await gaps(3600); ok("a server that fails is asked after 30 s, 2, 5 and then 15 minutes", g.length <= 8 && g[1] - g[0] >= 30 && g[2] - g[1] >= 120 && g[3] - g[2] >= 300 && g[4] - g[3] >= 900, g.join(" ")); is(c.of(51, -114).state, "failed", "and the card is told"); }
  reply = no(429, { "retry-after": "600" }); c = make(); { const g = await gaps(700); ok("Retry-After is kept to, for every place", g.length === 2 && g[1] - g[0] >= 600, g.join(" ")); }
  reply = no(429, {}, "Daily API request limit exceeded. Please try again tomorrow."); c = make(); { const g = await gaps(7200); ok("a daily limit: not again that day", g.length === 1, g.join(" ")); }
  reply = no(400, {}, "bad"); c = make(); { const g = await gaps(3000); ok("a place it cannot answer for: not again for an hour", g.length === 1, g.join(" ")); }
  reply = () => ({ ok: true, json: async () => ({ nonsense: 1 }) }); c = make(); await gaps(20); ok("an answer that is not one is a failure", c.of(51, -114).state === "failed" && asked.length === 1);
  globalThis.setTimeout = realTimeout; globalThis.clearTimeout = realClear; globalThis.fetch = realFetch;
  console.log(bad ? `${bad} of ${n} NOT met` : `all ${n} met`); process.exitCode = bad ? 1 : 0;
})();

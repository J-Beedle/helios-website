#!/usr/bin/env node
/* The times of what is coming, beside the globe of the present (app.html?t=now): on the reader's own clock with its zone's letters, and in UTC with it in the line's title, in the opened part or in the strip's text.
 * What was measured, read or updated stays in UTC. (The other views' own texts: tools/now_views_check.js. The panel of readings: tools/now_feeds_check.js. The page itself: tools/now_localtime_page_check.js.)
 *
 *   1  named cases, word by word: a storm in Alaska, zones of half and quarter hours, a clock of 24 hours, midnight, the turn of a year, both changes of summer time
 *   2  many zones, sets of answers and moments: every coming time of the state is in its text as a second reckoning here has it, and its UTC stands with it; what was measured has UTC alone
 *   3  a clock that goes by UTC, and a browser that does not tell its zone: everything in UTC, and no title added
 *   4  the strip of time and the globe moved to another hour
 *
 * No requests. Run: node tools/now_localtime_check.js      (exit status 1 on any failure; under a minute)
 */
"use strict";
const path = require("path"), ROOT = path.join(__dirname, ".."), js = (f) => require(path.join(ROOT, "js", f)), W = js("now-words.js"), R = js("now-rules.js"), { page } = require("./conditions_page.js");
let fails = 0, passes = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; if (fails < 60) console.log(`  FAIL ${what}`); } }, is = (got, want, what) => ok(got === want, `${what}: "${got}", not "${want}"`), like = (L, re, what) => ok(re.test(plain(L.join(" | "))), `${what}: ${plain(L.join(" | "))}`);
const MIN = 60e3, H = 3600e3, DAY = 24 * H, at = (s) => Date.parse(s), plain = (s) => String(s).replace(/\u00a0/g, " ").replace(/\u2060/g, "");
const parts = (l) => plain(l.value.map(p => (typeof p === "string" ? p : `[${p.scale}${p.level}]`)).join(" ")), told = (l) => `${parts(l)} | ${plain(l.small)}`;
const clock = (zone, h12 = true) => ({ zone, h12 }), AK = clock("America/Anchorage"), NOW = at("2026-12-23T04:40:20Z");   // 7:40 PM on Tuesday, Dec 22, in Alaska

// ── a second reckoning of the reader's clock, by other means than js/now-words.js: the browser's own words for a day and an hour, one by one ──
const made = new Map(), ask = (ms, zone, o, lang = "en-US") => { const k = JSON.stringify([zone, o, lang]); if (!made.has(k)) made.set(k, new Intl.DateTimeFormat(lang, { timeZone: zone, ...o })); return made.get(k).format(ms); };
const dateOf = (ms, zone) => ask(ms, zone, { year: "numeric", month: "2-digit", day: "2-digit" }, "en-CA");
const LETTERS = { "America/Anchorage": "AK[SD]T", "America/New_York": "E[SD]T", "America/St_Johns": "NST|NDT|GMT[+-][\\d:]+", "Asia/Kolkata": "IST|GMT\\+5:30", "Asia/Kathmandu": "GMT\\+5:45|NPT", "Europe/Berlin": "CES?T", "Europe/London": "GMT|BST", "Australia/Sydney": "AE[SD]T", "Pacific/Chatham": "CHA[SD]T|GMT\\+1[23]:45", "Pacific/Kiritimati": "GMT\\+14", "Australia/Lord_Howe": "LH[SD]T|GMT\\+1[01](:30)?", "Africa/Cairo": "EES?T|GMT\\+[23]" };
const next = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** "", "tomorrow ", "Thu ", "Jan 19, ": the day of a time as the reader sees it. */
function dayWord(ms, now, zone) {
  const a = dateOf(ms, zone), b = dateOf(now, zone);
  if (a === b) return ""; if (a === next(b, 1)) return "tomorrow "; if (a === next(b, -1)) return "yesterday ";
  for (let n = 2; n < 7; n++) if (a === next(b, n)) return `${ask(ms, zone, { weekday: "short" })} `;
  return `${ask(ms, zone, { month: "short", day: "numeric" })}, `;
}
const hourOf = (ms, { zone, h12 }, minutes = true) => (h12 ? plain(ask(ms, zone, { hour: "numeric", minute: "2-digit", hour12: true }).replace(/\u202f/g, " ")) : ask(ms, zone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }, "en-GB")).replace(!minutes && h12 ? /:00/ : /$^/, "");
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), mine = (ms, now, own, minutes = true) => `${esc(dayWord(ms, now, own.zone))}${esc(hourOf(ms, own, minutes))} (${LETTERS[own.zone]})`;
const hm = (ms) => new Date(ms).toISOString().slice(11, 16), day = (ms) => new Date(ms).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }), utcDay = (ms, now) => `${day(ms) === day(now) ? "" : `${day(ms)}, `}${hm(ms)} UTC`;

(async () => {
  const kept = new Map(), get = async (set, t) => { const k = `${set} ${t}`; if (!kept.has(k)) kept.set(k, await page(set, t)); Date.now = () => t; return kept.get(k); };   // (a set's answers for a reader in UTC, worked out once)
  const real = Date.now, lines = (q, own, v = q.view) => { const m = { ...q.m, own }, s = q.W.sentence(m, v), L = q.W.lines(m, v, s); return { m, s: plain(s), of: (k) => L.find(l => l.key === k), title: (k) => plain(L.find(l => l.key === k).title), L }; };

  // ───────────────────────── 1  named cases ─────────────────────────
  {
    const q = await page("storm", NOW, undefined, null, AK), x = lines(q, AK), { m } = x;
    is(told(x.of("aurora")), "up to 91 % chance overhead | near Halifax. Forecast for 8:18 PM AKST", "the aurora's forecast is for an hour still to come"); is(x.title("aurora"), "Forecast for 05:18 UTC, from the wind measured at 04:37 UTC", "its title: that hour in UTC, and when the wind behind it was measured");
    is(told(x.of("ahead")), "[G3] or more until tomorrow 4:40 AM AKST | Strong storm or stronger, NOAA's warning. A CME may arrive tomorrow", "a warning's end, and a CME's day"); is(x.title("ahead"), "The storm: until 13:40 UTC. The CME: about Dec 23, 21:40 UTC", "both in UTC");
    is(plain(q.W.cmePart(m).list[0].text), "The CME of Dec 22, 1,520 km/s, may reach Earth about tomorrow 1 PM AKST (Dec 23, 21:40 UTC), give or take 12 hours", "a CME in the opened part");
    is(plain(q.W.peakSays(m)), "The highest Kp in NOAA's forecast is 9 (G5), tonight 6–9 PM AKST (Wed 03–06 UTC).", "the storm's hours in the opened part");
    const a = q.W.auroraPart(m, q.view, [], q.hp, { ms: NOW + 26 * H, kp: q.kpAt(NOW + 26 * H), forecast: false });
    is(plain(a.green), "Green: the chance of aurora overhead, NOAA SWPC's OVATION model, made from the wind measured at 04:37 UTC for 8:18 PM AKST (05:18 UTC).", "the aurora's part: measured in UTC, its hour on both clocks"); is(plain(a.power), "OVATION puts 189 GW into the northern aurora and 185 GW into the southern at 8:15 PM AKST (05:15 UTC).", "the power's hour");
    is(plain(a.time), "The present, 04:40 UTC. The globe shows tomorrow 9:40 PM AKST (Dec 24, 06:40 UTC): the typical oval for Kp 7.", "the globe at a coming hour");
    const k = q.W.keyText(q.view, null, m); is(plain([k.time, k.short, k.both, k.title].join(" | ")), "forecast for 8:18 PM AKST | green: chance of aurora, 8:18 PM AKST | forecast for 8:18 PM AKST (05:18 UTC) | Forecast for 05:18 UTC", "the key under the globe");
    is(m.events.find(e => e.kind === "cme").text, "CME at 1,520 km/s, may arrive tomorrow", "a CME among the events");
    ok(/Kp at most 9, extreme storm, G5, tonight 6–9 PM AKST \(Wed 03–06 UTC\)\. A CME may arrive tomorrow \(Dec 23 UTC\), give or take 12 hours/.test(plain(q.W.stripAbout(m))), "the strip for a screen reader");
    const s = await page("southturn", NOW, undefined, null, AK), y = lines(s, AK); is(y.s, "Quiet. Faster wind with a southward field reaches Earth about 7:53 PM AKST and may brighten the aurora.", "a change on its way from L1, in the headline");
    is(told(y.of("wind")), "348 km/s, B_z −1 nT | faster, 496 km/s, about 7:53 PM AKST, an estimate", "and in the wind's line"); is(y.title("wind"), "About 04:53 UTC", "its title");
    const f = await page("flare", NOW, undefined, null, AK), z = lines(f, AK); is(told(z.of("ahead")), "[S1] or more until tomorrow 5:40 PM AKST | Minor radiation storm or stronger, NOAA's warning. No geomagnetic storm in NOAA's forecast, Kp at most 2+. A CME may arrive on Thursday", "a radiation storm's end");
    const u = await page("untimed", NOW, undefined, null, AK); is(told(lines(u, AK).of("wind")), "346 km/s, B_z +1 nT | at L1 at 04:39 UTC. The first of it reaches Earth about 7:47 PM AKST", "the newest wind: measured in UTC, due on the reader's clock");
    const p = await page("kpreset", NOW, undefined, null, AK); is(told(lines(p, AK).of("ahead")), "[G1] forecast tonight 6–9 PM AKST | Kp 5, NOAA", "a storm in NOAA's forecast: the hours that the other views name"); is(lines(p, AK).title("ahead"), "Kp 5: Wed 03–06 UTC", "its title");
    const r = lines(await page("refused", NOW, undefined, null, AK), AK); { const m2 = { ...r.m, lack: () => ({ next: NOW + 20 * MIN }) }, l = W.awaited(m2, "rtsw"); ok(/Asked again at 8:00 PM AKST$/.test(plain(l.small)) && l.title === "Asked again at 05:00\u00a0UTC", `when a file is asked for again: ${plain(l.small)}; ${l.title}`); }
    { const NY = { zone: "America/New_York", h12: true }, e = await page("refused", NOW, undefined, null, NY), m2 = { ...e.m, lack: () => ({ next: NOW + 20 * MIN }) }, R = js("now-rules.js");   // (11:40 PM there: the next hour is tomorrow's)
      ok(/ Asked again tomorrow 12:00 AM EST$/.test(plain(W.awaited(m2, "rtsw").small)), `after midnight, no "at tomorrow": ${plain(W.awaited(m2, "rtsw").small)}`);
      const s3 = await page("storm", NOW, undefined, null, NY); is(plain(q.W.auroraPart(s3.m, s3.view, [], s3.hp, null).power), "OVATION puts 189 GW into the northern aurora and 185 GW into the southern tomorrow 12:15 AM EST (05:15 UTC).", "nor of the power");
      const of = (time) => plain(R.assumed({}, { next: NOW + 24 * MIN, time }).why); ok(of(() => "tomorrow 12:04 AM EST (05:04 UTC)").includes("reaches Earth tomorrow 12:04 AM EST (05:04 UTC).") && of(() => "8:04 PM AKST (05:04 UTC)").includes("reaches Earth at 8:04 PM AKST (05:04 UTC).") && of(undefined).includes("reaches Earth at 05:04 UTC."), `nor of the first wind: ${of(() => "tomorrow 12:04 AM EST (05:04 UTC)")}`); }
    // the place card's note, the drawn sky and its time
    const A = js("aurora-now.js"), g = q.view.forecast, note = (own, now) => plain(q.W.place(A.place(g, 64.84, -147.72, now), { at: g.at, t: now, own }).note);
    is(note(AK, NOW), "The sky above is drawn from the forecast for 8:18 PM AKST (05:18 UTC), not a picture. Cloud is not known here.", "the note under a place"); is(note(AK, g.at + 5 * MIN), "The sky above is drawn from the forecast for 05:18 UTC, not a picture. Cloud is not known here.", "once that hour has passed");
    is(plain(W.skySays(null, NOW + 26 * H, { now: NOW, own: AK })), "The sky of this place tomorrow 9:40 PM AKST (Dec 24, 06:40 UTC), drawn, not a picture: its cloud is not known", "the drawn sky at a coming hour"); is(plain(W.drawnAt(null, { t: NOW + 26 * H, now: NOW, own: AK })), "9:40 PM AKST", "the hour on it, its day in words alone");
    is(plain(W.skySays(null, NOW - 5 * H, { now: NOW, own: AK })), "The sky of this place at 23:40 UTC, drawn, not a picture: its cloud is not known", "and at one that has passed"); is(plain(W.drawnAt(null, { t: NOW - 5 * H, now: NOW, own: AK })), "23:40 UTC", "in UTC");
  }
  { // an hour as each of these readers has it; now, the time, the zone, 12 hours; in a line, and in an opened part
    const T = (now, t, zone, h12, line, part, what) => { const own = clock(zone, h12), m = { t: at(now), own }; is(plain(W.dueAt(m, at(t))), line, `${what}, in a line`); is(plain(W.bothMinutes(at(t), at(now), own)), part, `${what}, opened`); };
    T("2026-12-23T04:40Z", "2026-12-23T05:18Z", "Asia/Kolkata", true, "10:48 AM IST", "10:48 AM IST (05:18 UTC)", "India, half an hour off"); T("2026-12-23T03:10Z", "2026-12-23T03:48Z", "America/St_Johns", true, "tomorrow 12:18 AM NST", "tomorrow 12:18 AM NST (03:48 UTC)", "Newfoundland, over its midnight");
    T("2026-12-23T23:40Z", "2026-12-24T00:18Z", "Europe/Berlin", false, "01:18 CET", "01:18 CET (Dec 24, 00:18 UTC)", "a clock of 24 hours, over midnight in UTC alone"); T("2026-12-23T22:40Z", "2026-12-23T23:18Z", "Europe/Berlin", false, "tomorrow 00:18 CET", "tomorrow 00:18 CET (23:18 UTC)", "over its own midnight alone");
    T("2026-12-31T23:40Z", "2027-01-01T00:18Z", "America/New_York", true, "7:18 PM EST", "7:18 PM EST (Jan 1, 00:18 UTC)", "the last evening of the year"); T("2027-01-01T04:40Z", "2027-01-01T05:18Z", "America/New_York", true, "tomorrow 12:18 AM EST", "tomorrow 12:18 AM EST (05:18 UTC)", "over the turn of the year there");
    T("2027-03-14T06:40Z", "2027-03-14T07:18Z", "America/New_York", true, "3:18 AM EDT", "3:18 AM EDT (07:18 UTC)", "summer time begins within the hour"); T("2026-11-01T05:40Z", "2026-11-01T06:18Z", "America/New_York", true, "1:18 AM EST", "1:18 AM EST (06:18 UTC)", "summer time ends: the letters tell the second 1 AM");
    T("2026-12-23T05:20Z", "2026-12-23T05:18Z", "America/Anchorage", true, "05:18 UTC", "05:18 UTC", "an hour that has passed");
    const B = (now, t, zone, h12, said, what) => is(plain(W.peakSays({ t: at(now), own: clock(zone, h12), kpNext: { k: 5.33, t: at(t) } })), `The highest Kp in NOAA's forecast is 5+ (G1), ${said}.`, what);
    B("2027-03-13T20:00Z", "2027-03-14T09:00Z", "America/Anchorage", true, "tomorrow 12 AM AKST–4 AM AKDT (Sun 09–12 UTC)", "three hours in which summer time begins"); B("2026-10-31T20:00Z", "2026-11-01T09:00Z", "America/Anchorage", true, "tomorrow 1 AM AKDT–3 AM AKST (Sun 09–12 UTC)", "and in which it ends");
    B("2026-12-23T04:40Z", "2026-12-24T12:00Z", "Asia/Kolkata", true, "tomorrow 5:30–8:30 PM IST (Thu 12–15 UTC)", "three hours in India"); B("2026-12-23T04:40Z", "2026-12-24T21:00Z", "Europe/Berlin", false, "tomorrow 22:00–01:00 CET (Thu 21–00 UTC)", "three hours over midnight, 24 hours");
    // the days of several CMEs, and the strip of time, whose axis has the days in UTC
    const C = (own, ...t) => { const m = { t: NOW, own, cmes: t.map(x => ({ arrival: at(x), glancing: false, runs: 1, band_h: 12 })), asked: () => true, fresh: () => true, rows: [], ahead: 0, donki: "ready", events: [] }, s = W.strip(m).cmes; return plain(`${s[0]} | ${s[1]}`); };
    is(C(AK, "2026-12-25T21:00Z"), "A CME may arrive on Friday | CME, Friday", "a day that is the same on both clocks"); is(C(AK, "2026-12-25T03:00Z"), "A CME may arrive on Thursday (Dec 25 UTC) | CME, Thursday (Dec 25 UTC)", "one that is not: the axis's own stands with it");
    is(C(AK, "2026-12-25T03:00Z", "2026-12-25T21:00Z"), "2 CMEs may arrive on Thursday and Friday (Dec 25 UTC) | 2 CMEs, Thursday and Friday (Dec 25 UTC)", "two"); is(C(AK, "2026-12-23T21:40Z"), "A CME may arrive tomorrow (Dec 23 UTC) | CME, tomorrow (Dec 23 UTC)", "tomorrow in Alaska is today on the axis"); is(C(clock("Europe/Berlin", false), "2026-12-24T12:00Z"), "A CME may arrive tomorrow | CME, tomorrow", "where both have one today it needs no second date");
    is(C({ zone: "UTC" }, "2026-12-25T03:00Z", "2026-12-26T21:00Z"), "2 CMEs may arrive Dec 25 and 26 | 2 CMEs, Dec 25 and 26", "in UTC as it was");
    is(C(AK, "2026-12-23T02:00Z"), "A CME was due today (Dec 23 UTC) | CME, today (Dec 23 UTC)", "one whose time has passed");
  }

  // ───────────────────────── 2  zones, answers and moments ─────────────────────────
  const ZONES = [...Object.keys(LETTERS).map((z, i) => clock(z, i % 3 !== 2)), clock("Asia/Kolkata", false), clock("America/New_York", false), clock("Europe/Berlin", true)];
  for (const [when, sets] of [["2026-12-23T04:40:20Z", ["storm", "southturn", "flare", "untimed", "norun", "protonwarning", "quiet"]], ["2026-12-31T22:10:20Z", ["storm", "flare", "southturn"]], ["2027-03-14T09:25:20Z", ["storm", "protonwarning"]], ["2026-11-01T04:55:20Z", ["storm", "southturn"]], ["2026-03-29T00:30:20Z", ["flare", "untimed"]]]) for (const set of sets) {
    const t = at(when), q = await get(set, t), W2 = q.W;
    for (const own of ZONES) {
      const x = lines(q, own), { m } = x, who = `${when.slice(0, 16)} ${set} ${own.zone}${own.h12 ? "" : " 24 h"}`, has = (s, re, what) => ok(new RegExp(re).test(plain(s)), `${who}, ${what}: "${plain(s)}", expected ${re}`);
      const g = q.view.forecast; if (g && g.at > t) { has(x.of("aurora").small, `Forecast for ${mine(g.at, t, own)}$`, "the aurora's line"); has(x.of("aurora").title, `^Forecast for ${hm(g.at)} UTC, from the wind measured at ${hm(g.obs)} UTC$`, "its title"); has(W2.keyText(q.view, null, m).time, `^forecast for ${mine(g.at, t, own)}$`, "the key");
        const green = W2.auroraPart(m, q.view, [], q.hp).green; has(green, `measured at ${hm(g.obs)} UTC for ${mine(g.at, t, own)} \\(${utcDay(g.at, t)}\\)\\.$`, "the aurora's part"); }
      if (m.front && /reaches Earth about/.test(x.s)) has(x.s, `reaches Earth about ${mine(m.front.arr, t, own)}( and|\\.)`, "the headline"); if (m.front) { has(x.of("wind").small, `about ${mine(m.front.arr, t, own)}, an estimate`, "the wind"); is(x.title("wind"), `About ${hm(m.front.arr)} UTC`, `${who}, its title`); }
      if (m.comes) has(x.of("wind").small, `at L1 at ${hm(m.l1.t)} UTC\\. The first of it reaches Earth about ${mine(m.comes.arr, t, own)}$`, "the newest wind: measured in UTC, due on the reader's clock");
      const c = R.chip({ now: t, watches: m.watches, warnings: m.warnings }); if (c && !c.day) { has(parts(x.of("ahead")), `until ${mine(c.until, t, own)}$`, "a warning"); has(x.of("ahead").title, `^The storm: until ${utcDay(c.until, t)}`, "its title"); }
      if (m.protonWarning) { has(told(x.of("ahead")), `until ${mine(m.protonWarning.until, t, own)}`, "a radiation storm's warning"); has(x.of("ahead").title, `The radiation storm: until ${utcDay(m.protonWarning.until, t)}`, "its title"); }
      for (const [i, e] of m.cmes.entries()) { const r = Math.round(e.arrival / H) * H; has(W2.cmePart(m).list[i].text, `Earth about ${mine(r, t, own, false)} \\(${day(e.arrival)}, ${hm(e.arrival)} UTC\\), give or take ${e.band_h} hours$`, "a CME's hour"); }
      if (m.cmes.length === 1 && m.cmes[0].arrival > t) { const e = m.cmes[0], d = dayWord(Math.round(e.arrival / H) * H, t, own.zone).trim(), on = d === "" ? "today" : d === "tomorrow" ? d : /,$/.test(d) ? `about ${d.slice(0, -1)}` : `on ${ask(Math.round(e.arrival / H) * H, own.zone, { weekday: "long" })}`; has(told(x.of("ahead")), `A CME may (arrive|graze Earth) ${on}(,|$)`, "a CME's day"); has(x.of("ahead").title, `The CME: about ${day(e.arrival)}, ${hm(e.arrival)} UTC$`, "its title"); }
      // the visible lines name no coming time in UTC, and every other time in them has UTC
      const late = [g && g.at, m.front && m.front.arr, m.comes && m.comes.arr, c && c.until, m.protonWarning && m.protonWarning.until].filter(e => e > t + 2 * MIN); for (const l of x.L) for (const e of late) if (l.key !== "sun" && l.key !== "day") ok(!told(l).includes(`${hm(e)} UTC`), `${who}, ${l.key}: a coming time in UTC: ${told(l)}`);
      for (const l of x.L) ok(!/\b\d\d:\d\d\b(?! (UTC|[A-Z]{3,5}\b|GMT))/.test(told(l).replace(/\d\d:\d\d (to|and) /g, "").replace(/\d?\d:\d\d [AP]M/g, "")), `${who}, ${l.key}: an hour without its clock: ${told(l)}`);
    }
  }

  // ───────────────────────── 3  UTC, and a browser that does not tell ─────────────────────────
  for (const set of ["storm", "southturn", "flare", "untimed"]) {
    const q = await get(set, NOW), texts = (own) => { const x = lines(q, own), { m } = x; return JSON.stringify([x.s, x.L, q.W.auroraPart(m, q.view, [], q.hp), q.W.cmePart(m), q.W.strip(m), q.W.stripAbout(m), q.W.keyText(q.view, null, m), [-3, 0.4, 9, 50].map(h => [q.W.stripAt(m, NOW + h * H, q.kpAt(NOW + h * H), () => ""), q.W.sentenceAt(NOW + h * H, null, {}, m)])]); };
    const u = texts({ zone: "UTC" }); ok(!/AKST|\d (AM|PM)|tonight|tomorrow|your time/.test(plain(u)) && !/"title"/.test(u), `${set}: on a clock that goes by UTC all is in UTC, and no line has a title`);
    for (const zone of ["Etc/UTC", "GMT", "Etc/GMT"]) is(texts({ zone }), u, `${set}: ${zone}`); is(texts({ zone: "Mars/Olympus" }), u, `${set}: a zone that no browser knows`);
    const I = Intl.DateTimeFormat; Date.now = () => NOW + 60 * MIN; Intl.DateTimeFormat = function (...a) { const f = new I(...a), r = f.resolvedOptions.bind(f); f.resolvedOptions = () => ({ ...r(), timeZone: undefined }); return f; };   // (asked anew: what it told is kept for ten seconds)
    try { is(plain(W.dueAt({ t: NOW }, at("2026-12-23T05:18Z"))), "05:18 UTC", "a browser that does not tell its zone"); is(plain(W.bothMinutes(at("2026-12-23T05:18Z"), NOW)), "05:18 UTC", "in an opened part too"); } finally { Intl.DateTimeFormat = I; Date.now = () => NOW; }
  }

  // ───────────────────────── 4  the strip, and the globe at another hour ─────────────────────────
  {
    const q = await get("storm", NOW), m = { ...q.m, own: AK }, mineAt = () => "20:10", F = (h) => { const x = q.W.stripAt(m, NOW + h * H, q.kpAt(NOW + h * H), mineAt); return [x.flag, x.short, x.spoken].map(plain); }, S = (h) => plain(q.W.sentenceAt(NOW + h * H, q.kpAt(NOW + h * H), {}, m));
    is(F(26)[0], "Tomorrow 9:40 PM AKST (Dec 24, 06:40 UTC) · Kp 7 (G3) forecast", "a coming hour of the strip"); is(F(26)[1], "Tomorrow 9:40 PM AKST (06:40 UTC) · Kp 7 (G3) forecast", "on a phone"); { const a = q.W.stripAt(m, NOW + 26 * H, q.kpAt(NOW + 26 * H)), b = q.W.stripAt(m, NOW + 0.4 * H, q.kpAt(NOW + 0.4 * H)); is(plain(a.less.join(" | ")), "Wed 9:40 PM AKST (06:40 UTC) · Kp 7 (G3) forecast | Wed 9:40 PM AKST (06:40 UTC) · Kp 7 | Wed 9:40 PM AKST (06:40 UTC) · Kp 7 | Wed 9:40 PM AKST (06:40 UTC) | 9:40 PM AKST (06:40 UTC)", "shorter and shorter on a narrow one"); like(b.less, /^8:04 PM AKST \(05:04 UTC\) · Kp 9 \(G5\) forecast · Bz −\d\d nT \| .* · Kp 9 · Bz −\d\d nT \| 8:04 PM AKST \(05:04 UTC\) · Bz −\d\d nT \| 8:04 PM AKST \(05:04 UTC\)$/, "within the hour the wind's field stays longest"); ok(!q.W.stripAt(m, NOW - 5 * H, null).less.length && !q.W.stripAt({ ...m, own: { zone: "UTC" } }, NOW + 5 * H, null).less.length, "none where the time has one clock"); }
    ok(F(26)[2].startsWith("Tomorrow 9:40 PM AKST (Dec 24, 06:40 UTC). Kp 7 in NOAA's forecast"), `for a screen reader: ${F(26)[2]}`);
    ok(/^Dec 22 23:40 UTC \(20:10 your time\) · Kp 9− \(G4\) · Bz −30 nT$/.test(F(-5)[0]) && /^Dec 22 23:40 · /.test(F(-5)[1]) && /^Dec 22, 23:40 UTC\./.test(F(-5)[2]), `one that has passed, as it was: ${F(-5)}`); ok(/^Dec 23 04:40 UTC/.test(F(0)[0]) && /^Now, Dec 23, 04:40 UTC\./.test(F(0)[2]), `the present, as it was: ${F(0)}`);
    is(S(26), "Tomorrow 9:40 PM AKST. Strong storm (G3) in NOAA's forecast, Kp 7.", "the headline at a coming hour"); ok(S(2).startsWith("Tonight 9:40 PM AKST. "), `later this evening: ${S(2)}`); ok(S(12).startsWith("Tomorrow 7:40 AM AKST. ") && S(70).startsWith("Fri 5:40 PM AKST. "), `and the days after: ${S(12)}, ${S(70)}`); ok(/^Dec 22, 23:40 UTC\. /.test(S(-5)), `and at one that has passed: ${S(-5)}`);
    const L = q.W.lineAt(m, NOW + 26 * H, mineAt); is(plain([L.flag, L.short, L.spoken].join(" | ")), "Tomorrow 9:40 PM AKST (Dec 24, 06:40 UTC) | Tomorrow 9:40 PM AKST (06:40 UTC) | Tomorrow 9:40 PM AKST (Dec 24, 06:40 UTC).", "the thin line under a lens");
    for (const own of ZONES) for (let h = -23; h <= 71; h += 3.7) { const t = NOW + h * H, x = q.W.stripAt({ ...q.m, own }, t, q.kpAt(t), () => ""), to = h > 0.05, cap = (s) => s.replace(/^([a-z])/, (c) => c.toUpperCase()); ok(new RegExp(to ? `^${cap(mine(t, NOW, own))} \\(${day(t)}, ${hm(t)} UTC\\) · ` : `^${day(t)} ${hm(t)} UTC · `).test(plain(x.flag)), `${own.zone}, ${h} h: ${plain(x.flag)}`); }
  }

  Date.now = real;
  console.log(`now_localtime_check: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();

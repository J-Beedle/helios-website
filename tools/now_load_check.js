#!/usr/bin/env node
/* How the present (app.html?t=now) fills on its globe, in a real browser with every answer made up here, on a clock that stands at a winter's night. No request
 * leaves this computer, and no picture here is a camera's. What it holds to:
 *   - A file of NOAA's that fails once is asked for again within seconds, and its row, its curve or its light appears.
 *   - A file that does not come is named in its row, in plain words, and appears once it is there. The rows keep their places meanwhile.
 *   - NASA's archives, silent, hold nothing up. This view asks them for nothing before it is up, and the bar does not count them. Another view asks for them at once.
 *   - The cameras' pictures are asked for before their keograms, and the key says how many are still to come.
 *
 *   node tools/now_load_check.js [a part's name]          under a minute; needs Chrome (else it says so and passes)
 */
"use strict";
const zlib = require("zlib"), { run, wait } = require("./page.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const has = (s, re, what) => ok(re.test(s || ""), `${what}: ${JSON.stringify(s)} lacks ${re}`);
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const MIN = 60e3, HOUR = 60 * MIN, START = Date.UTC(2026, 11, 29, 0, 30), OFF = START - Date.now(), now = () => Date.now() + OFF, iso = (t) => new Date(t).toISOString().slice(0, 19);
const NEVER = new Promise(() => {}), HOOK = `{ const R = Date; window.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + ${OFF}); } static now() { return R.now() + ${OFF}; } }; const F = window.fetch; window.__fetches = []; window.fetch = (u, o) => { window.__fetches.push([String(u), o && o.cache, performance.now()]); return F(u, o); }; }`;

/** A picture made here: one gray, w × h. */
function png(w, h, v) {
  const crc = (b) => zlib.crc32 ? zlib.crc32(b) : (() => { let c = -1; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return (c ^ -1) >>> 0; })();
  const part = (name, d) => { const b = Buffer.concat([Buffer.from(name), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
  const H = Buffer.alloc(13); H.writeUInt32BE(w, 0); H.writeUInt32BE(h, 4); H[8] = 8;
  const rows = Buffer.alloc((w + 1) * h, v); for (let y = 0; y < h; y++) rows[y * (w + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", H), part("IDAT", zlib.deflateSync(rows)), part("IEND", Buffer.alloc(0))]);
}
const PICTURE = png(830, 498, 60);
/** NOAA's files as they would stand now. */
function noaa(file) {
  const t = Math.floor(now() / MIN) * MIN, each = (n, step, f) => Array.from({ length: n }, (_, i) => f(t - (n - 1 - i) * step)), h3 = Math.floor(now() / (3 * HOUR)) * 3 * HOUR;
  const F = {
    "rtsw_wind_1m.json": () => each(1440, MIN, (t) => ({ time_tag: iso(t), active: true, overall_quality: 0, source: "SOLAR1", proton_speed: 400, proton_vx_gse: -400, proton_density: 5, proton_temperature: 9e4 })),
    "rtsw_mag_1m.json": () => each(1440, MIN, (t) => ({ time_tag: iso(t), active: true, overall_quality: 0, source: "SOLAR1", bx_gsm: 1, by_gsm: 2, bz_gsm: 3, bt: 5 })),
    "rtsw_ephemerides_1h.json": () => [{ time_tag: iso(Math.floor(now() / HOUR) * HOUR), active: true, source: "SOLAR1", x_gse: 1.5e6 }],
    "planetary_k_index_1m.json": () => each(360, MIN, (t) => ({ time_tag: iso(t), estimated_kp: 2, kp_index: 2, kp: "" })),
    "noaa-planetary-k-index.json": () => Array.from({ length: 16 }, (_, i) => ({ time_tag: iso(h3 - (16 - i) * 3 * HOUR), Kp: 2, a_running: 7, station_count: 8 })),
    "noaa-planetary-k-index-forecast.json": () => Array.from({ length: 32 }, (_, i) => ({ time_tag: iso(h3 + (i - 8) * 3 * HOUR), kp: 2.33, observed: i < 8 ? "observed" : "predicted", noaa_scale: null })),
    "xrays-6-hour.json": () => each(360, MIN, (t) => ({ time_tag: `${iso(t)}Z`, satellite: 18, flux: 3e-7, energy: "0.1-0.8nm" })),
    "integral-protons-6-hour.json": () => each(72, 5 * MIN, (t) => ({ time_tag: `${iso(t)}Z`, satellite: 18, flux: 0.2, energy: ">=10 MeV" })),
    "ovation_aurora_latest.json": () => ({ "Observation Time": `${iso(t - 5 * MIN)}Z`, "Forecast Time": `${iso(t + 60 * MIN)}Z`, coordinates: Array.from({ length: 360 * 181 }, (_, i) => { const lat = i % 181 - 90; return [Math.floor(i / 181), lat, Math.abs(lat) > 62 && Math.abs(lat) < 72 ? 20 : 0]; }) }),
  }[file];
  return F ? { body: JSON.stringify(F()), type: "application/json" } : null;
}
/** UCalgary's list of the hour's montages, or of nothing. */
const CAMS = { TREX_RGB_HOURLY_MONTAGE: ["pina_rgb-05", "rabb_rgb-06"], SMILE_ASI_HOURLY_MONTAGE: ["resu_smile-16", "sach_smile-07", "iowa_smile-19"] };
function listed(q) {
  const name = q.get("name"), day = q.get("start").slice(0, 10), [y, m, d] = day.split("-"), of = day === "2026-12-29" && CAMS[name] || [], smile = /SMILE/.test(name), at = "https://data.phys.ucalgary.ca/sort_by_project";
  return { body: JSON.stringify({ urls: of.map(c => `${at}/${smile ? "SMILE/asi/l0/summary_data" : "TREx/RGB/stream2"}/${y}/${m}/${d}/${c}/ut00/${y}${m}${d}_00_${c}_${smile ? "rgb-" : ""}full-montage.jpg`), path_prefix: at, count: of.length }), type: "application/json" };
}
/** SSCWeb's answer: every craft on a circle at 14 RE. */
function positions(url) {
  const m = /locations\/([^/]+)\/(\d+T\d+)Z?,(\d+T\d+)/.exec(url); if (!m) return null;
  const at = (s) => Date.parse(s.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)/, "$1-$2-$3T$4:$5:$6Z")), T = []; for (let t = at(m[2]); t <= at(m[3]); t += 240e3) T.push(t);
  const P = T.map(t => { const w = (t - START) / 4.2e7; return [14 * Math.cos(w), 14 * Math.sin(w), 1]; }), col = (i) => ["l", P.map(p => p[i] * 6371.2)];
  return { type: "application/json", body: JSON.stringify(["r", { Result: ["d", { Data: ["l", m[1].split(",").map(s => ["s", { Id: s, Coordinates: ["l", [["c", { X: col(0), Y: col(1), Z: col(2) }]]], Time: ["l", T.map(t => ["d", new Date(t).toISOString()])] }])] }] }]) };
}
/** The page. plan: { noaa(file, n-th asking) → "refuse", "hang", "cut" or nothing; goddard: "silent" or "answers"; pictures: a promise to wait for }. asked: the addresses, in order. */
async function present(open, plan = {}) {
  const asked = [], times = new Map();
  async function answer(url, type, req) {
    const u = new URL(url); asked.push(url);
    if (req.method === "OPTIONS") return { status: 204, body: "", headers: { "access-control-allow-headers": "*", "access-control-allow-methods": "*" } };
    if (/(cdaweb|sscweb|spdf)\.gsfc/.test(u.hostname)) return plan.goddard === "answers" ? positions(url) : NEVER;
    if (u.hostname === "services.swpc.noaa.gov") {
      const f = u.pathname.split("/").pop(), n = (times.get(f) || 0) + 1, what = plan.noaa && plan.noaa(f, n), a = noaa(f); times.set(f, n);
      if (what === "hang") return NEVER; if (what === "refuse" || !a) return { status: 503, body: "busy", type: "text/plain" };
      return what === "cut" ? { ...a, body: a.body.slice(0, a.body.length * 0.6 | 0) } : a;
    }
    if (u.hostname === "api.phys.ucalgary.ca") return listed(u.searchParams);
    if (u.hostname === "data.phys.ucalgary.ca") { if (plan.pictures) await plan.pictures; return { body: PICTURE, type: "image/png" }; }
    return null;
  }
  const T = await open("app.html?t=now", { answer, hook: HOOK, w: 1440, h: 900 }), from = Date.now(); T.asked = asked;
  T.see = () => T.js(`const t = (e) => (e ? e.textContent.replace(/\\s+/g, " ").trim() : ""), S = window.HSO_STAGE, D = window.HSO_NOW.data, row = {}, top = {}, a = S && S.scene.auroraInfo();
    for (const b of document.querySelectorAll(".ng-rows [data-row]")) { row[b.dataset.row] = [t(b.querySelector("b")), t(b.querySelector("small"))]; top[b.dataset.row] = Math.round(b.getBoundingClientRect().top); }
    return { row, top, light: !!(S && D.aurora), strip: [D.kpHist.length > 0, window.HSO_NOW.rows().length > 0, D.kpFc.length > 0], pill: t(document.querySelector("#la-status")), list: t(document.querySelector("#la-tasks")), key: t(document.querySelector(".ng-key")),
      cams: S ? (S.scene.stationMarks || []).filter(m => m.imaging).length : 0, mms: !!(S && S.S.mms), rung: S && S.scene.rung };`);
  T.when = async (f, ms) => { let s; for (const end = Date.now() + ms; ;) { s = await T.see().catch(() => null); if (s && f(s)) return s; if (Date.now() > end) return s; await wait(100); } };
  T.since = () => Date.now() - from;
  return T;
}
const HAS = (s, k) => s.row[k] && !/^(–|no answer|)$/.test(s.row[k][0]), ROWS = ["aurora", "wind", "ahead", "day", "sun", "craft"], full = (s) => ROWS.every(k => HAS(s, k)) && s.light && s.strip.every(Boolean);

const PARTS = {
  async once(open) {                                         // every file of NOAA's refuses the first request
    const T = await present(open, { noaa: (f, n) => (n === 1 ? "refuse" : "") }), s = await T.when(full, 20e3);
    eq(ROWS.filter(k => !HAS(s, k)), [], "each file failed once: every row has its value within 20 s"); eq([s.light, s.strip], [true, [true, true, true]], "and the forecast's light and the strip's three curves are there");
    const p = await T.when(s => !/fail|Loading/.test(s.pill), 12e3); ok(!/fail|Loading/.test(p.pill), `the bar has nothing failed: ${p.pill}`); eq(T.errors, [], "no error in the page");
  },
  async odd(open) {                                          // one refuses, one never answers, one is cut short
    let mended = false; const bad = { "ovation_aurora_latest.json": "refuse", "noaa-planetary-k-index-forecast.json": "cut", "rtsw_mag_1m.json": "hang" };
    const T = await present(open, { noaa: (f) => (mended ? "" : bad[f]) }), early = await T.when(s => HAS(s, "sun") && HAS(s, "day"), 15e3);
    let s = await T.when(s => /field/.test((s.row.wind || [])[1]) && /did not come/.test((s.row.aurora || [])[1]), 14e3);
    has(s.row.aurora[1], /NOAA's aurora forecast did not come/, "the aurora's row names its file"); has(s.row.ahead[1], /NOAA's Kp forecast did not come/, "so does the forecast's"); has(s.row.wind.join(" "), /400 km\/s.*Waiting for NOAA's file of the field/, "the wind is there without its field, and says so");
    eq([HAS(s, "day"), HAS(s, "sun")], [true, true], "the rows of the files that came are there"); has(s.pill, /2 failed/, "the bar counts the two that failed");
    // the file that hangs is asked for once more beside it, past the browser's store: Chrome lets one request at a time write an address there, and would hold the second back for 20 s
    { let f; for (const end = Date.now() + 12e3; Date.now() < end; await wait(200)) if ((f = (await T.js("return window.__fetches;")).filter(q => /rtsw_mag/.test(q[0]))).length > 1) break; eq(f.slice(0, 2).map(q => q[1]), ["no-cache", "no-store"], "the second request does not wait for the first"); ok(f[1] && f[1][2] - f[0][2] < 11e3, "and goes out after 10 s"); }
    ok(Math.abs(s.top.aurora - early.top.aurora) < 2, "the rows begin where they began");
    mended = true; s = await T.when(full, 26e3); eq([HAS(s, "aurora"), HAS(s, "ahead"), s.light], [true, true, true], "they come once NOAA has them, within 26 s"); eq(T.errors, [], "no error in the page");
  },
  async silent(open) {                                       // NASA's archives never answer, and the cameras' pictures are late
    let give; const T = await present(open, { pictures: new Promise((r) => { give = r; }) }), G = /(cdaweb|sscweb|spdf)\.gsfc/; let s = await T.when(full, 20e3);
    ok(full(s), "NASA's archives are silent: rows, strip and light are there"); const before = T.asked.filter(u => G.test(u)).length; eq(before, 0, "and by then the globe has asked them for nothing");
    s = await T.when(s => /to come/.test(s.key), 10e3); has(s.key, /\d camera pictures to come/, "the key says how many pictures are to come");
    give(); s = await T.when(s => s.cams >= 5, 15e3); eq(s.cams, 5, "the pictures come"); has(s.key, /camera pictures, \d\d:\d\d UTC/, "and the key has their time"); ok(!/to come/.test(s.key), "with none to come");
    const of = T.asked.map((u, i) => [u, i]).filter(([u]) => /ucalgary/.test(u)), first = (re) => (of.find(([u]) => re.test(u)) || [0, 1e9])[1]; ok(first(/full-montage/) < first(/DAILY_KEOGRAM/), "the pictures are asked for before the keograms");
    for (const end = Date.now() + 20e3; Date.now() < end && !T.asked.some(u => G.test(u));) await wait(100); ok(T.asked.some(u => G.test(u)), "then the spacecraft's positions are asked for");
    s = await T.when(s => /For the other views/.test(s.list) && !/Loading/.test(s.pill), 12e3); ok(!/fail|Loading/.test(s.pill), `the bar does not count what this view does not show: ${s.pill}`); has(s.list, /For the other views.*MMS positions/, "the list has it, under its own head"); eq(T.errors, [], "no error in the page");
  },
  async other(open) {                                        // the reader goes to another view before the globe is complete
    const T = await present(open, { goddard: "answers", pictures: NEVER }); await T.until("return !!window.HSO_STAGE && !!document.querySelector('#stage [data-rung=mag]')", 20e3); const n = T.asked.length;
    await T.js("document.querySelector('#stage [data-rung=mag]').click();"); const s = await T.when(s => s.mms && s.rung === "mag", 10e3); eq([s.rung, s.mms], ["mag", true], "Magnetosphere, chosen at once, has MMS");
    ok(T.asked.slice(n).some(u => /sscweb.*mms1/.test(u)) || T.asked.slice(0, n).some(u => /sscweb.*mms1/.test(u)), "its position was asked for"); eq(T.errors, [], "no error in the page");
  },
};
(async () => {
  const only = process.argv[2], parts = Object.fromEntries(Object.entries(PARTS).filter(([k]) => !only || k === only));
  await run(parts, (name, e) => ok(false, `${name} broke: ${e && e.stack || e}`), 150e3);
  console.log(`${passes} checks passed, ${fails} failed`); process.exitCode = fails ? 1 : 0;
})();

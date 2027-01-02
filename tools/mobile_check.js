#!/usr/bin/env node
/* Helios Live's present (app.html) on phones and tablets, measured: how much of the globe is left to see, whether a finger can hit every button, which words are cut off, run over
 * one another or lie under the cutout, what scrolls and whether its end can be seen. In headless Chrome with a phone's viewport, touch and safe areas, with made-up answers from the
 * other checks' fixtures (a day of the G5 storm's kind, when most people look). No request leaves this computer.
 *
 *   node tools/mobile_check.js [sizes]        about three minutes for all, about a minute for a group; needs Chrome (else it says so and passes). sizes: names as "393x660", with commas, or a group: phone, side, ipad, ipadside, split
 *   SITE=<another copy of the site>           measures that one, with its own files
 *   LIMITS=<file> | none                      the limits it holds to (tools/mobile_limits.json where nothing is named)
 *   HANDS=1                                   with sizes: the movements of a finger too (without sizes they always are)
 *   DAY=quiet                                 a day without a storm        STATES=<names, commas, or ; where a name has one>   only these       JSON=<file> writes every number       SHOTS=<folder> writes pictures
 *   LIST=1                                    names every fault, not the first few
 *
 * What it cannot see is what only Safari does: its bars that come and go, the zoom at a field with small type, a long press, the date picker. tools/mobile_check.js measures the page alone.
 */
"use strict";
const fs = require("fs"), path = require("path"), HERE = path.join(__dirname, ".."), SITE = path.resolve(process.env.SITE || HERE), tool = (f) => require(path.join(fs.existsSync(path.join(SITE, "tools", f)) ? SITE : HERE, "tools", f));
const { run, wait } = tool("page.js"), sets = tool("conditions_sets.js"), { bucket } = tool("weather_fixture.js"), F = tool("iono_fixture.js"), zlib = require("zlib");

// ───────────────────────── the screens ─────────────────────────
/** Points, with Safari's bars taken off; inset: what the cutout, the round corners and the home bar take of the page [top, right, bottom, left]. (On an iPhone held upright Safari's own bars stand there. The numbers of the iPhone 17 and the iPad Air are Safari's own, iOS 26.5.) */
const SCREENS = [
  ["320x568", "phone", [0, 0, 0, 0], "a small phone, or a large one with its type enlarged"], ["375x553", "phone", [0, 0, 0, 0], "iPhone SE"], ["393x660", "phone", [0, 0, 0, 0], "iPhone 16"], ["402x714", "phone", [0, 0, 0, 0], "iPhone 17"], ["440x760", "phone", [0, 0, 0, 0], "iPhone Pro Max"],
  ["667x331", "side", [0, 0, 0, 0], "iPhone SE on its side"], ["693x320", "side", [0, 50, 20, 50], "a larger iPhone with its type enlarged, on its side"],
  ["852x330", "side", [0, 59, 20, 59], "iPhone 16 on its side"], ["874x292", "side", [0, 62, 20, 62], "iPhone 17 on its side, with Safari's row of tabs"], ["932x360", "side", [0, 62, 20, 62], "iPhone Pro Max on its side"],
  ["744x1050", "ipad", [0, 0, 20, 0], "iPad mini"], ["820x1090", "ipad", [0, 0, 20, 0], "iPad Air 11"], ["1024x1280", "ipad", [0, 0, 20, 0], "iPad Pro 13"],
  ["1133x660", "ipadside", [0, 0, 20, 0], "iPad mini on its side"], ["1180x740", "ipadside", [0, 0, 20, 0], "iPad Air 11 on its side"], ["1366x940", "ipadside", [0, 0, 20, 0], "iPad Pro 13 on its side"],
  ["375x740", "split", [0, 0, 20, 0], "a third of an iPad"], ["507x740", "split", [0, 0, 20, 0], "half an iPad"],
].map(([name, group, inset, is]) => ({ name, group, inset, is, w: +name.split("x")[0], h: +name.split("x")[1] }));

// ───────────────────────── the answers ─────────────────────────
const MIN = 60e3, H = 60 * MIN, START = Date.UTC(2026, 11, 31, 8, 20), OFF = START - Date.now(), real = Date.now.bind(Date), DAY = process.env.DAY || "storm", json = (v) => ({ body: typeof v === "string" ? v : JSON.stringify(v), type: "application/json" });
const read = (f) => fs.readFileSync(path.join(__dirname, f)), quakes = read("nature/quakes-dec31.json").toString(), events = JSON.parse(read("nature/events-dec31.json"));
/** A picture made here: one gray. */
function gray(w, h, v) {
  const part = (name, d) => { const b = Buffer.concat([Buffer.from(name), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(zlib.crc32(b)); return Buffer.concat([l, b, c]); }, head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8;
  const rows = Buffer.alloc((w + 1) * h, v); for (let y = 0; y < h; y++) rows[y * (w + 1)] = 0; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", head), part("IDAT", zlib.deflateSync(rows)), part("IEND", Buffer.alloc(0))]);
}
const PICTURE = zlib.crc32 ? gray(830, 498, 60) : null;
const CAMERAS = JSON.parse(fs.readFileSync(path.join(SITE, "assets/data/live/asi-sites.json"), "utf8"));
/** UCalgary's lists: of the hour's pictures those of five cameras; of the day's keograms one of every camera in service, for the page takes the marks of the others away. */
const KEO = { THEMIS_ASI_DAILY_KEOGRAM_JPG: "themis", REGO_DAILY_KEOGRAM_JPG: "rego", TREX_RGB_DAILY_KEOGRAM: "trexRGB", SMILE_ASI_DAILY_KEOGRAM: "smile" };
function cameras(q) {
  const name = q.get("name") || "", day = (q.get("start") || "").slice(0, 10), [y, m, d] = day.split("-"), net = KEO[name];
  if (net) { const run = CAMERAS.filter(s => s.cams.some(c => c[0] === net && +(y + m) >= c[1] && +(y + m) <= c[2])); return json({ urls: run.map(s => `https://data.phys.ucalgary.ca/x/${y}${m}${d}__${s.code}_${net}-01_keogram.jpg`), path_prefix: "https://data.phys.ucalgary.ca/x", count: run.length }); }
  const of = day === "2026-12-31" && { TREX_RGB_HOURLY_MONTAGE: ["pina_rgb-05", "rabb_rgb-06"], SMILE_ASI_HOURLY_MONTAGE: ["resu_smile-16", "sach_smile-07", "iowa_smile-19"] }[name] || [], smile = /SMILE/.test(name), at = "https://data.phys.ucalgary.ca/sort_by_project";
  return json({ urls: of.map(c => `${at}/${smile ? "SMILE/asi/l0/summary_data" : "TREx/RGB/stream2"}/${y}/${m}/${d}/${c}/ut08/${y}${m}${d}_08_${c}_${smile ? "rgb-" : ""}full-montage.jpg`), path_prefix: at, count: of.length });
}
/** What airports report: every sky there is, turn by turn. */
function airports(q) {
  const day = (t) => new Date(t).toISOString().slice(0, 16).replace("T", " "), L = ["station,valid,metar"], SKY = ["CLR", "FEW040", "SCT050", "BKN030", "OVC012", "OVC008 -SN"];
  q.getAll("station").forEach((s, i) => { for (let t = START - 130 * MIN; t < START; t += 20 * MIN) { const d = new Date(t), z = (n) => String(n).padStart(2, "0"), k = SKY[i % SKY.length]; L.push(`${s},${day(t)},${s.length === 3 ? "K" : ""}${s} ${z(d.getUTCDate())}${z(d.getUTCHours())}${z(d.getUTCMinutes())}Z 24008KT 10SM ${/SN/.test(k) ? `-SN ${k.split(" ")[0]}` : k} M05/M09 A3001`); } });
  return { body: `${L.join("\n")}\n`, type: "text/csv" };
}
const forecast = () => { const t0 = Math.floor(START / 864e5) * 864e5 - 864e5, t = Array.from({ length: 120 }, (_, i) => t0 / 1000 + i * 3600), all = (f) => t.map((_, i) => f(i)); return json({ hourly_units: { time: "unixtime", cloud_cover: "%", cloud_cover_low: "%", cloud_cover_mid: "%", cloud_cover_high: "%", weather_code: "wmo code", temperature_2m: "°C", precipitation: "mm" }, hourly: { time: t, cloud_cover: all(i => (i % 9) * 12), cloud_cover_low: all(i => (i % 9) * 11), cloud_cover_mid: all(() => 10), cloud_cover_high: all(() => 5), weather_code: all(i => (i % 9 > 7 ? 73 : i % 9 > 3 ? 3 : 1)), temperature_2m: all(i => -7 - (i % 5)), precipitation: all(i => (i % 9 > 7 ? 0.4 : 0)) } }); };
function answers() {
  Date.now = () => START; const day = sets.open(DAY); Date.now = real;
  const N = F.swpc({ newest: Date.UTC(2026, 11, 31, 7, 55) }), B = bucket({ newest: Date.UTC(2026, 11, 31, 0) }), said = new Map();
  return async (url, type, request) => {
    const u = new URL(url);
    if (request.method === "OPTIONS") return { status: 204, body: "", headers: { "access-control-allow-headers": "*", "access-control-allow-methods": "*" } };
    if (/noaa-gfs-bdp-pds|nowcoast/.test(u.host)) return B.answer(url, request.headers);
    if (u.host === "earthquake.usgs.gov") return json(quakes);
    if (u.host === "eonet.gsfc.nasa.gov") { const c = (u.searchParams.get("category") || "").split(","); return json({ ...events, events: events.events.filter(e => c.includes(e.categories[0].id)) }); }
    if (u.host === "celestrak.org") { const f = `satellites/${u.searchParams.get("GROUP")}.csv`; return fs.existsSync(path.join(__dirname, f)) ? { body: read(f), type: "text/plain" } : null; }
    if (u.host === "api.phys.ucalgary.ca") return cameras(u.searchParams);
    if (u.host === "data.phys.ucalgary.ca") return PICTURE && { body: PICTURE, type: "image/png" };
    if (u.host === "mesonet.agron.iastate.edu") return airports(u.searchParams);
    if (u.host === "api.open-meteo.com") return forecast();
    if (u.host.startsWith("sscweb.")) { const a = sets.sscweb(u); return a === "fail" ? null : json(a); }
    if (/glotec|drap/.test(u.pathname)) return N.answer(url);
    if (!said.has(url)) { const v = await day(url); said.set(url, v === undefined || v === "fail" || v === "stall" ? null : json(v)); }
    return said.get(url);
  };
}
const HOOK = `{ const R = Date; window.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + ${OFF}); } static now() { return R.now() + ${OFF}; } };
  const P = CanvasRenderingContext2D.prototype, f = P.fillText; window.__inked = []; P.fillText = function (s, x, y) { const m = this.getTransform(), b = this.measureText(s); if (window.__inked.length > 3e4) window.__inked.splice(0, 1e4); window.__inked.push([this.canvas, String(s), this.font, Math.hypot(m.a, m.b), document.timeline.currentTime, [x - b.actualBoundingBoxLeft, y - b.actualBoundingBoxAscent, x + b.actualBoundingBoxRight, y + b.actualBoundingBoxDescent], [m.a, m.b, m.c, m.d, m.e, m.f], this.globalAlpha]); return f.apply(this, arguments); };
  // a canvas wiped and drawn again within one frame: nobody sees what stood there before
  const wipe = P.clearRect; P.clearRect = function (x, y, w, h) { const m = this.getTransform(), L = window.__inked, t = document.timeline.currentTime; if (x * m.a + m.e < 1 && y * m.d + m.f < 1 && w * m.a > this.canvas.width - 2 && h * m.d > this.canvas.height - 2) for (let i = L.length - 1; i >= 0 && L[i][4] === t; i--) if (L[i][0] === this.canvas) L.splice(i, 1); return wipe.apply(this, arguments); }; }`;   // (what the page writes on its canvases)

// ───────────────────────── the ruler: runs in the page ─────────────────────────
/** What the page looks like now. inset: the safe areas [t, r, b, l]. → plain numbers and lists. (Also run in Safari itself, by hand: it needs nothing of this file.) */
async function ruler(inset) {
  const W = innerWidth, HH = innerHeight, css = new Map(), cs = (e) => { let s = css.get(e); if (!s) css.set(e, s = getComputedStyle(e)); return s; }, px = parseFloat, main = document.querySelector("#stage-body > canvas"), out = { size: [W, HH] };
  const cut = (a, b) => { const l = Math.max(a[0], b[0]), t = Math.max(a[1], b[1]), r = Math.min(a[2], b[2]), d = Math.min(a[3], b[3]); return r > l && d > t ? [l, t, r, d] : null; }, box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
  const name = (e) => { if (!e || e === document.body) return "page"; if (e.id) return `#${e.id}`; const c = [...e.classList].filter(c => !/^(on|off|min|wait|warn|up|low)$/.test(c))[0], d = Object.entries(e.dataset).find(([k]) => k !== "html"); return c ? `.${c}` : d ? `[data-${d[0]}=${d[1]}]` : `${name(e.parentElement)} ${e.tagName.toLowerCase()}`; };
  const AREA = [[".dd-list", "a date's list"], [".la-bar", "the bar"], [".rail", "the rail"], [".la-about", "About the data"], [".ng-strip", "the strip"], [".ng-place", "the place's card"], [".hv-panel", "View's panel"], [".hso-view", "Lens, or View"], [".now-panel", "a reading's part"], [".ng-rows", "the lines"], [".ng-top", "the headline"], [".ng-key", "the key"], [".ng-lens", "the lenses"], [".rungs", "the views"], [".hso-side", "the side cards"], [".hso-chips", "the view's buttons"], [".hso-time", "the time bar"]];
  const areaOf = (e) => { for (const [s, n] of AREA) if (e.closest(s)) return n; return name(e); };
  const seen = new Map(), visible = (e) => { let v = seen.get(e); if (v === undefined) seen.set(e, v = e.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })); return v; };
  /** The part of the screen that an element may be drawn in: what its ancestors that cut or scroll leave of it. how: the last of them that took something. */
  const clips = new Map(), clipOf = (e) => {
    let c = clips.get(e); if (c !== undefined) return c; c = [0, 0, W, HH]; let pos = cs(e).position;
    for (let p = e.parentElement; p && c && p !== document.documentElement && pos !== "fixed"; p = p.parentElement) { const s = cs(p); if (pos === "absolute" && s.position === "static" && s.transform === "none") continue; if (s.overflowX !== "visible" || s.overflowY !== "visible") c = cut(c, box(p)); pos = s.position; }
    clips.set(e, c); return c;
  };
  const scrolls = (e, axis) => { for (let p = e; p && p !== document.body; p = p.parentElement) { const s = cs(p); if (/auto|scroll/.test(axis === "x" ? s.overflowX : s.overflowY) && (axis === "x" ? p.scrollWidth > p.clientWidth + 1 : p.scrollHeight > p.clientHeight + 1)) return p; } return null; };
  const alpha = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return /^(color|oklab|lab)/.test(c) ? (/\/ ?([\d.]+)/.exec(c) || [0, 1])[1] * 1 : 0; const v = m[1].split(/[,/ ]+/).filter(Boolean); return v.length > 3 ? +v[3] : 1; };
  const ground = (e) => { if (/^(IMG|VIDEO|IFRAME)$/.test(e.tagName)) return 1; if (e.tagName === "CANVAS") return e === main ? 1 : 0; const s = cs(e); return Math.max(alpha(s.backgroundColor), s.backgroundImage !== "none" ? 0.6 : 0) * s.opacity; };
  // ── the words ──
  const words = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let n; (n = walk.nextNode());) {
    const e = n.parentElement; if (!n.data.trim() || !e || /^(SCRIPT|STYLE|OPTION|TITLE|NOSCRIPT)$/.test(e.tagName) || !visible(e) || e.offsetWidth < 3 && !(e instanceof SVGElement) && cs(e).display !== "inline") continue;   // (words for a screen reader alone are a point wide)
    range.selectNodeContents(n); const size = px(cs(e).fontSize), clip = clipOf(e);
    for (const r of range.getClientRects()) { if (r.width < 2 || r.height < 2) continue; const all = [r.left, r.top, r.right, r.bottom], at = clip && cut(all, clip); words.push({ e, n, size, all, at: at && at[2] - at[0] > 2 && at[3] - at[1] > 2 ? at : null }); }
  }
  // ── what stands on what: every element is made to answer elementsFromPoint for a moment ──
  const loose = document.createElement("style"); loose.textContent = "*, *::before, *::after { pointer-events: auto !important; }"; document.head.append(loose);
  const stack = (x, y) => document.elementsFromPoint(x, y);
  /** Whether what e draws at a point can be seen there: 1 whole, less where something thin lies over it, 0 not at all. */
  const shows = (e, x, y) => { let left = 1; for (const o of stack(x, y)) { if (o === e || e.contains(o)) return left; if (o.contains(e)) return left; left *= 1 - ground(o); if (left < 0.03) return 0; } return left; };
  for (const w of words) { if (!w.at) { w.see = 0; continue; } const [a, b, c, d] = w.at, y = (b + d) / 2; w.see = Math.max(...[a + 1.5, (a + c) / 2, c - 1.5].map(x => shows(w.e, x, y))); }
  const read = words.filter(w => w.see > 0.03), text = (w) => w.n.data.replace(/\s+/g, " ").trim().slice(0, 46);
  // ── the globe ──
  const seat = window.HSO_STAGE && HSO_STAGE.scene && HSO_STAGE.scene.leoSeat && HSO_STAGE.scene.leoSeat();
  const boxes = []; for (const e of document.body.querySelectorAll("*")) { if (e === main || e.contains(main) || !visible(e) || /^(SCRIPT|STYLE)$/.test(e.tagName)) continue; const g = ground(e); if (g < 0.1) continue; const c = clipOf(e), r = c && cut(box(e), c); if (r) boxes.push({ e, g, r }); }
  const shades = []; for (const e of document.querySelectorAll("#stage-body *")) { if (!visible(e)) continue; for (const w of ["::before", "::after"]) { const q = getComputedStyle(e, w); if (q.content === "none" || q.content === "normal" || q.position !== "absolute" || q.display === "none" || cs(e).position === "static" || (q.backgroundImage === "none" && alpha(q.backgroundColor) < 0.1)) continue; const b = box(e), l = b[0] + e.clientLeft + px(q.left), t = b[1] + e.clientTop + px(q.top), r = [l, t, l + px(q.width), t + px(q.height)]; if ((r[2] - r[0]) * (r[3] - r[1]) > 2000) shades.push(r); } }   // (dark grounds behind words, drawn over the globe)
  const press = "button, a[href], input, select, textarea, summary, label, [role=button], [role=option]", buttons = [...document.body.querySelectorAll(press)].filter(e => visible(e) && !(e.matches("label") && !e.querySelector("input")) && !(e.matches("input") && e.closest("label")) && !e.closest(".ng-marks"));
  if (seat) {
    const o = main.getBoundingClientRect(), X = o.left + seat.x, Y = o.top + seat.y, R = seat.r, step = Math.max(2, R / 60), marks = [];
    for (const w of read) marks.push([w.at, "words", areaOf(w.e)]); for (const b of boxes) marks.push([b.r, b.g > 0.8 && (b.r[2] - b.r[0]) * (b.r[3] - b.r[1]) > W * HH * 0.06 ? "panel" : "ground", areaOf(b.e)]); for (const b of buttons) { const c = clipOf(b), r = c && cut(box(b), c); if (r) marks.push([r, "button", areaOf(b)]); }
    let all = 0, screen = 0, pic = 0, bare = 0, dim = 0; const by = {};
    for (let y = Y - R; y <= Y + R; y += step) for (let x = X - R; x <= X + R; x += step) {
      if ((x - X) ** 2 + (y - Y) ** 2 > R * R) continue; all++; if (x < 0 || y < 0 || x >= W || y >= HH) continue; screen++;
      const on = marks.filter(([r]) => x >= r[0] && x < r[2] && y >= r[1] && y < r[3]); if (on.some(m => m[1] === "panel")) continue; pic++; if (shades.some(r => x >= r[0] && x < r[2] && y >= r[1] && y < r[3])) dim++; if (!on.length) { bare++; continue; } for (const a of new Set(on.map(m => m[2]))) by[a] = (by[a] || 0) + 1;
    }
    const wide = Math.min(X + R, W) - Math.max(X - R, 0);
    out.globe = { width: Math.round(2 * R), shown: Math.round(wide), ofScreen: +(wide / W).toFixed(2), bare: Math.round(100 * bare / all), picture: Math.round(100 * pic / all), clear: Math.round(100 * pic / Math.max(1, screen)), over: Math.round(100 * (pic - bare) / Math.max(1, pic)), dim: Math.round(100 * dim / Math.max(1, pic)), by: Object.fromEntries(Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round(100 * v / Math.max(1, pic))])) };
  }
  // ── words cut off, over one another, small, under the cutout ──
  const cuts = new Map(), put = (m, k, v) => { if (!m.has(k)) m.set(k, v); };
  for (const w of words) {
    if (!w.at && !read.some(r => r.e === w.e)) { const c = clipOf(w.e); if (c && !scrolls(w.e, "x") && !scrolls(w.e, "y") && w.e.offsetWidth > 3 && w.all[0] < W && w.all[2] > 0 && w.all[1] < HH && w.all[3] > 0) put(cuts, `${areaOf(w.e)}|${text(w)}`, { where: areaOf(w.e), what: text(w), by: "hidden whole" }); continue; }
    if (!w.at || !w.see) continue; const l = w.at[0] - w.all[0], r = w.all[2] - w.at[2], t = w.at[1] - w.all[1], b = w.all[3] - w.at[3];
    if (Math.max(l, r) > 2.5 && !scrolls(w.e, "x")) put(cuts, `${areaOf(w.e)}|${text(w)}`, { where: areaOf(w.e), what: text(w), by: `${Math.round(Math.max(l, r))} px at the ${l > r ? "left" : "right"}` });
    else if (Math.max(t, b) > (w.all[3] - w.all[1]) * 0.3 && !scrolls(w.e, "y")) put(cuts, `${areaOf(w.e)}|${text(w)}`, { where: areaOf(w.e), what: text(w), by: `${Math.round(Math.max(t, b))} px at the ${t > b ? "top" : "foot"}` });
    if (cs(w.e).textOverflow === "ellipsis" && cs(w.e).overflowX !== "visible" && w.e.scrollWidth > w.e.clientWidth + 1) put(cuts, `${areaOf(w.e)}|${text(w)}`, { where: areaOf(w.e), what: text(w), by: "an ellipsis" });
  }
  // (Safari cuts View's sheet where the rail begins, and Chrome draws it over the rail: neither may share the other's ground)
  { const v = document.querySelector(".hv-panel"), r = document.querySelector(".rail"), c = v && r && visible(v) && visible(r) && cut(box(v), box(r)); if (c && c[2] - c[0] > 2) put(cuts, "View|rail", { where: areaOf(v), what: "the sheet", by: `${Math.round(c[2] - c[0])} px of it on the rail` }); }
  out.cut = [...cuts.values()];
  const over = new Map(); for (let i = 0; i < read.length; i++) for (let j = i + 1; j < read.length; j++) { const a = read[i], b = read[j]; if (a.e === b.e || a.n === b.n || a.e.contains(b.e) && a.e.closest("button, li, p") === b.e.closest("button, li, p") && a.e.closest("button, li, p") || b.e.contains(a.e) && a.e.closest("button, li, p")) continue; const c = cut([a.at[0], a.at[1] + (a.at[3] - a.at[1]) * 0.18, a.at[2], a.at[3] - (a.at[3] - a.at[1]) * 0.18], [b.at[0], b.at[1] + (b.at[3] - b.at[1]) * 0.18, b.at[2], b.at[3] - (b.at[3] - b.at[1]) * 0.18]); if (!c || c[2] - c[0] < 3 || c[3] - c[1] < 2) continue; const x = (c[0] + c[2]) / 2, y = (c[1] + c[3]) / 2, s = Math.min(shows(a.e, x, y), shows(b.e, x, y)); if (s > 0.03) put(over, s > 0.6 ? `${text(a)}|${text(b)}` : `${areaOf(a.e)}|${areaOf(b.e)}`, { where: `${areaOf(a.e)} / ${areaOf(b.e)}`, what: `${text(a)} / ${text(b)}`, by: s > 0.6 ? "both plain" : `one shines through at ${Math.round(s * 100)} %` }); }
  out.over = [...over.values()];
  loose.remove();
  const small = new Map(); for (const w of read) if (w.size < 11 && !w.e.closest("sub, sup")) put(small, `${areaOf(w.e)}|${w.size}`, { where: areaOf(w.e), what: text(w), by: `${+w.size.toFixed(1)} px` }); out.small = [...small.values()];
  const safe = [], zone = [[0, 0, W, inset[0]], [W - inset[1], 0, W, HH], [0, HH - inset[2], W, HH], [0, 0, inset[3], HH]], side = ["the top", "the cutout's side, right", "the home bar", "the cutout's side, left"];
  const under = (r) => zone.findIndex((z, i) => { const c = inset[i] && cut(r, z); return c && c[2] - c[0] > 2 && c[3] - c[1] > 2; }), had = new Set();
  for (const w of read) { const z = under(w.at); if (z >= 0 && !(z === 2 && scrolls(w.e, "y")) && !had.has(text(w))) { had.add(text(w)); safe.push({ where: areaOf(w.e), what: text(w), by: side[z] }); } }
  // ── the buttons: how far from its middle a finger still hits each ──
  const OPEN = [...document.querySelectorAll("dialog[open], .now-panel, .ng-place, .dd-list, .la-tasks, .hs-card, .nat-card, .sat-card, .hv-panel, body.ng-when .la-bar")].filter(visible), apart = (a, b) => OPEN.some(o => o.contains(a) !== o.contains(b));   // (what is open lies over the rest, and may)
  const hits = [], pads = [], label = (e) => (e.id === "la-status" ? "what is loaded" : e.getAttribute("aria-label") || e.textContent || e.placeholder || e.title || "").replace(/\s+/g, " ").trim().slice(0, 34) || name(e);
  for (const e of buttons) {
    const parts = [...e.getClientRects()], long = parts.length > 1 && cs(e).display === "inline" && parts.reduce((a, b) => (b.width > a.width ? b : a));   // (a link that runs over two lines: its longer half)
    const c = clipOf(e), r = long ? [long.left, long.top, long.right, long.bottom] : box(e), v = c && cut(r, c); if (!v || v[2] - v[0] < 3 || v[3] - v[1] < 3 || cs(e).pointerEvents === "none") continue; const x = (r[0] + r[2]) / 2, y = (r[1] + r[3]) / 2; if (x < c[0] + 1 || x > c[2] - 1 || y < c[1] + 1 || y > c[3] - 1) continue;   // (its middle is scrolled out of sight, or within a pixel of it: there Chrome finds what is behind)
    // (the browser's own date field lies unseen over the calendar's button, for a finger: css/app.css)
    const mine = (x, y) => { const o = document.elementFromPoint(x, y); return !!o && (e === o || e.contains(o) || (o.tagName === "LABEL" && o.control === e) || (e.id === "live-cal" && o.id === "live-date")); }, far = (dx, dy) => { let k = 0; while (k < 400 && mine(x + dx * (k + 1), y + dy * (k + 1))) k++; return k; };
    const z = under(v), q = z >= 0 && cut(v, zone[z]); if (q && (q[2] - q[0]) * (q[3] - q[1]) > 0.25 * (v[2] - v[0]) * (v[3] - v[1]) && !(z === 2 && scrolls(e.parentElement, "y"))) safe.push({ where: areaOf(e), what: label(e), by: `${side[z]}, a button` });
    // (a button under something that was opened over it is not looked at)
    if (!mine(x, y)) { const o = document.elementFromPoint(x, y); const open = o && o.closest("dialog, .now-panel, .la-tasks, .ng-place, .dd-list, .la-gate, .hs-card, .nat-card, .sat-card, body.ng-when .la-bar") || (o && document.querySelector(".hv-btn[aria-expanded=true]") && o.closest(".hso-view")); if (open && !open.contains(e)) continue; hits.push({ where: areaOf(e), what: label(e), w: 0, h: 0, by: `under ${name(o)}` }); continue; }
    const drop = document.querySelector(".la-bar .dd-list:not([hidden])"), db = drop && !drop.contains(e) && drop.getBoundingClientRect();
    if (db && db.left < r[2] + 10 && db.right > r[0] - 10 && db.top < r[3] + 10 && db.bottom > r[1] - 10) continue;   // (partly under the open list of a year or a month)
    // (one that its scroller cuts, or a card over it: as wide as when it is scrolled into sight, twice its better half)
    const l = far(-1, 0), rt = far(1, 0), u = far(0, -1), d = far(0, 1), part = r[0] < c[0] - 0.5 || r[2] > c[2] + 0.5, low = r[1] < c[1] - 0.5 || r[3] > c[3] + 0.5, w = (part ? 2 * Math.max(l, rt) : l + rt) + 1, h = (low ? 2 * Math.max(u, d) : u + d) + 1, inText = e.matches("a[href]") && cs(e).display === "inline" && !!e.closest("p, li, figcaption, span"); hits.push({ where: areaOf(e), what: label(e), w, h, link: inText || undefined });
    // the ground it claims: its box with what ::before and ::after add to it
    let g = r.slice(); for (const s of ["::before", "::after"]) { const q = getComputedStyle(e, s); if (q.content === "none" || q.content === "normal" || q.position !== "absolute" || cs(e).position === "static" || q.pointerEvents === "none") continue; const l = r[0] + e.clientLeft + px(q.left), t = r[1] + e.clientTop + px(q.top), a = [l, t, l + px(q.width), t + px(q.height)]; if (a.every(isFinite)) g = [Math.min(g[0], a[0]), Math.min(g[1], a[1]), Math.max(g[2], a[2]), Math.max(g[3], a[3])]; }
    const at = cut(g, c); if (at && !inText) pads.push({ e, at, r: v });
  }
  out.buttons = hits; const pairs = [];
  for (let i = 0; i < pads.length; i++) for (let j = i + 1; j < pads.length; j++) { const a = pads[i], b = pads[j]; if (a.e.contains(b.e) || b.e.contains(a.e) || apart(a.e, b.e)) continue; const c = cut(a.at, b.at); if (c && c[2] - c[0] > 4.5 && c[3] - c[1] > 4.5) { const d = cut(a.r, b.r); pairs.push({ where: `${areaOf(a.e)} / ${areaOf(b.e)}`, what: `${label(a.e)} / ${label(b.e)}`, by: `${Math.round(c[2] - c[0])} x ${Math.round(c[3] - c[1])} px${d && d[2] - d[0] > 1.5 && d[3] - d[1] > 1.5 ? ", as drawn" : ""}` }); } }
  out.pairs = pairs; out.safe = safe;
  out.fields = [...document.body.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=range]), select, textarea")].filter(e => visible(e) && +cs(e).opacity > 0 && px(cs(e).fontSize) < 16).map(e => ({ where: areaOf(e), what: label(e), by: `${px(cs(e).fontSize)} px` }));
  // ── what scrolls ──
  const roll = []; for (const e of document.body.querySelectorAll("*")) {
    if (!visible(e)) continue; const s = cs(e), c = clipOf(e), at = c && cut(box(e), c); if (!at || at[2] - at[0] < 20 || at[3] - at[1] < 10) continue;
    for (const [axis, on, whole, own, key] of [["y", s.overflowY, e.scrollHeight, e.clientHeight, "scrollTop"], ["x", s.overflowX, e.scrollWidth, e.clientWidth, "scrollLeft"]]) {
      if (!/auto|scroll/.test(on) || whole <= own + 2) continue; const was = e[key], foot = getComputedStyle(e, "::after"), fades = s.maskImage !== "none" || s.webkitMaskImage !== "none" || (axis === "y" && foot.position === "sticky" && /gradient/.test(foot.backgroundImage));
      const inside = read.filter(w => e.contains(w.e)), line = axis === "y" ? inside.some(w => w.all[3] - w.at[3] > 3) : inside.some(w => w.all[2] - w.at[2] > 3) || [...e.querySelectorAll("button")].some(b => { const r = b.getBoundingClientRect(); return r.left < at[2] - 4 && r.right > at[2] + 4; });
      e[key] = 1e6; const last = [...e.querySelectorAll("*")].filter(q => !q.children.length && q.getClientRects().length && visible(q) && (q.textContent.trim() || q.tagName === "INPUT")).pop(), r = last && last.getBoundingClientRect(), end = !r || (axis === "y" ? r.bottom <= at[3] + 1 && r.bottom <= HH - inset[2] + 1 : r.right <= at[2] + 1), gap = r ? Math.round(axis === "y" ? at[3] - r.bottom : at[2] - r.right) : 0; e[key] = was;
      roll.push({ where: areaOf(e), what: name(e), axis, share: Math.round(100 * own / whole), px: whole - own, end, gap, hint: fades ? "fades" : line ? "a cut line" : "none" });
    }
  }
  out.scrollers = roll;
  // … and what in them a finger cannot scroll by: touch-action none, over more than a tenth of what is seen of the scroller
  const stuck = new Map(); for (const e of document.body.querySelectorAll("*")) { if (!visible(e) || !/auto|scroll/.test(cs(e).overflowY) || e.scrollHeight <= e.clientHeight + 2) continue; const c = clipOf(e), at = c && cut(box(e), c); if (!at) continue; for (const q of e.querySelectorAll("*")) { if (cs(q).touchAction !== "none" || !visible(q) || q.parentElement !== e && cs(q.parentElement).touchAction === "none") continue; const r = box(q), share = Math.min(r[2] - r[0], at[2] - at[0]) * Math.min(r[3] - r[1], at[3] - at[1]) / ((at[2] - at[0]) * (at[3] - at[1])); if (share > 0.1) put(stuck, `${areaOf(e)}|${name(q)}`, { where: areaOf(e), what: name(q), by: `${Math.round(r[2] - r[0])} x ${Math.round(r[3] - r[1])} px, ${Math.round(100 * share)} % of what is seen` }); } } out.stuck = [...stuck.values()];
  const d = document.scrollingElement; out.page = { x: Math.max(d.scrollWidth, document.body.scrollWidth) - W, y: Math.max(d.scrollHeight, document.body.scrollHeight) - HH, at: [scrollX, scrollY] };
  // ── what is written on the canvases ──
  const t0 = document.timeline.currentTime; if (window.HSO_STAGE && HSO_STAGE.scene) HSO_STAGE.scene.redraw(); await new Promise(r => setTimeout(r, 140)); const ink = [];
  for (const [cv, s, font, k, t] of window.__inked || []) { if (!s.trim() || !cv.isConnected || !visible(cv) || (cv === main && t < t0)) continue; const r = cv.getBoundingClientRect(), q = r.width ? cv.width / r.width : devicePixelRatio; ink.push([s, +((/([\d.]+)px/.exec(font) || [0, 0])[1] * k / q).toFixed(1), areaOf(cv) === "page" || cv === main ? "the picture" : areaOf(cv)]); }   // (the strip is drawn again only when it changes: all it wrote since the screen was set)
  // … and what of it runs over other writing, or lies under the page's own words and buttons. The last drawing of each canvas counts: what was written in one frame
  const last = new Map(); for (const q of window.__inked || []) { const [cv, s,,, t, b, m, a] = q; if (!b || !s.trim() || a < 0.3 || !cv.isConnected || !visible(cv) || (cv === main && t < t0)) continue; const l = last.get(cv); if (!l || t !== l.t) last.set(cv, { t, list: [] }); const L = last.get(cv); if (Math.abs(m[1]) > 0.01) continue; const r = cv.getBoundingClientRect(), k = r.width / cv.width, X = (x) => r.left + (m[0] * x + m[4]) * k, Y = (y) => r.top + (m[3] * y + m[5]) * k; L.list.push({ s, r: [X(b[0]), Y(b[1]), X(b[2]), Y(b[3])] }); }
  const clash = new Map(); for (const [cv, L] of last) { const w = cv === main ? "the picture" : areaOf(cv), l = L.list.filter((q, i, a) => !a.slice(0, i).some(p => p.s === q.s && Math.abs(p.r[0] - q.r[0]) < 1.5 && Math.abs(p.r[1] - q.r[1]) < 1.5)); L.list = l;   // (a word is drawn twice where it has an edge)
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const c = cut(l[i].r, l[j].r); if (c && c[2] - c[0] > 2 && c[3] - c[1] > 2.5) put(clash, `${w}|${l[i].s}|${l[j].s}`, { where: w, what: `${l[i].s} / ${l[j].s}`.slice(0, 80), by: `${Math.round(c[2] - c[0])} x ${Math.round(c[3] - c[1])} px` }); }
    if (cv === main) for (const q of l) { const mid = cut(q.r, [0, 0, W, HH]); if (!mid || shows(main, (mid[0] + mid[2]) / 2, (mid[1] + mid[3]) / 2) < 0.4) continue; const over = read.find(w => { if (w.e.matches(".hso-again")) return false; const c = cut(w.at, q.r); return c && c[2] - c[0] > 2 && c[3] - c[1] > 3; }) || pads.find(p => { if (p.e.matches(".hso-again")) return false; const c = cut(p.r, q.r); return c && c[2] - c[0] > 2 && c[3] - c[1] > 3; }); if (over) put(clash, `${w}|${q.s}`, { where: `${w} / ${areaOf(over.e)}`, what: `${q.s} / ${over.n ? text(over) : label(over.e)}`.slice(0, 80), by: "under the page's own" }); } }
  out.clash = [...clash.values()]; out.drawn = (last.get(main) || { list: [] }).list.map(q => q.s).slice(0, 60);
  const tiny = new Map(); for (const [s, z, w] of ink) if (z && z < 10.95) { const k = `${w}|${z}`; if (!tiny.has(k)) tiny.set(k, []); if (!tiny.get(k).includes(s)) tiny.get(k).push(s); } out.ink = [...tiny].map(([k, l]) => ({ where: k.split("|")[0], by: `${k.split("|")[1]} px`, what: l.slice(0, 7).join(", ") }));
  return out;
}
module.exports = { ruler, SCREENS, answers, HOOK };
if (require.main !== module) return;

// ───────────────────────── the states of the page ─────────────────────────
const LENSES = ["space", "aurora", "weather", "radio", "ionosphere", "events", "satellites"];
async function page(open, first) {
  const T = await open("tools/omni_cases.json", { w: first.w, h: first.h, hook: HOOK, answer: answers() });       // (a file without a page: the phone is set before the page looks at its screen)
  const js = (f, ...a) => T.js(`return (${f})(...${JSON.stringify(a)});`);
  T.screen = async (S, dpr = 1) => {
    await T.send("Emulation.setDeviceMetricsOverride", { width: S.w, height: S.h, deviceScaleFactor: dpr, mobile: true, screenWidth: S.w, screenHeight: S.h, screenOrientation: S.w > S.h ? { type: "landscapePrimary", angle: 90 } : { type: "portraitPrimary", angle: 0 } });
    await T.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await T.js("window.__inked = [];").catch(() => {}); await T.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: S.inset[0], right: S.inset[1], bottom: S.inset[2], left: S.inset[3] } }).catch((e) => { T.noInsets = e.message; });
  };
  T.finger = async (x, y) => { await T.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await wait(30); await T.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); };
  T.press = (sel) => js((s) => { const e = [...document.querySelectorAll(s)].find(e => e.checkVisibility()); if (e) e.click(); return !!e; }, sel);
  T.go = async (address) => { await T.send("Page.navigate", { url: await T.js(`return new URL(${JSON.stringify(address)}, location.origin + "/").href`) }); await wait(150); };
  T.shot = async (name) => { if (!process.env.SHOTS) return; const r = await T.send("Page.captureScreenshot", { format: "png" }); fs.mkdirSync(process.env.SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(r.data, "base64")); };
  T.measure = (S) => js(ruler, S.inset);
  await T.send("Emulation.setTimezoneOverride", { timezoneId: "America/Anchorage" });   // (what is coming stands on the reader's own clock: here it is 11:20 PM on Dec 30)
  await T.screen(first); await T.go("app.html?t=now");
  if (!await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && HSO_STAGE.scene.leoSeat() && document.querySelector('.hv-lenses button') && document.querySelector('.ng-rows b') && !document.body.classList.contains('ng-wait'))", 45e3)) throw new Error("the view does not open");
  await T.until("return /camera|THEMIS/.test(document.querySelector('.ng-key').textContent) && document.querySelectorAll('.ng-rows .wait').length === 0", 12e3); await wait(400);
  return T;
}
/** How to come to each state from the globe with nothing open, and what puts it away again. */
/** Picks a lens as a reader does: by the button Lens and its panel, which is put away again. */
const pick = async (T, k) => { await T.js("if (document.querySelector('.hv-btn').getAttribute('aria-expanded') !== 'true') document.querySelector('.hv-btn').click()"); await T.press(`.hv-lenses [data-lens=${k}]`); if (!await T.press(".hv-top .np-fold")) await T.press(".hv-btn"); };
const lens = (k) => async (T) => { await pick(T, k); await T.until(`const k = document.querySelector('.ng-key').textContent; return ${{ space: "/THEMIS|camera/", aurora: "/THEMIS|camera/", weather: "/GFS/", radio: "/D-RAP|absorp/", ionosphere: "/GloTEC/", events: "/quake/", satellites: "/station|approx/" }[k]}.test(k)`, 4000); await wait(250);
  await T.until("const b = document.body, u = b.style.getPropertyValue('--ng-v'); return (!u || /^[01][.]0*$/.test(u)) && b.classList.contains('ng-quiet') === b.classList.contains('ng-hushed')", 3000); };   // (the globe has come to its place, and the readings are gone or back)
/** A place on the globe is touched, in the part of it that nothing covers. */
const place = async (T) => { const at = await T.js("const s = HSO_STAGE.scene.leoSeat(), c = document.querySelector('#stage-body > canvas'), o = c.getBoundingClientRect(); let best = null; for (let y = s.y - s.r * 0.9; y < s.y + s.r * 0.9; y += 7) for (let x = s.x - s.r * 0.9; x < s.x + s.r * 0.9; x += 7) { const d = Math.hypot(x - s.x, y - s.y); if (d > s.r * 0.9 || document.elementFromPoint(x + o.left, y + o.top) !== c) continue; if (!best || d < best[2]) best = [x + o.left, y + o.top, d]; } return best;"); if (at) await T.finger(at[0], at[1]); await T.until("const c = document.querySelector('.ng-place'); return c && !c.hidden && c.querySelector('.ng-hrs li')", 2500); await wait(350); if (await T.js("return !!document.querySelector('.nat-card:not([hidden]), .sat-card:not([hidden])')")) await wait(200); }, away = async (T) => { await T.press(".ng-off"); await wait(80); };
// (a name that has found a better place stays where it is for a second and then goes there, over others on its way: measured after that)
const view = (k) => [async (T) => { await T.press(`.hso-row.rungs [data-rung=${k}]`); await T.until(`return HSO_STAGE.scene.rung === "${k}"`, 3000); await wait(2400); }, null];
/** The sheet (on its side: the column at the left) drawn away by its touch bar with a finger, and brought back by a touch of it. A tablet on its side, and a large one upright, have the tab of the readings there (tools/now_aside_check.js). */
const BAR = "const b = [...document.querySelectorAll('.ng-grab, .ng-edge')].find(e => e.checkVisibility({ visibilityProperty: true })), r = b && (b.matches('.ng-grab') ? b.firstElementChild : b).getBoundingClientRect(); ";
const bar = (T) => T.js(`${BAR} return b && { x: r.x + r.width / 2, y: r.y + r.height / 2, side: b.matches('.ng-edge'), away: document.body.classList.contains('ng-away') };`);
const drawn = async (T, [x, y], [dx, dy], ms = 20, end = "touchEnd") => { const touch = (type, p) => T.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] }); await touch("touchStart", [x, y]);
  // (a flick, under 10 ms a step, does not wait for the page's answer to each: a slow answer before the finger is lifted made a rest of it, and a finger that rests does not flick)
  const sent = []; for (let i = 1; i <= 10; i++) { const p = touch("touchMove", [x + dx * i / 10, y + dy * i / 10]); if (ms < 10) sent.push(p); else await p; await wait(ms); } sent.push(touch(end)); await Promise.all(sent); await wait(450); };
const hide = async (T) => { const b = await bar(T); if (b && !b.away) { const H = await T.js("return innerHeight"); await drawn(T, [b.x, b.y], b.side ? [-200, 0] : [0, H - 12 - b.y]); } }, unhide = async (T) => { const b = await bar(T); if (b && b.away) { await T.finger(b.x, b.y); await wait(450); } };
/** How far around the bar a finger still hits it: the smaller side, points. */
const reach = (T) => T.js(`${BAR} if (!b) return null; const hit = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && (e === b || b.contains(e)); }, X = Math.max(1, r.x + r.width / 2), Y = r.y + r.height / 2, go = (dx, dy) => { let n = 0; while (n < 80 && hit(X + dx * (n + 1), Y + dy * (n + 1))) n++; return n; }; return hit(X, Y) ? Math.min(go(-1, 0) + go(1, 0) + 1, go(0, -1) + go(0, 1) + 1) : 0;`);
/** The time of the globe moved off the present by so many hours, and back to the present. */
const moved = (T, hours) => T.js(`HSO_STAGE.setTime((Date.now() - HSO_STAGE.epoch) / 1000 + ${hours} * 3600)`), present = async (T) => { await T.js("HSO_STAGE.home()"); await wait(200); };
const STATES = {
  ...Object.fromEntries(LENSES.map(k => [k, [lens(k), null]])),
  "space, a place": [async (T) => { await lens("space")(T); await place(T); }, away],
  "weather, a place": [async (T) => { await lens("weather")(T); await place(T); }, away],
  "space hidden": [async (T) => { await lens("space")(T); await hide(T); }, unhide], "weather hidden": [async (T) => { await lens("weather")(T); await hide(T); }, unhide],
  "space hidden, another hour": [async (T) => { await lens("space")(T); await moved(T, -10); await hide(T); await wait(1200); }, async (T) => { await present(T); await unhide(T); }],
  // (the thin line of a quiet lens has its flag over it then, and the way back to the present beside it)
  "space, another hour": [async (T) => { await lens("space")(T); await moved(T, -10); await wait(1200); }, present],   // (Back to now over the charts)
  "weather, another hour": [async (T) => { await lens("weather")(T); await moved(T, -10); await wait(1200); }, present], "satellites, two days on": [async (T) => { await lens("satellites")(T); await moved(T, 50); await wait(1200); }, present],
  "weather hidden, another hour": [async (T) => { await lens("weather")(T); await moved(T, -10); await hide(T); await wait(1200); }, async (T) => { await present(T); await unhide(T); }],
  "a place over hidden": [async (T) => { await lens("space")(T); await hide(T); await place(T); }, async (T) => { await away(T); await wait(300); await unhide(T); }],
  "the lenses open": [async (T) => { await lens("space")(T); await T.press(".hv-btn"); await wait(250); }, async (T) => { if (!await T.press(".hv-top .np-fold")) await T.press(".hv-btn"); }],
  "the weather's settings": [async (T) => { await lens("weather")(T); await T.press(".hv-btn"); await wait(250); }, async (T) => { await T.js("const b = document.querySelector('.hv-btn'); if (b.getAttribute('aria-expanded') === 'true') b.click();"); }],
  "a reading (aurora)": [async (T) => { await lens("space")(T); await T.press(".ng-rows [data-row=aurora]"); await wait(300); }, async (T) => { await T.press(".now-panel:not([hidden]) .np-fold"); await wait(80); }],
  "a reading (24 hours)": [async (T) => { await lens("space")(T); await T.press(".ng-rows [data-row=day]"); await wait(300); }, async (T) => { await T.press(".now-panel:not([hidden]) .np-fold"); await wait(80); }],
  "the date": [async (T) => { if (!await T.press("#live-when")) await T.press(".la-date .dd-btn"); await wait(250); }, async (T) => { await T.js("const w = document.querySelector('#live-when'), b = document.querySelector('.la-date .dd-btn'); if (document.body.classList.contains('ng-when')) w.click(); else if (b.getAttribute('aria-expanded') === 'true') b.click();"); await wait(80); }],
  "About the data": [async (T) => { if (!await T.press("#la-about-btn")) await T.press("#la-info"); await wait(250); }, async (T) => { await T.js("const d = document.querySelector('#la-about'); if (d.open) d.close();"); }],
  "Magnetosphere hidden": [async (T) => { await view("mag")[0](T); await hide(T); }, unhide], "L1 hidden": [async (T) => { await view("l1")[0](T); await hide(T); }, unhide],
  Magnetosphere: view("mag"), Moon: view("moon"), L1: view("l1"), Sun: view("sun"),
};

(async () => {
  const want = (process.argv[2] || "").split(",").filter(Boolean), only = (process.env.STATES || "").split(/;/.test(process.env.STATES) ? ";" : ",").map(s => s.trim()).filter(Boolean), list = SCREENS.filter(S => !want.length || want.includes(S.name) || want.includes(S.group)); if (!list.length) { console.log(`no such size. There are: ${SCREENS.map(s => s.name).join(", ")}, and phone, side, ipad, ipadside, split`); process.exit(2); }
  const all = [], took = {}, notes = new Set(), t0 = Date.now(), broke = [], past = {};
  // four tabs side by side, each with a screen after another: a page is opened once and turned
  const lots = [[], [], [], []]; list.forEach((S, i) => lots[i % 4].push(S));
  const parts = Object.fromEntries(lots.filter(l => l.length).map((l, i) => [`lot ${i + 1}`, async (open) => {
    const T = await page(open, l[0]);
    if (!i) { notes.add(await T.js("return `the page is told: ${matchMedia('(pointer: coarse)').matches ? 'a finger' : 'A MOUSE'}, ${matchMedia('(hover: none)').matches ? 'no hover' : 'HOVER'}, ${navigator.maxTouchPoints} touches`")); if (T.noInsets) notes.add(`Chrome cannot set safe areas (${T.noInsets})`); }
    for (const S of l) {
      await T.screen(S, process.env.SHOTS ? 2 : 1); await wait(500);
      if (S.inset[3] || S.inset[2]) notes.add(await T.js("const e = document.createElement('i'); e.style.cssText = 'position: fixed; padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'; document.body.append(e); const p = getComputedStyle(e).padding; e.remove(); return `env(safe-area-inset-*) on a phone on its side: ${p}`"));
      for (const [k, [to, back]] of Object.entries(STATES)) {
        if (only.length && !only.includes(k) || /hidden, another hour/.test(k) && !await bar(T)) continue;   // (the line of that hour is beside the touch bar: none on a tablet on its side)
        try {
          if (LENSES.some(l => k.startsWith(l)) || /reading|date|lenses|settings|About|a place/.test(k)) if (await T.js("return HSO_STAGE.scene.rung !== 'leo'")) { await T.press(".hso-row.rungs [data-rung=leo]"); await T.until("return !!HSO_STAGE.scene.leoSeat()", 3000); await wait(900); }
          const t1 = Date.now(); await to(T); const t2 = Date.now(), m = await T.measure(S); if (/ hidden/.test(k) && !/place/.test(k)) m.tab = await reach(T); (took[k] ||= []).push([t2 - t1, Date.now() - t2]); all.push({ screen: S.name, group: S.group, state: k, ...m }); await T.shot(`${S.name}-${k.replace(/[^\w]+/g, "-")}`); if (back) await back(T);
        } catch (e) { broke.push(`${S.name}, ${k}: ${e.message}`); }
      }
    }
    if (T.errors.length) broke.push(`errors in the page: ${T.errors.slice(0, 3).join(" | ")}`); await T.close();
  }]));
  if (!only.length) parts.past = async (open) => {                // a moment of the past: does the page open, or stand at its gate?
    const S0 = SCREENS[0], T = await open("tools/omni_cases.json", { w: S0.w, h: S0.h, hook: HOOK, answer: () => null });
    for (const S of list) { await T.send("Emulation.setDeviceMetricsOverride", { width: S.w, height: S.h, deviceScaleFactor: 1, mobile: true }); await T.send("Page.navigate", { url: (await T.js("return location.origin")) + "/app.html?t=2024-05-11T04:00:00Z" }); await wait(120); past[S.name] = await T.until("if (!document.body || !document.querySelector('#la-gate') || document.body.classList.contains('ng-wait')) return null; return window.HSO_GATED ? 'gate' : 'opens'", 8000); }
    await T.close();
  };
  const hands = [0, 0], is = (good, what) => { hands[good ? 0 : 1]++; if (!good) console.log(`  FAIL ${what}`); };
  if (!only.length && !want.length || process.env.HANDS) parts.hands = async (open) => {       // what a finger does on a phone: each movement once
    const S0 = SCREENS.find(s => s.name === "402x714"), T = await page(open, S0), touch = (type, x, y) => T.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });
    const drag = async (x, y, dx, dy, end = "touchEnd") => { await touch("touchStart", x, y); for (let i = 1; i <= 10; i++) { await touch("touchMove", x + dx * i / 10, y + dy * i / 10); await wait(25); } await touch(end); await wait(450); };
    const see = () => T.js("const r = (s) => { const e = [...document.querySelectorAll(s)].find(e => e.checkVisibility()); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2, b.y]; }; return { grip: r('.ng-grab'), head: r('.ng-head'), strip: r('.ng-track'), time: document.querySelector('.ng-track').getAttribute('aria-valuetext'), high: document.body.classList.contains('ng-high'), key: document.body.classList.contains('ng-keyed'), lens: (document.querySelector('.hv-lenses [aria-pressed=true]') || { dataset: {} }).dataset.lens, panel: !document.querySelector('.hv-panel').hidden };");
    const a = await see(); await drag(a.strip[0], a.strip[1], 2, -130); const b = await see(); is(b.head[2] < a.head[2] - 40 && b.time === a.time, `a finger up over the strip of time draws the sheet up, and the time stays: top ${Math.round(a.head[2])} to ${Math.round(b.head[2])}, ${b.time}`);
    await drag(b.strip[0], b.strip[1], 2, 130); const c = await see(); is(Math.abs(c.head[2] - a.head[2]) < 3 && c.time === a.time, `and down again: ${Math.round(c.head[2])}`);
    await drag(c.grip[0], c.grip[1], 0, -120, "touchCancel"); const d = await see(); is(Math.abs(d.head[2] - c.head[2]) < 3, `a movement that the system takes over leaves the sheet where it was: ${Math.round(d.head[2])}`);
    await drag(c.strip[0], c.strip[1], -90, 3); const e = await see(); is(e.time !== a.time && Math.abs(e.head[2] - a.head[2]) < 3, `a finger along the strip moves the time, and the sheet stays: ${e.time}`); await T.press(".ng-back"); await wait(300);
    const on = (q) => T.js(`const b = document.querySelector(${JSON.stringify(q)}).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2];`), tap = async (q) => { const at = await on(q); await T.finger(at[0], at[1]); await wait(700); };
    await tap(".hv-btn"); const k = await see(); await tap(".hv-lenses [data-lens=weather]"); const l = await see(); is(k.panel && l.panel && l.lens === "weather", `a finger on Lens opens its panel, one on Weather chooses it, and the panel stays: ${l.lens}`);
    const seat = await T.js("const s = HSO_STAGE.scene.leoSeat(), o = document.querySelector('#stage-body > canvas').getBoundingClientRect(); return [s.x + o.left, s.y + o.top - s.r * 0.4]"); await T.finger(seat[0], seat[1]); await wait(900); const shut = await see(); is(!shut.panel, "a finger on the globe shuts it"); await T.press(".ng-place:not([hidden]) .ng-off"); await wait(300);
    // (on a slow phone the click of a touch on the globe comes when the buttons have moved already: to Lens, where that has come under the finger)
    const late = await T.js("const c = document.querySelector('#stage-body > canvas'), b = document.querySelector('.hv-btn'), p = () => !document.querySelector('.hv-panel').hidden, go = (e, E, k, o) => e.dispatchEvent(new E(k, { bubbles: true, cancelable: true, ...o })), halt = (e) => e.stopPropagation(), out = []; document.body.addEventListener('pointerdown', halt, true); go(c, PointerEvent, 'pointerdown', { pointerType: 'touch' }); go(b, MouseEvent, 'click', { detail: 1 }); out.push(p()); go(b, PointerEvent, 'pointerdown', { pointerType: 'touch' }); go(b, MouseEvent, 'click', { detail: 1 }); out.push(p()); b.click(); out.push(p()); document.body.removeEventListener('pointerdown', halt, true); return out.join();"); is(late === "false,true,false", `the click of a touch on the globe does not open Lens, and one of a touch on Lens does: ${late}`);
    await tap(".ng-cap"); const key = await see(); await T.finger(seat[0], seat[1]); await wait(700); const un = await see(); is(key.key && !un.key, "the key opens, and a finger beside it puts it away"); await T.press(".ng-place:not([hidden]) .ng-off"); await wait(300);
    await lens("events")(T); await wait(900); const low = await see(); const m = await T.js("const c = document.querySelector('#stage-body > canvas'), o = c.getBoundingClientRect(), m = HSO_STAGE.scene.nature.marks.find(m => [[0, 0], [0, -14], [0, 14], [-14, 0], [14, 0]].every(([x, y]) => document.elementFromPoint(m.x + o.left + x, m.y + o.top + y) === c)); return m && [m.x + o.left, m.y + o.top, m.name];");   // (one with room round it: Chrome gives a touch close to a button to the button)
    if (m) {
      await T.finger(m[0], m[1]); await wait(700); const card = () => T.js("const e = document.querySelector('.nat-card'); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(), b = document.querySelector('#stage-body').getBoundingClientRect(); return [Math.round(r.x), Math.round(b.right - r.right), Math.round(b.bottom - r.bottom), r.x + r.width / 2, r.y + 14, r.height];"), n = await card();
      is(n && n[0] <= 1 && n[1] <= 1 && n[2] <= 1, `an event's card lies at the foot, from edge to edge: ${n && n.slice(0, 3)}`); if (n) { await drag(n[3] - 60, n[4], 0, 120); const gone = await card(), f = await see(); is(!gone && Math.abs(f.head[2] - low.head[2]) < 3, "drawn down it is gone, and the low strip is back"); }
    } else is(false, "no event to touch");
    // a quiet lens: the low strip with the key and the line of time
    { const a = await see(); is(a.head[2] > 714 - 122, `the key and the line of time alone lie in a low strip: from ${Math.round(a.head[2])} of 714`); await drag(a.strip[0] + 30, a.strip[1], -130, 3); const b = await see(); is(b.time !== a.time && Math.abs(b.head[2] - a.head[2]) < 3, `a finger along the line moves the time, and the strip stays: ${b.time}`); await tap(".ng-back"); const c = await see(); is(c.time === a.time, `a finger on Now: the present again: ${c.time}`);
      await drag(a.strip[0], a.strip[1] - 10, 2, 60); const away = () => T.js("return document.body.classList.contains('ng-away')"); is(await away(), "a finger down over it puts the strip away"); const g = await bar(T); await T.finger(g.x, g.y); await wait(700); const d = await see(); is(!await away() && Math.abs(d.head[2] - a.head[2]) < 3, `a touch of the bar brings it back: ${Math.round(d.head[2])}`); await drag(d.grip[0], d.grip[1], 0, -200); const e = await see(); is(Math.abs(e.head[2] - a.head[2]) < 3, "drawn up it goes no higher: there is nothing more in it"); }
    await lens("space")(T); await T.press(".ng-rows [data-row=aurora]"); await wait(300); const near = await T.js("const f = document.querySelector('#ng-place'); f.value = 'fa'; f.dispatchEvent(new Event('input', { bubbles: true })); return [f.hasAttribute('list'), [...document.querySelectorAll('.ng-near button')].map(b => b.textContent).join()];"); await T.press(".ng-near button"); await wait(700);
    const town = await T.js("return [document.querySelector('.ng-det').hidden, !document.querySelector('.ng-place').hidden, document.querySelector('.ng-place').textContent.includes('Fairbanks')];"); is(!near[0] && near[1] === "Fairbanks,Fargo" && town.every(Boolean), `"fa" offers the towns that begin so, and a touch of one shows its card: ${near[1]}; ${town}`);
    if (T.errors.length) is(false, `errors in the page: ${T.errors.slice(0, 2).join(" | ")}`); await T.close();
    // a moment of the past: the phone is turned on its side and back
    const P = await open("tools/omni_cases.json", { w: 402, h: 714, hook: HOOK, answer: () => null, asks: true }), turn = (w, h) => P.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: true, screenWidth: w, screenHeight: h }), gate = () => P.js("const g = document.querySelector('#la-gate'); return g.hidden ? '' : document.querySelector('#la-gate-h').textContent;");
    await turn(402, 714); await P.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }); await P.send("Page.navigate", { url: (await P.js("return location.origin")) + "/app.html?t=2024-05-11T04:00:00Z" }); await wait(300); await P.until("return !!(document.querySelector('#la-gate') && window.HSO_STAGE && HSO_STAGE.scene)", 15e3); await wait(400);
    const up = await gate(); await turn(874, 292); await wait(500); const side = await gate(); await turn(402, 714); await wait(500); const back = await gate(); is(up === "" && side === "Turn your phone upright" && back === "", `a past moment asks for an upright phone once it is on its side, and no longer upright: "${up}", "${side}", "${back}"`);
    await P.close();
  };
  if (!only.length && !want.length || process.env.HANDS) for (const name of ["402x714", "874x292"]) parts[`away ${name}`] = async (open) => {   // the sheet drawn away, and back: upright, and on its side
    const S0 = SCREENS.find(s => s.name === name), T = await page(open, S0), side = S0.group === "side", kept = () => T.js(`return localStorage.getItem("helios-now-${side ? "column" : "sheet"}")`);
    const see = () => T.js(`const q = (s) => document.querySelector(s), vis = (s) => { const e = q(s); return !!e && e.checkVisibility({ visibilityProperty: true }); }, r = q("${side ? ".ng-edge" : ".ng-head"}").getBoundingClientRect(), s = HSO_STAGE.scene.leoSeat && HSO_STAGE.scene.leoSeat(); return { at: Math.round(${side ? "r.x" : "r.y"}), away: document.body.classList.contains("ng-away"), words: [".ng-say", ".ng-rows", "${side ? ".ng-cap" : ".ng-strip"}"].filter(vis).length, card: vis(".ng-place"), globe: s && [Math.round(s.x), Math.round(s.y), Math.round(s.r)], say: q("${side ? ".ng-edge" : ".ng-grab"}").getAttribute("aria-label") };`);
    const a = await see(), key = async (k) => { await T.js(`document.querySelector("${side ? ".ng-edge" : ".ng-grab"}").focus()`); for (const type of ["keyDown", "keyUp"]) await T.send("Input.dispatchKeyEvent", { type, key: k, code: k }); await wait(450); }; is(!a.away && a.words === 3, `${name}: it opens with its words`);
    await hide(T); const b = await see(); is(b.away && !b.words && /hidden/.test(b.say) && /hidden/.test(await kept()), `${name}: drawn away it is gone, and that is kept: ${JSON.stringify(b)}, ${await kept()}`);
    is(side ? Math.abs(b.globe[0] - S0.w / 2) < 12 : b.globe[1] - a.globe[1] > 40 && b.globe[2] >= a.globe[2], `${name}: the globe has the room: ${a.globe} to ${b.globe}`); const wide = await reach(T); is(wide >= 44, `${name}: a finger hits the bar: ${wide} points`);
    await place(T); const c = await see(); is(c.card && !c.words, `${name}: a place's card opens over it: ${JSON.stringify(c)}`);
    await away(T); await wait(500); const d = await see(); is(d.away && !d.card && d.at === b.at, `${name}: and closed it is away again: ${d.at}`);
    await T.js("window.__way = []; const go = () => { const s = HSO_STAGE.scene.leoSeat(); window.__way.push(s.x + s.y); if (window.__way.length < 90) requestAnimationFrame(go); }; go();");
    await unhide(T); const e = await see(); is(!e.away && e.at === a.at && e.words === 3, `${name}: a touch of the bar brings it back to where it was: ${a.at}, ${e.at}`);
    const way = (await T.js("return window.__way;")).filter((v, i, l) => !i || Math.abs(v - l[i - 1]) > 0.5), to = side ? 1 : -1, back = way.slice(1).filter((v, i) => (v - way[i]) * to < -1.5); is(way.length > 3 && !back.length, `${name}: the globe glides there, ${way.length} steps, and never back`);
    await hide(T); const f = await bar(T); await drawn(T, [f.x, f.y], side ? [60, 0] : [0, -40], 60); const g = await see(); is(!g.away && g.at === a.at, `${name}: and so does a short pull: ${g.at}`);
    const h = await bar(T); await drawn(T, [h.x, h.y], side ? [-70, 0] : [0, 90], 8); const i = await see(); is(side ? i.away : i.at > g.at + 20, `${name}: a flick sends it ${side ? "away" : "down"}: ${i.at}`); if (!side && !i.away) { const o = await bar(T); await drawn(T, [o.x, o.y], [0, 70], 8); const p = await see(); is(p.away, `${name}: and a second one away: ${p.at}`); }
    await T.go("app.html?t=now"); await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && HSO_STAGE.scene.leoSeat())", 30e3); await wait(500); const j = await see(); is(j.away && j.at === b.at, `${name}: the page opens as it was left: ${j.at}`);
    await key(side ? "ArrowRight" : "ArrowUp"); const k = await see(); await key(side ? "ArrowLeft" : "ArrowDown"); const l = await see(); is(!k.away && l.away, `${name}: the arrow keys bring it and take it away: ${k.at}, ${l.at}`);
    // with the readings away and the time moved one small line beside the bar says which time the globe shows; at the present there is none
    const line = () => T.js(`const q = (s) => [...document.querySelectorAll(s)].find(e => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })), box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }, e = [...document.querySelectorAll(".ng-then")].find(e => e.textContent && e.checkVisibility({ visibilityProperty: true })), b = e && box(e), bar = q("${side ? ".ng-edge" : ".ng-grab"}"), on = (o) => { const a = o && box(o); return !!a && b[0] < a[2] && a[0] < b[2] && b[1] < a[3] && a[1] < b[3]; };
      const o = b && document.elementFromPoint((b[0] + b[2]) / 2, (b[1] + b[3]) / 2); return { text: e ? e.textContent.replace(/\\s/g, " ") : "", at: b, lies: b && Object.entries({ bar: q("${side ? ".ng-edge i" : ".ng-grab i"}"), Lens: q(".hv-btn"), Timeline: q(".ng-tl"), views: q(".hso-row.rungs") }).filter(([, o]) => on(o)).map(([k]) => k).join(), hit: !!o && o.closest("button") === bar, mid: b && Math.abs((b[1] + b[3]) / 2 - (box(bar.querySelector("i"))[1] + box(bar.querySelector("i"))[3]) / 2), name: bar ? bar.getAttribute("aria-label").replace(/\\s/g, " ") : "", strip: document.querySelector(".ng-track").getAttribute("aria-valuetext") };`);
    const m0 = await line(); is(!m0.text && !/The globe shows/.test(m0.name), `${name}: at the present the bar stands alone: "${m0.text}"`);
    await key(side ? "ArrowRight" : "ArrowUp"); await moved(T, -10); await wait(300); const m1 = await line(); is(!m1.text, `${name}: with the readings there no line says the time a second time: "${m1.text}"`);
    await hide(T); const m2 = await line(), says = "Dec 30, 22:20 UTC"; is(m2.text === says && (side || m2.strip.startsWith(says)), `${name}: with the readings away it stands beside the bar: "${m2.text}", ${m2.at}${side ? "" : `; the strip of time says "${m2.strip}"`}`);   // (on its side the strip is drawn once it is opened)
    is(m2.at && m2.at[0] >= S0.inset[3] * (side ? 0 : 1) && m2.at[2] <= S0.w - S0.inset[1] && m2.at[3] <= S0.h - S0.inset[2] && !m2.lies && m2.mid < 3, `${name}: it is on the screen, in one line with the bar, and lies neither on it nor on Lens: ${m2.at}, on ${m2.lies || "nothing"}, ${m2.mid} px off`);
    is(m2.name.includes(`The globe shows ${says}.`), `${name}: a screen reader hears it with the bar: "${m2.name}"`); await T.shot(`then-${name}`);
    await moved(T, 20); await wait(300); const m3 = await line(); is(m3.text === "Tomorrow 7:20 PM AKST" && m3.name.includes("The globe shows tomorrow 7:20 PM AKST (Jan 1, 04:20 UTC).") && m3.at[0] >= S0.inset[3] * (side ? 0 : 1) && m3.at[2] <= S0.w - S0.inset[1] && !m3.lies, `${name}: and it goes with the time, a coming one on the reader's own clock: "${m3.text}", ${m3.at}, on ${m3.lies || "nothing"}; "${m3.name}"`); await T.shot(`then-coming-${name}`);
    await view("mag")[0](T); const m4 = await line(); is(!m4.text, `${name}: another view has its own time bar, and no such line: "${m4.text}"`); await T.press(".hso-row.rungs [data-rung=leo]"); await T.until("return !!HSO_STAGE.scene.leoSeat()", 3000); await wait(900);
    const m5 = await line(); is(m5.hit, `${name}: a finger hits it`); if (m5.at) await T.finger((m5.at[0] + m5.at[2]) / 2, (m5.at[1] + m5.at[3]) / 2); await wait(500); const m6 = await see(); is(!m6.away && m6.words === 3 && !(await line()).text, `${name}: a touch of it brings the readings back: ${m6.at}`);
    await hide(T); const m7 = await line(); await present(T); const m8 = await line(); is(!!m7.text && !m8.text && !/The globe shows/.test(m8.name), `${name}: back at the present it is gone: "${m7.text}", "${m8.text}"`);
    if (side) {   // the strip of time says its time itself. With a card in the column's place the line stands at the card's edge, goes with the time there too, and is gone at the present
      await moved(T, -10); await T.press(".ng-tl"); await moved(T, -9); await wait(300); const n0 = await line(); is(!n0.text && n0.strip.startsWith("Dec 30, 23:20"), `${name}: with the strip of time open there is no second line: "${n0.text}", the strip says "${n0.strip}"`); await T.press(".ng-tl"); await wait(200);
      const sea = await T.js("const s = HSO_STAGE.scene.leoSeat(), o = document.querySelector('#stage-body > canvas').getBoundingClientRect(); return [s.x + o.left + s.r * 0.2, s.y + o.top + s.r * 0.55]"); await T.finger(...sea); await T.until("return !document.querySelector('.ng-place').hidden", 2500); await wait(500);   // (south of the cameras)
      await moved(T, -12); await wait(300); const n1 = await see(), n2 = await line(), edge = await T.js("return document.querySelector('.ng-place').getBoundingClientRect().right"); is(n1.card && n2.text === "Dec 30, 20:20 UTC" && n2.name.includes(n2.text) && n2.at[0] >= edge && !n2.lies, `${name}: beside a place's card the line says the time of the globe: "${n2.text}", ${n2.at}, on ${n2.lies || "nothing"}, the card ends at ${Math.round(edge)}`);
      const n5 = await T.js("const b = document.querySelector('.ng-place .ng-off').getBoundingClientRect(), c = document.querySelector('.ng-place .ng-sky').getBoundingClientRect(), hit = (y) => { const t = document.elementFromPoint(b.x + b.width / 2, y); return !!t && !!t.closest('.ng-off'); }; let n = 0; for (let y = c.top + 0.5; y < c.top + 60; y++) if (hit(y)) n++; return [Math.round(c.bottom - 12 - b.bottom), n]"); is(n5[0] >= 0 && n5[1] >= 44, `${name}: the card's cross ends over the time of its drawn sky, and has its 44 points: ${n5}`);
      await present(T); await wait(300); const n3 = await line(), n4 = await see(); is(n4.card && !n3.text && !/The globe shows/.test(n3.name), `${name}: and it is gone at the present: "${n3.text}"`); await away(T);
    }
    if (T.errors.length) is(false, `errors in the page: ${T.errors.slice(0, 2).join(" | ")}`); await T.close();
  };
  if (!await run(parts, (name, e) => broke.push(`${name} broke: ${e && e.stack || e}`), 330e3)) return;

  // ───────────────────────── the table ─────────────────────────
  const min = (f, l) => { const v = l.map(f).filter(v => v !== undefined && v !== null && isFinite(v)); return v.length ? Math.min(...v) : null; }, uniq = (l) => { const m = new Map(); for (const x of l) { const k = `${x.where}|${x.what}`; if (!m.has(k)) m.set(k, x); } return [...m.values()]; };
  const LIVE = (m) => m.globe && LENSES.includes(m.state), rows = [], bad = {};
  for (const S of list) {
    const L = all.filter(m => m.screen === S.name); if (!L.length) continue;
    const real = uniq(L.flatMap(m => m.buttons.filter(b => !b.link).map(b => ({ ...b, state: m.state, least: Math.min(b.w, b.h) }))).sort((a, b) => a.least - b.least)), g = L.filter(LIVE), p = L.filter(m => m.globe && /a place/.test(m.state) && !/hidden/.test(m.state)), of = (k) => uniq(L.flatMap(m => m[k].map(x => ({ ...x, state: m.state }))));
    const R = bad[S.name] = { under36: real.filter(b => b.least < 36), under44: real.filter(b => b.least >= 36 && b.least < 44), pairs: of("pairs"), cut: of("cut"), words: of("over"), safe: of("safe"), fields: of("fields"), small: of("small"), ink: of("ink"), clash: of("clash"), noend: of("scrollers").filter(s => !s.end), nohint: of("scrollers").filter(s => s.hint === "none"), stuck: of("stuck"), scrollers: of("scrollers") };
    rows.push({ screen: S.name, group: S.group, is: S.is, globe: min(m => m.globe.width, g), shown: min(m => m.globe.ofScreen * 100, g), over: g.length ? Math.max(...g.map(m => m.globe.over)) : null, overSpace: (g.find(m => m.state === "space") || { globe: {} }).globe.over ?? null, overQuiet: g.some(m => m.state !== "space") ? Math.max(...g.filter(m => m.state !== "space").map(m => m.globe.over)) : null, dim: g.length ? Math.max(...g.map(m => m.globe.dim)) : null, bare: min(m => m.globe.bare, g), barePlace: min(m => m.globe.bare, p), hidden: min(m => m.globe.clear, L.filter(m => m.globe && m.tab)), tab: min(m => m.tab, L.filter(m => m.tab !== null && m.tab !== undefined)), card: p.length ? Math.min(100, ...p.flatMap(m => m.scrollers.filter(s => s.where === "the place's card" && s.axis === "y").map(s => s.share))) : null, under36: R.under36.length, under44: R.under44.length, pairs: R.pairs.length, cut: R.cut.length, words: R.words.length, safe: R.safe.length, fields: R.fields.length, small: R.small.length, smallest: min(m => min(s => parseFloat(s.by), m.small), L), ink: min(m => min(s => parseFloat(s.by), m.ink), L), clash: R.clash.length, noend: R.noend.length, nohint: R.nohint.length, stuck: R.stuck.length, sideways: Math.max(...L.map(m => m.page.x)), down: Math.max(...L.map(m => m.page.y)), past: past[S.name] || null });
  }
  const COLS = [["screen", "screen"], ["globe", "globe, px wide"], ["bare", "bare %"], ["over", "covered %"], ["overSpace", "covered, space weather"], ["overQuiet", "covered, the others"], ["dim", "dimmed %"], ["barePlace", "bare, a place"], ["hidden", "clear, hidden %"], ["tab", "its bar"], ["card", "card in sight %"], ["under36", "< 36"], ["under44", "36-43"], ["pairs", "overlap"], ["cut", "cut words"], ["words", "words on words"], ["safe", "in cutout"], ["fields", "fields < 16"], ["small", "type < 11"], ["ink", "drawn type"], ["clash", "drawn clash"], ["noend", "no end"], ["nohint", "no hint"], ["stuck", "stuck"], ["sideways", "sideways"], ["past", "a past date"]];
  const show = (v) => (v === null || v === undefined ? "-" : String(v)), wide = COLS.map(([k, h]) => Math.max(h.length, ...rows.map(r => show(r[k]).length)));
  console.log(`${SITE === path.resolve(HERE) ? "this site" : SITE}, a ${DAY} day, ${all.length} pictures of the page in ${Math.round((Date.now() - t0) / 1000)} s\n`); for (const n of notes) console.log(n);
  console.log(`\n${COLS.map(([, h], i) => h.padStart(wide[i])).join("  ")}`); for (const r of rows) console.log(COLS.map(([k], i) => show(r[k]).padStart(wide[i])).join("  "));
  console.log("\nbare: of the whole globe, what nothing covers, in the worst lens. covered: of the globe above the strip and the lines, what words, keys and buttons cover. dimmed: of the same, what lies under a dark ground behind words. clear, hidden: of the globe on the screen, what no panel covers with the sheet drawn away. its bar: what a finger hits of it then, points. card in sight: of a place's card, what is seen without scrolling. < 36, 36-43: buttons, points a finger hits.\ndrawn type: the smallest on the canvases, px. drawn clash: words drawn on the picture or the strip that meet others. no end: a scroller whose last line stays hidden. no hint: one that nothing shows to go on. stuck: parts of a scroller by which a finger cannot scroll it.");
  const most = process.env.LIST ? 1e9 : 7, groups = [...new Set(list.map(S => S.group))], SAY = { under36: "smaller than 36 points to a finger", pairs: "two buttons share ground", cut: "words cut off", words: "words over words", safe: "under the cutout or the home bar", fields: "a field with type under 16 px (Safari zooms)", small: "type under 11 px", clash: "drawn words over one another, or under the page's own", noend: "the end of a scroller cannot be seen", nohint: "nothing says that it goes on", stuck: "a finger that starts there does not scroll" };
  for (const g of groups) { console.log(`\n── ${g} ──`); for (const [k, what] of Object.entries(SAY)) { const l = uniq(list.filter(S => S.group === g && bad[S.name]).flatMap(S => bad[S.name][k].map(x => ({ ...x, screen: S.name })))); if (l.length) console.log(`${what}: ${l.length}\n${l.slice(0, most).map(x => `   ${x.where}: ${x.what}${x.w !== undefined ? ` (${x.w} x ${x.h}${x.by ? `, ${x.by}` : ""})` : x.by ? ` (${x.by})` : x.axis ? ` (${x.axis}, ${x.share} % in sight, hint: ${x.hint})` : ""} [${x.screen}, ${x.state}]`).join("\n")}${l.length > most ? `\n   and ${l.length - most} more (LIST=1)` : ""}`); } }
  if (process.env.TIMES) for (const [k, l] of Object.entries(took)) console.log(`${k.padEnd(22)} to it ${Math.round(l.reduce((a, b) => a + b[0], 0) / l.length)} ms, measured ${Math.round(l.reduce((a, b) => a + b[1], 0) / l.length)} ms`);
  if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify({ rows, bad, all }, null, 1));

  // ───────────────────────── the limits ─────────────────────────
  const file = process.env.LIMITS || path.join(__dirname, "mobile_limits.json"); let fails = 0, passes = 0;
  if (file !== "none" && fs.existsSync(file)) {
    const L = JSON.parse(fs.readFileSync(file, "utf8")); console.log("");
    for (const r of rows) for (const [k, lim] of Object.entries({ ...L.all, ...L[r.group], ...L[r.screen] })) { if (r[k] === null || r[k] === undefined) continue; const good = "is" in lim ? r[k] === lim.is : r[k] >= (lim.least ?? -Infinity) && r[k] <= (lim.most ?? Infinity); if (good) passes++; else { fails++; console.log(`  FAIL ${r.screen}: ${lim.says || k}: ${r[k]}, ${"is" in lim ? `should be ${lim.is}` : lim.least !== undefined ? `at least ${lim.least}` : `at most ${lim.most}`}`); } }
  } else console.log("\nno limits: nothing is held to them");
  passes += hands[0]; fails += hands[1];
  for (const b of broke) { fails++; console.log(`  FAIL ${b}`); }
  console.log(`mobile_check: ${passes} passed, ${fails} failed`); process.exitCode = fails ? 1 : 0;
})();

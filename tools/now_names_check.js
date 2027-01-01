#!/usr/bin/env node
/* The names on the present's globe (app.html?t=now) while it is turned, zoomed and played, in a real browser with made-up answers: every name of a line, of a town and of a
 * camera is followed from frame to frame, and held against the place on the ground that it belongs to.
 *   node tools/now_names_check.js [a part's name]          needs Chrome (else it says so and passes). No request leaves this computer.
 *   REPORT=file.json writes what was measured.            SITE=folder looks at another copy of the site.
 *
 * What is followed is what is drawn, not what the page says of itself: the texts written on the figure, and the pictures of texts laid on it.
 *   jump      a name is drawn more than 2 px from where the frame before had it beside its place, that place having moved with the globe
 *   side      a jump to the other side of its place
 *   flicker   a name is gone and back within a second
 *   crawl     the dashes and the dots of a line are read off the picture along its place on the ground, before and after small turns: they have to be at the same places
 */
"use strict";
const path = require("path"), SITE = process.env.SITE ? path.resolve(process.env.SITE) : path.join(__dirname, "..");
const { run, wait } = require(path.join(SITE, "tools/page.js")), sets = require("./conditions_sets.js"), fs = require("fs"), real = Date.now.bind(Date);
let passes = 0, fails = 0;
const report = {}, ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const ahead = (p, v) => (/k-index-forecast/.test(p) ? v.map((r, i) => ({ 23: { ...r, kp: 4.67 }, 24: { ...r, kp: 6 }, 25: { ...r, kp: 5.33 } })[i] || r) : v);
/** An oval as uneven as NOAA's own: each few degrees of longitude its edge lies a degree or two farther out or in. */
const rough = (p, v) => {
  v = ahead(p, v);
  if (!/ovation/.test(p)) return v;
  const at = new Map(v.coordinates.map(([lon, lat, c]) => [lon * 1000 + lat, c])), off = (lon) => Math.round(1.6 * Math.sin(lon / 5.1) + 1.3 * Math.sin(lon / 2.3 + 1));
  return { ...v, coordinates: v.coordinates.map(([lon, lat, c]) => [lon, lat, Math.abs(lat) > 85 ? c : Math.min(99, Math.round(2.4 * (at.get(lon * 1000 + lat - Math.sign(lat) * off(lon)) ?? c)))]) };
};

/** In the page, before its own scripts: the recorder. __rec.go() starts it; __rec.take() gives its frames and stops it. */
const RECORDER = `(() => {
  let L; Object.defineProperty(window, "NowLight", { configurable: true, get: () => L, set(v) { L = { ...v, create: (h) => { const l = v.create(h), { under, over } = l.layer;
    l.layer.under = (ctx, V, ...a) => { R.V = window.__view = V; R.cv = ctx.canvas; R.list = []; R.corners = []; R.t0 = performance.now(); return under(ctx, V, ...a); };
    l.layer.over = (ctx, V, ...a) => { const t = performance.now(); over(ctx, V, ...a); const end = performance.now();
      if (R.on) R.frames.push({ t: t, over: end - t, all: end - R.t0, view: { e: [...V.e], r: V.r, right: [...V.right], down: [...V.down], toward: [...V.toward] }, names: R.list, corners: R.corners, marks: (window.HSO_STAGE.scene.stationMarks || []).map(m => [m.code.toUpperCase(), m.x, m.y]),
        own: l.names ? l.names().map(n => ({ text: n.text, at: n.at, x: n.x, y: n.y, alpha: n.alpha })) : null, lines: l.drawn && l.drawn() && !l.names ? ["outline", "sight"].map(k => { const s = V.lat < 0 ? -1 : 1, d = l.drawn()[k][s]; return d ? [...d].map(v => s * v) : null; }) : null });
      R.V = null; };
    return (window.__light = l); } }; } });
  const R = window.__rec = { on: false, frames: [], V: null, go() { this.frames = []; this.on = true; }, take() { this.on = false; const f = this.frames; this.frames = []; return f; } };
  const C = CanvasRenderingContext2D.prototype, fill = C.fillText, image = C.drawImage;
  const note = (ctx, text, x, y) => { const m = ctx.getTransform(), k = m.a, a = ctx.globalAlpha, X = m.a * x + m.e, Y = m.d * y + m.f, was = R.list[R.list.length - 1]; if (a > 0.004 && !(was && was[0] === text && was[1] === X / k && was[2] === Y / k)) R.list.push([text, X / k, Y / k, a]); };
  C.fillText = function (s, x, y, ...a) {
    s = String(s);
    if (R.V && this.canvas === R.cv) { const w = this.measureText(s).width, al = this.textAlign; const m = this.getTransform(); R.corners.push([s, m.a * x + m.e, m.d * y + m.f]); note(this, s, al === "center" ? x : al === "right" || al === "end" ? x - w / 2 : x + w / 2, y); } else this.canvas.__says = s;
    return fill.call(this, s, x, y, ...a);
  };
  C.drawImage = function (im, ...a) { if (R.V && this.canvas === R.cv && im.__says && a.length === 4) { const m = this.getTransform(); R.corners.push([im.__says, m.a * a[0] + m.e, m.d * a[1] + m.f]); note(this, im.__says, a[0] + a[2] / 2, a[1] + a[3] / 2); } return image.call(this, im, ...a); };
})();`;

const HEAD = (shift) => `(() => { const R = Date, r0 = R.now.bind(R); window.Date = class extends R { constructor(...a) { super(...(a.length ? a : [r0() + ${shift}])); } static now() { return r0() + ${shift}; } }; })();`;
async function present(open, { set = "storm", w = 1440, h = 813, fix = null, calm = false, hm = "03:10" } = {}) {
  const start = Date.parse(`2026-12-28T${hm}:20Z`), shift = start - real(); Date.now = () => start; const a = sets.open(set); Date.now = real;
  const P = await open("app.html?t=now", { w, h, hook: HEAD(shift) + RECORDER + (calm ? `{ const m = window.matchMedia.bind(window); window.matchMedia = (q) => /reduced-motion/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : m(q); }` : ""),
    answer: async (url) => { const u = new URL(url); if (/ucalgary|aurorax|open-meteo|gsfc\.nasa\.gov$/.test(u.hostname) && !/DONKI/.test(url)) return null; let v = await a(url); if (v === undefined || v === "fail" || v === "stall") return null; if (fix) v = fix(u.pathname, v); return { body: typeof v === "string" ? v : JSON.stringify(v), type: "application/json" }; } });
  await P.until("return !!(window.HSO_STAGE && window.__light && document.querySelector('.ng-track canvas') && window.__light.lines().length)"); await wait(2500);
  P.frame = () => P.js("await new Promise(r => requestAnimationFrame(r))");
  const move = (type, x, y, more = {}) => P.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...more });
  /** Drags the globe as a hand does, dx and dy px in n frames, and waits for it to come to rest. */
  P.drag = async (dx, dy, n, rest = 900, from = [900, 420]) => {
    await P.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from[0], y: from[1], button: "none" }); await move("mousePressed", ...from);
    for (let i = 1; i <= n; i++) { const u = i / n, e = u * u * (3 - 2 * u); await move("mouseMoved", from[0] + dx * e, from[1] + dy * e); await P.frame(); }
    await move("mouseReleased", from[0] + dx, from[1] + dy); await wait(rest);
  };
  P.wheel = async (dy, n, rest = 900, at = [900, 420]) => { for (let i = 0; i < n; i++) { await P.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: at[0], y: at[1], deltaX: 0, deltaY: dy }); await P.frame(); } await wait(rest); };
  P.record = async (f) => { await P.js("__rec.go()"); await f(); return P.js("return __rec.take()"); };
  P.towns = new Map((await P.js("return AURORA_NOW.TOWNS")).map(t => [t[0], [t[1], t[2]]]));
  return P;
}

const DEG = Math.PI / 180, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const project = (v, [lat, lon]) => { const c = Math.cos(lat * DEG), p = [c * Math.cos(lon * DEG), c * Math.sin(lon * DEG), Math.sin(lat * DEG)]; return [v.e[0] + v.r * dot(p, v.right), v.e[1] + v.r * dot(p, v.down), dot(p, v.toward)]; };
const KINDS = { town: (s, T) => T.has(s), camera: (s) => /^[A-Z]{4}( |$)/.test(s), line: (s) => /overhead|may be seen|forecast|oval/.test(s) };
/** Follows every name through the frames: { kind: { names, jumps, sides, most (px), flickers, list } }. */
function follow(frames, towns, calm = false) {
  const out = {}, live = new Map(), gone = new Map();
  let moved = -Infinity;
  for (const k of Object.keys(KINDS)) out[k] = { names: new Set(), seen: 0, jumps: 0, sides: 0, most: 0, flickers: 0, list: [] };
  const kind = (s) => Object.keys(KINDS).find(k => KINDS[k](s, towns));
  frames.forEach((f, n) => {
    const now = new Map(), before = frames[n - 1], rest = () => calm && f.t - moved > 240;   // (without fades a name at rest goes to a better place in one step)
    if (!before || JSON.stringify(before.view) !== JSON.stringify(f.view)) moved = f.t;
    for (const [text, x, y, alpha] of f.names) {
      const k = kind(text); if (!k || alpha < 0.05) continue;
      const key = text.replace(/ (cloudy|saturated|bright sky)$/, ""), S = out[k], place = () => {   // the place it belongs to: the town, the camera, the point of its line
        if (k === "town") return { at: towns.get(text) };
        if (k === "camera") return { mark: key };
        const own = f.own && f.own.filter(o => o.text === text && Math.hypot(o.x - x, o.y - y) < 1).pop();
        if (own) return { at: own.at };
        let best = null; for (const line of f.lines || []) if (line) line.forEach((lat, lon) => { if (lat === null || !isFinite(lat)) return; const q = project(f.view, [lat, lon]), d = Math.hypot(q[0] - x, q[1] - y); if (q[2] > 0 && (!best || d < best.d)) best = { d, at: [lat, lon] }; });
        return best;
      }, where = (p) => (p && p.at ? project(f.view, p.at) : p && f.marks.find(m => m[0] === p.mark)?.slice(1));
      const was = (live.get(key) || []).filter(o => !o.used).map(o => { const q = where(o.place); return q && { o, d: Math.hypot(q[0] + o.off[0] - x, q[1] + o.off[1] - y), dx: q[0] + o.off[0] - x, q }; }).filter(Boolean).sort((a, b) => a.d - b.d)[0];
      S.names.add(key); S.seen++;
      let p = place(), q = where(p), at = q ? [q[0], q[1]] : [x, y];
      if (was) {
        was.o.used = true;
        const solid = Math.min(alpha, was.o.alpha) > 0.05; S.most = Math.max(S.most, solid && !rest() ? was.d : 0);
        if (solid && was.d > 2 && !rest()) { S.jumps++; const side = Math.abs(was.dx) > 8 && Math.sign(x - at[0]) !== Math.sign(was.o.off[0]); if (side) S.sides++; S.list.push(`${n}: ${key} ${was.d.toFixed(0)} px${side ? ", other side" : ""}`); }
        else if (was.d <= 2) { p = was.o.place; at = was.q; }                    // it keeps its place
      } else if (!live.has(key) && gone.has(key) && f.t - gone.get(key) < 1000) { S.flickers++; S.list.push(`${n}: ${key} back after ${(f.t - gone.get(key)).toFixed(0)} ms`); }
      if (!now.has(key)) now.set(key, []);
      now.get(key).push({ place: p, off: [x - at[0], y - at[1]], alpha });
    }
    for (const k of live.keys()) if (!now.has(k)) gone.set(k, f.t);
    live.clear(); for (const [k, v] of now) live.set(k, v);
  });
  for (const S of Object.values(out)) S.names = S.names.size;
  return out;
}
const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1), pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))];
/** The check of one run: no jump, no flicker of any name. */
function judge(name, frames, P, least = 20, calm = false) {
  const F = follow(frames, P.towns, calm), ms = frames.map(f => f.over), all = frames.map(f => f.all);
  report[name] = { frames: frames.length, over: { mean: +mean(ms).toFixed(2), p95: +pct(ms, 0.95).toFixed(2) }, globe: { mean: +mean(all).toFixed(2), p95: +pct(all, 0.95).toFixed(2) }, ...Object.fromEntries(Object.entries(F).map(([k, S]) => [k, { ...S, most: +S.most.toFixed(1), list: S.list.slice(0, 400) }])) };
  ok(frames.length >= least, `${name}: ${frames.length} frames were drawn`);
  for (const [k, S] of Object.entries(F)) {
    ok(!S.jumps, `${name}: ${S.jumps} jumps of a ${k}'s name, ${S.sides} to its other side, up to ${S.most.toFixed(0)} px: ${S.list.slice(0, 4).join("; ")}`);
    ok(!S.flickers, `${name}: ${S.flickers} times a ${k}'s name was gone and back within a second: ${S.list.filter(s => /back/.test(s)).slice(0, 4).join("; ")}`);
  }
  return F;
}

/** NOAA's next forecast comes: the one there is, a degree nearer the equator. */
const NEWS = `const N = HSO_NOW.data, g = N.aurora, p = new Uint8Array(g.p.length); for (let i = 0; i < 360; i++) for (let a = 0; a <= 180; a++) p[i * 181 + a] = g.p[i * 181 + Math.max(0, Math.min(180, a + (a > 90 ? 1 : -1)))]; N.aurora = { ...g, p, obs: g.obs + 5 * 6e4, at: g.at + 5 * 6e4 }; window.dispatchEvent(new Event("hso-now"));`;
const lineWords = (frames) => [...new Set(frames.flatMap(f => f.names.filter(n => KINDS.line(n[0]) && n[3] > 0.05).map(n => n[0])))];
/** How light the figure is along a line on the ground, every tenth of a degree of longitude where it is in the free part of it: { longitude: 0–255 }. */
const ALONG = (what) => `const l = __light, V = window.__view, s = V.lat < 0 ? -1 : 1, d = l.drawn(), L = ((d.line && d.line[s]) || { sight: d.sight[s] }).${what}, cv = document.querySelector(".stage-hso > canvas"), k = cv.width / cv.clientWidth, im = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height), out = {};
  for (let q = 0; q < 3600; q++) { const i = Math.floor(q / 10), u = q / 10 - i, a = L[i], b = L[(i + 1) % 360], c = L[(i + 359) % 360], e = L[(i + 2) % 360]; if (![a, b, c, e].every(v => v !== null && isFinite(v))) continue;
    const la = a + (b - a) * u, p = V.at(s * la, q / 10); if (p[2] < 0.5 || p[0] < 480 || p[0] > 1050 || p[1] < 170 || p[1] > 520) continue;
    let top = 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const o = 4 * ((Math.round(p[1] * k) + y) * cv.width + Math.round(p[0] * k) + x); top = Math.max(top, Math.min(im.data[o], im.data[o + 1], im.data[o + 2])); } out[q] = top; } return out;`;
const alike = (a, b) => { const K = Object.keys(a).filter(k => k in b), m = (o) => K.reduce((s, k) => s + o[k], 0) / K.length, ma = m(a), mb = m(b); let x = 0, y = 0, z = 0; for (const k of K) { x += (a[k] - ma) * (b[k] - mb); y += (a[k] - ma) ** 2; z += (b[k] - mb) ** 2; } return { n: K.length, r: x / Math.sqrt(y * z || 1) }; };

const PARTS = {
  async slow(open) { const P = await present(open, { fix: rough }); judge("a slow turn, 300 px in 60 frames", await P.record(() => P.drag(-300, 60, 60)), P); ok(!P.errors.length, `no error: ${P.errors}`); await P.close(); },
  async fast(open) { const P = await present(open, { fix: rough }); judge("a fast turn, 300 px in 15 frames, there and back", await P.record(async () => { await P.drag(300, -40, 15, 120); await P.drag(-300, 40, 15); }), P); await P.close(); },
  async zoom(open) { const P = await present(open, { fix: rough }); judge("the wheel, in and out", await P.record(async () => { await P.wheel(-40, 20, 700); await P.wheel(40, 20); }), P); await P.close(); },
  async near(open) { const P = await present(open, { set: "quiet", fix: rough }); await P.js("document.querySelector('[data-hemi=cameras]').click()"); await wait(1600); await P.wheel(-40, 12, 900); judge("close in on the cameras, turned", await P.record(() => P.drag(-240, -90, 60)), P); await P.close(); },
  async play(open) { const P = await present(open, { fix: rough }); judge("the play button, eight seconds", await P.record(async () => { await P.js("document.querySelector('.ng-play').click()"); await wait(8000); await P.js("document.querySelector('.ng-play').click()"); await wait(900); }), P); await P.close(); },
  async calm(open) {                                         // the reader asked for less motion: nothing fades, and all the rest is as calm
    const P = await present(open, { fix: rough, calm: true }), F = await P.record(async () => { await P.drag(-300, 60, 40); await P.wheel(-40, 12, 1800); }); judge("less motion, turned and zoomed", F, P, 20, true);
    ok(F.every(f => f.names.every(n => n[3] > 0.99)), "less motion: no name is half there"); await P.close();
  },
  async news(open) {                                         // NOAA's next forecast comes, at rest and while a hand is on the globe
    const P = await present(open, { set: "quiet", fix: rough }), a = await P.record(async () => { await P.js(NEWS); await wait(2600); }); judge("the next forecast, at rest", a, P, 5);
    const b = await P.record(() => P.drag(-160, 20, 50, 0)), n = lineWords(b).length; ok(n > 0, "a turn with a line's name in sight");
    const c = await P.record(async () => { const d = P.drag(160, -20, 60, 0); await wait(350); await P.js(NEWS); await d; }); judge("the next forecast, in a turn", c, P);
    const words = (k) => lineWords(c).filter(s => k.test(s)); ok(words(/reach|overhead/).length <= 1 && words(/seen from/).length <= 1, `no words change while a hand is on the globe: ${lineWords(c)}`); await P.close();
  },
  async sharp(open) {                                        // at rest on whole pixels, also of a display with two to the point
    for (const dpr of [1, 2]) {
      const P = await present(open, { fix: rough }); await P.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 813, deviceScaleFactor: dpr, mobile: false }); await wait(900); await P.drag(-90, 31, 12, 1500);
      const F = await P.record(async () => { await P.js("HSO_STAGE.scene.redraw()"); await wait(200); }), at = F[F.length - 1].corners.filter(c => KINDS.town(c[0], P.towns) || KINDS.line(c[0])), off = at.filter(c => [c[1], c[2]].some(v => Math.abs(v - Math.round(v)) > 0.01));
      ok(at.length > 10 && !off.length, `at rest every name stands on whole pixels, ${dpr} to the point: ${off.length} of ${at.length} do not, ${JSON.stringify(off.slice(0, 2))}`); await P.close();
    }
  },
  async title(open) {                                        // no name beside the title, on the dark ground of the words
    const P = await present(open, { set: "quiet", fix: (p, v) => (/k-index-forecast/.test(p) ? v.map((r, i) => ({ 16: { ...r, kp: 4.67 }, 17: { ...r, kp: 4.33 } })[i] || r) : v), w: 1440, h: 860, hm: "03:24" }), there = []; let n = 0;
    await P.js("const f = document.querySelector('#ng-place'); f.value = '51.8, -120.5'; f.form.requestSubmit()"); await wait(1500);
    await P.js("HSO_STAGE.scene.setLeo({ look: { lat: 57, lon: -102 }, still: true })"); await wait(500);
    for (let i = 0; i < 9; i++) { await P.wheel(-20, 3, 1900, [792, 387]); const q = await P.js("const t = document.querySelector('.ng-top').getBoundingClientRect(), b = document.querySelector('.stage-hso > canvas').getBoundingClientRect(); return __light.named().map(n => [n.text, n.box[0] + b.x < t.right && n.box[1] + b.y < t.top])"); n += q.length; there.push(...q.filter(v => v[1]).map(v => v[0])); }
    ok(n > 5 && !there.length, `no name of a line stands beside the title: ${n} names, there: ${there}`); ok(!P.errors.length, `no error: ${P.errors}`); await P.close();
  },
  async words(open) {                                        // a line's name is short, pointing at the line says it all; and no name stands on the solid line but its own
    for (const [w, h] of [[1440, 813], [390, 844]]) {
      const P = await present(open, { set: "quiet", w, h, fix: w > 800 ? rough : (p, v) => (/ovation/.test(p) ? sets.ovation(Date.parse(v["Observation Time"]) + 18e4, 52, 45, 9) : ahead(p, v)) }); await wait(700);
      const N = await P.js(`const l = __light, V = window.__view, s = V.lat < 0 ? -1 : 1, d = l.drawn(), O = d.outline[s], on = []; for (let i = 0; i < 360; i++) if (O[i] !== null && isFinite(O[i])) { const p = V.at(s * O[i], i); if (p[2] > 0) on.push(p); }
        return l.names ? l.names().filter(n => n.line && n.stays).map(n => ({ line: n.line, text: n.text, box: n.box, onSolid: on.some(p => p[0] > n.box[0] && p[0] < n.box[0] + n.box[2] && p[1] > n.box[1] && p[1] < n.box[1] + n.box[3]) })) : [];`);
      ok(N.length > 0 && N.every(n => n.text.split(/\s+/).length <= (n.line === "ahead" ? 8 : 6)), `${w} px: the lines' names are short: ${N.map(n => n.text).join(" | ") || "none"}`);
      ok(N.length > 0 && N.every(n => n.line === "over" || !n.onSolid), `${w} px: only its own name stands on the solid line: ${N.filter(n => n.line !== "over" && n.onSolid).map(n => n.text)}`);
      if (w > 800) for (const n of N) {
        await P.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: n.box[0] + n.box[2] / 2 + (await P.js("return document.querySelector('.stage-hso > canvas').getBoundingClientRect().left")), y: n.box[1] + n.box[3] / 2 + (await P.js("return document.querySelector('.stage-hso > canvas').getBoundingClientRect().top")) }); await wait(150);
        const t = await P.js("return document.querySelector('.stage-hso > canvas').title || document.querySelector('.stage-hso').title"); ok(t.length > n.text.length + 8 && /\.$/.test(t), `pointing at "${n.text}" says: ${t || "nothing"}`);
      }
      await P.close();
    }
  },
  async dashes(open) {
    for (const [what, set] of [["sight", "storm"], ["sight", "quiet"]]) {
      const P = await present(open, { set, fix: set === "quiet" ? (p, v) => (/k-index/.test(p) ? v : rough(p, v)) : null }); await P.drag(-30, 0, 6, 900); let was = await P.js(ALONG(what)), least = 1, n = 0;
      for (let i = 0; i < 4; i++) { await P.drag(-45, 6, 6, 900); const is = await P.js(ALONG(what)), q = alike(was, is); least = Math.min(least, q.r); n = q.n; was = is; }
      report[`dashes, ${set}`] = { least: +least.toFixed(2), n }; ok(n > 100 && least > 0.5, `${set}: the dashes keep their places on the ground when the globe is turned: alike by ${least.toFixed(2)} at the least, read at ${n} places`); await P.close();
    }
  },
};
if (require.main === module) {
  const pick = process.argv[2], jobs = {}, line = []; let busy = 0;
  for (const n of pick ? pick.split(",") : Object.keys(PARTS)) jobs[n] = async (open) => { while (busy >= 3) await new Promise(r => line.push(r)); busy++; try { await PARTS[n](open); } finally { busy--; const f = line.shift(); if (f) f(); } };
  run(jobs, (name, e) => ok(false, `${name}: ${e.message}`), 300e3).then(() => { if (process.env.REPORT) fs.writeFileSync(process.env.REPORT, JSON.stringify(report, null, 1)); console.log(`${passes} checks passed, ${fails} failed`); process.exitCode = fails ? 1 : 0; });
}
module.exports = { present, follow, rough, ahead, RECORDER, ALONG, NEWS, run, wait };

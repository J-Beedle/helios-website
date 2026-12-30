/* Helios Live zoomed far into the magnetosphere, in headless Chrome (tools/page.js), with made-up orbits for an answer. No request leaves this computer.
 * What the site's owner found on 2026-12-29, and what is so since:
 *   - What a frame gives the browser to draw does not grow with the zoom: at 60× it was over a million px of dashed line, nearly all of it off the figure.
 *   - MMS's mark is on MMS's orbit, at every zoom and time (it was the orbit of another revolution, with its places rounded).
 *   - MMS1–4 have a mark, a name, a click and a card of their own where they are apart on the figure, and one where they are not, without a flicker between.
 *   - Near the end of its positions MMS has one revolution drawn, not two beside each other.
 *   - The small formation figure shows four dots also where three of them are close together and the fourth is far off.
 *   - The field lines are off at every opening of the page, whatever was picked on an earlier visit.
 *
 *   node tools/zoom_page_check.js        (without Chrome it says so and passes; $CHROME names another one)
 */
"use strict";
const { run, wait } = require("./page.js");
let passes = 0, fails = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
const eq = (v, ref, what) => ok(JSON.stringify(v) === JSON.stringify(ref), `${what}: ${JSON.stringify(v)} for ${JSON.stringify(ref)}`);

// ── MMS1–4 on an orbit of 1.2 by 12 Earth radii, whose apogee turns by a degree a day, near its apogee at noon ──
const RE = 6371.2, AT = "2024-05-11T06:10:00Z", T0 = Date.parse(AT);
const ORBIT = `(ms) => { const a = 6.6 * ${RE}, e = 10.8 / 13.2, n = Math.sqrt(398600.4418 / a ** 3), M = n * (ms - ${T0}) / 1000 + 2.7; let E = M; for (let k = 0; k < 60; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = -a * (Math.cos(E) - e), y = -a * Math.sqrt(1 - e * e) * Math.sin(E), w = -Math.PI / 180 * (ms - ${T0}) / 864e5; return [x * Math.cos(w) - y * Math.sin(w), x * Math.sin(w) + y * Math.cos(w), 0.25 * y]; }`;
const orbit = eval(ORBIT), plus = (p, d) => p.map((v, i) => v + d[i]);
const FLIGHT = {
  tight: (n, ms) => plus(orbit(ms), [[0, 0, 0], [10, 0, 0], [5, 8, 0], [5, 3, 8]][n - 1]),            // the tetrahedron, 10 km a side
  loose: (n, ms) => plus(orbit(ms), [[0, 0, 0], [6, 22, 0], [2, 5, 3], [4, 14, 6]][n - 1]),           // their orbits part at 60×, their marks do not
  wide: (n, ms) => plus(orbit(ms), [[0, 0, 0], [40, 90, 0], [-60, 60, 30], [30, 150, 60]][n - 1]),    // both part
  pearls: (n, ms) => orbit(ms - [0, 20, 78, 156][n - 1] * 60e3),                                       // a string of pearls: minutes to hours behind each other
  far: (n, ms) => (n < 4 ? plus(orbit(ms), [[0, 0, 0], [120, 60, 0], [-40, 90, 60]][n - 1]) : plus(orbit(ms), [9000, -14000, 9000])),   // three together and one far away
};
/** NASA's answers: MMS's positions and frames, and nothing else. */
const answers = (kind, last = Infinity) => (address) => {
  const u = new URL(address), q = u.searchParams, M = /^MMS(\d)_MEC/.exec(q.get("id") || ""); if (!/\/data$/.test(u.pathname)) return null;
  const NONE = { body: JSON.stringify({ HAPI: "2.0", status: { code: 1201, message: "OK - no data for time range" } }) }; if (!M) return NONE;
  const names = (q.get("parameters") || "").split(","), a = Date.parse(q.get("time.min")), b = Date.parse(q.get("time.max")), rows = [];
  for (let t = Math.ceil(a / 3e4) * 3e4; t < Math.min(b, last); t += 3e4) {
    const c = Array(17).fill(0), w = t / 864e5 * 2 * Math.PI; c[0] = 10; c[1] = 2; c[4] = Math.sin(w / 2); c[5] = Math.cos(w / 2); c[9] = c[16] = 1; FLIGHT[kind](+M[1], t).forEach((v, i) => { c[10 + i] = v.toFixed(3); });
    rows.push([new Date(t).toISOString(), ...(names.length > 3 ? c : c.slice(10, 13))].join(","));
  }
  return { body: rows.join("\n") + "\n" };
};

// ── in the page: what a frame draws, and the reader's hand ──
const HOOK = `{ let v; Object.defineProperty(window, "HSOView", { configurable: true, get: () => v, set(f) { v = function (o) { window.__o = o; const was = o.onMMS; o.onMMS = (n, t) => { (window.__opened = window.__opened || []).push(n); }; return (window.__scene = f(o)); }; Object.assign(v, f); } }); }
(() => { const C = CanvasRenderingContext2D.prototype, now = new WeakMap(), of = (c) => now.get(c) || now.set(c, []).get(c), I = window.__ink = { lines: [], dots: [], on: false };
  const wrap = (k, f) => { const was = C[k]; C[k] = function (...a) { if (I.on && this.canvas.isConnected) f(this, a); return was.apply(this, a); }; };
  wrap("beginPath", (c) => now.set(c, [])); wrap("moveTo", (c, a) => of(c).push([a])); const add = (c, p) => { const s = of(c); if (!s.length) s.push([]); s[s.length - 1].push(p); };
  wrap("lineTo", (c, a) => add(c, a)); wrap("arc", (c, a) => { of(c).arc = a; });
  wrap("quadraticCurveTo", (c, [cx, cy, x, y]) => { const s = of(c), p = s[s.length - 1].at(-1); for (let i = 1; i <= 24; i++) { const t = i / 24, u = 1 - t; add(c, [u * u * p[0] + 2 * u * t * cx + t * t * x, u * u * p[1] + 2 * u * t * cy + t * t * y]); } });
  wrap("bezierCurveTo", (c, [ax, ay, bx, by, x, y]) => { const s = of(c), p = s[s.length - 1].at(-1); for (let i = 1; i <= 24; i++) { const t = i / 24, u = 1 - t, f = (k, A, B, D) => u * u * u * p[k] + 3 * u * u * t * A + 3 * u * t * t * B + t * t * t * D; add(c, [f(0, ax, bx, x), f(1, ay, by, y)]); } });
  wrap("stroke", (c, a) => { if (!(a[0] instanceof Path2D)) I.lines.push({ style: String(c.strokeStyle), dash: c.getLineDash(), subs: of(c).map(s => s.slice()) }); });
  wrap("fill", (c, a) => { const p = of(c).arc; if (p && !(a[0] instanceof Path2D)) I.dots.push({ x: p[0], y: p[1], r: p[2], style: String(c.fillStyle) }); });
})();`;
const HAND = `window.__D = (() => {
  const cv = [...document.querySelectorAll("canvas")].sort((a, b) => b.clientWidth - a.clientWidth)[0], raf = () => new Promise(r => requestAnimationFrame(r)); cv.setPointerCapture = () => {};
  const orbit = ${ORBIT}, ms = () => ${T0} + (__scene.time - window.__t0) * 1000, place = (lag = 0) => orbit(ms() - lag * 60e3).map(v => v / 1000);
  const px = (p) => { const c = __scene.cameraCheck(), s = c.pxPerMm, d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; return [c.at.earth[0] + s * d(p, c.right), c.at.earth[1] + s * d(p, c.down)]; };
  const point = (type, x, y, o = {}) => { const r = cv.getBoundingClientRect(); cv.dispatchEvent(new PointerEvent(type, { clientX: r.x + x, clientY: r.y + y, bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: type === "pointermove" ? -1 : 0, buttons: 1, ...o })); };
  const wheel = (dy, x, y) => { const r = cv.getBoundingClientRect(); cv.dispatchEvent(new WheelEvent("wheel", { deltaY: dy, clientX: r.x + x, clientY: r.y + y, bubbles: true, cancelable: true })); };
  const zoomTo = async (z) => { for (let k = 0; k < 400; k++) { const c = __scene.cameraCheck(), l = Math.log(z / c.zoom); if (Math.abs(l) < 1e-3) break; const q = px(place()); wheel(-Math.max(-0.2, Math.min(0.2, l)) / 0.002, q[0], q[1]); await raf(); }
    for (let k = 0; k < 6; k++) { const c = __scene.cameraCheck(), q = px(place()), dx = q[0] - c.W / 2, dy = q[1] - c.H / 2, s = { shiftKey: true }; if (Math.hypot(dx, dy) < 3) break; point("pointerdown", c.W / 2 + dx / 2, c.H / 2 + dy / 2, s); point("pointermove", c.W / 2, c.H / 2, s); point("pointermove", c.W / 2 - dx / 2, c.H / 2 - dy / 2, s); point("pointerup", c.W / 2 - dx / 2, c.H / 2 - dy / 2, s); await raf(); await raf(); } };
  const frame = async () => { __ink.lines = []; __ink.dots = []; __ink.on = true; __scene.redraw(); await raf(); await raf(); __ink.on = false; return __ink; };
  const names = () => __scene.namesPlaced.map(n => n.key).filter(k => /^MMS/.test(k)).sort();
  const orbits = (I) => I.lines.filter(l => String(l.dash) === "7,5" && /^rgba\\((255, 255, 255|235, 235, 235|237, 120, 33|18, 140, 102|79, 168, 237)/.test(l.style));
  const off = (I, q) => { let d = Infinity; for (const l of orbits(I)) for (const s of l.subs) for (let i = 1; i < s.length; i++) { const [a, b] = s[i - 1], x = s[i][0] - a, y = s[i][1] - b, n = x * x + y * y, u = n ? Math.max(0, Math.min(1, ((q[0] - a) * x + (q[1] - b) * y) / n)) : 0; d = Math.min(d, Math.hypot(a + u * x - q[0], b + u * y - q[1])); } return d; };
  const mark = (I, q) => Math.min(...I.dots.filter(d => d.r > 2 && d.r < 5).map(d => Math.hypot(d.x - q[0], d.y - q[1])));
  return { cv, raf, px, place, point, wheel, zoomTo, frame, names, orbits, off, mark, preset: async (k) => { document.querySelector('[data-preset="' + k + '"]').click(); await new Promise(r => setTimeout(r, 900)); },
    length: (I) => I.lines.reduce((n, l) => n + l.subs.reduce((m, s) => { for (let i = 1; i < s.length; i++) m += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]); return m; }, 0), 0) };
})(); window.__t0 = __scene.time;`;
const READY = "return !!window.__scene && window.__scene.namesPlaced && !(document.querySelector('#stage-loading') || {}).offsetWidth";
async function page(open, kind, hook = "", last = Infinity, at = AT) {
  const P = await open(`app.html?t=${at}`, { answer: answers(kind, last), hook: HOOK + hook, w: 1440, h: 900 });
  await P.until(READY); await P.until("return __scene.regionsAt(__scene.time).some(x => /^MMS/.test(x.name))"); await wait(1500); await P.js(HAND); return P;
}

const CHECKS = {
  async "zoomed far in"(open) {
    const P = await page(open, "tight"), at = {};
    for (const v of ["top", "side", "3d"]) {
      await P.js(`const b = document.querySelector(".hso-zchip"); if (b && !b.hidden) { b.click(); await new Promise(r => setTimeout(r, 900)); } await __D.preset("${v}")`); at[v] = [];
      for (const z of [1, 6, 60]) {
        const r = await P.js(`if (${z} > 1) await __D.zoomTo(${z}); await new Promise(r => setTimeout(r, 200)); const I = await __D.frame(), q = __D.px(__D.place()); return { zoom: __scene.cameraCheck().zoom, length: __D.length(I), off: __D.off(I, q), mark: __D.mark(I, q), names: __D.names() }`);
        at[v].push(r); ok(Math.abs(r.zoom / z - 1) < 0.01, `${v}: the zoom is ${z} (${r.zoom})`);
        ok(r.mark < 0.5, `${v}, ${z}×: MMS's mark is where MMS is (${r.mark.toFixed(2)} px)`);
        ok(r.off < 0.5, `${v}, ${z}×: and its orbit runs through it (${r.off.toFixed(2)} px beside it)`);
        eq(r.names, ["MMS"], `${v}, ${z}×: the tetrahedron, 10 km a side, is one mark`);
      }
      ok(at[v][2].length < 1.5 * at[v][0].length, `${v}: a frame at 60× has no more line to draw than one at 1× (${Math.round(at[v][2].length)} and ${Math.round(at[v][0].length)} px)`);
    }
    const w = await P.js(`await __D.zoomTo(60); const out = []; for (const s of [-1500, -700, 0, 77, 700, 1500]) { __scene.setTime(__t0 + s); await __D.zoomTo(60); const I = await __D.frame(), q = __D.px(__D.place()); out.push(Math.max(__D.off(I, q), __D.mark(I, q))); } return out`);
    ok(w.every(d => d < 0.5), `along the time bar at 60×, the mark stays on the orbit (${w.map(d => d.toFixed(2)).join(", ")} px)`);
    eq(P.errors, [], "no errors"); await P.close();
  },

  async "one orbit for one mark"(open) {
    for (const [kind, marks] of [["loose", 1], ["wide", 4]]) {
      const P = await page(open, kind);
      const r = await P.js(`await __D.preset("top"); await __D.zoomTo(60); await new Promise(r => setTimeout(r, 1500)); const I = await __D.frame(); return { names: __D.names(), orbits: __D.orbits(I).length, off: __D.off(I, __D.px(__D.place())) }`);
      if (marks === 1) { eq(r.names, ["MMS"], "60×, the probes some 5 px from each other: one mark"); eq(r.orbits, 1, "and one orbit, though the four lie more than 2 px beside each other"); }
      else { ok(r.names.length > 1, `60×, the probes far enough from each other: names of their own (${r.names})`); ok(r.orbits > 1, `and orbits of their own (${r.orbits})`); }
      ok(r.off < 0.5, `MMS1 is on its orbit (${r.off.toFixed(2)} px)`); eq(P.errors, [], "no errors"); await P.close();
    }
  },

  async "a string of pearls"(open) {
    const P = await page(open, "pearls"), LAG = [0, 20, 78, 156];
    await P.js(`await __D.preset("top")`);
    const one = await P.js(`const I = await __D.frame(); return { names: __D.names(), orbits: __D.orbits(I).length, marks: ${JSON.stringify(LAG)}.map(l => __D.mark(I, __D.px(__D.place(l)))), off: ${JSON.stringify(LAG)}.map(l => __D.off(I, __D.px(__D.place(l)))) }`);
    ok(one.names.includes("MMS3") && one.names.includes("MMS4"), `the whole magnetosphere: MMS3 and MMS4 have names of their own (${one.names})`);
    ok(one.marks.every(d => d < 0.5), `each probe has its mark where it is (${one.marks.map(d => d.toFixed(2))} px)`);
    ok(one.off.every(d => d < 1.3), `and each is on the orbit drawn (${one.off.map(d => d.toFixed(2))} px)`); eq(one.orbits, 1, "one orbit, not four on each other");
    await P.js("await __D.zoomTo(8)"); await wait(600);
    eq(await P.js("await __D.frame(); return __D.names()"), ["MMS1", "MMS2", "MMS3", "MMS4"], "8×: four names");
    for (const [i, l] of LAG.entries()) {
      const r = await P.js(`window.__opened = []; const q = __D.px(__D.place(${l})), b = __D.cv.getBoundingClientRect(); if (q[0] < 0 || q[1] < 0 || q[0] > b.width || q[1] > b.height) return null;
        __D.point("pointermove", ...q, { buttons: 0 }); await __D.raf(); __D.point("pointerdown", ...q); __D.point("pointerup", ...q, { buttons: 0 }); __D.cv.dispatchEvent(new MouseEvent("click", { clientX: b.x + q[0], clientY: b.y + q[1], bubbles: true })); await new Promise(r => setTimeout(r, 60)); return window.__opened`);
      if (r) eq(r, [i + 1], `a click on MMS${i + 1} opens MMS${i + 1}'s data`); else ok(i > 1, `MMS${i + 1} is off the figure at 8×`);
    }
    // zooming in and out by small steps about the place where they part: each pair parts once and joins once
    const steps = await P.js(`const out = []; for (const w of [-1, 1]) for (let i = 0; i < 90; i++) { const q = __D.px(__D.place()); __D.wheel(-w * 14, q[0], q[1]); await __D.raf(); out.push(__D.names().join()); } return out.filter((x, i, a) => !i || x !== a[i - 1])`);
    ok(new Set(steps).size >= 2 && steps.length <= 7, `zooming out and in again, the names change ${steps.length - 1} times (${[...new Set(steps)].join(" / ")})`);
    const play = await P.js(`const out = []; for (let i = 0; i < 60; i++) { __scene.setTime(__t0 - 1500 + 50 * i); await __D.raf(); out.push(__D.names().join()); } return out.filter((x, i, a) => !i || x !== a[i - 1])`);
    ok(play.length <= 3, `playing the time bar, they change ${play.length - 1} times (${play.join(" / ")})`);
    eq(P.errors, [], "no errors"); await P.close();
  },

  async "where the positions end"(open) {
    const P = await page(open, "tight", "", T0 + 20 * 60e3 + 1); await P.js(`await __D.preset("top")`);
    // (all the positions there were are two revolutions, a line beside a line)
    const r = await P.js(`const I = await __D.frame(), n = 2 * Math.PI * Math.sqrt((6.6 * ${RE}) ** 3 / 398600.4418) / 60, once = __D.length({ lines: __D.orbits(I).slice(0, 1) }); let round = 0; for (let i = 1; i <= 2000; i++) { const a = __D.px(__D.place(n * i / 2000)), b = __D.px(__D.place(n * (i - 1) / 2000)); round += Math.hypot(a[0] - b[0], a[1] - b[1]); } return [once / round, __D.off(I, __D.px(__D.place()))]`);
    ok(Math.abs(r[0] - 1) < 0.02, `20 minutes before MMS's last position one revolution is drawn (${r[0].toFixed(2)} of them)`); ok(r[1] < 0.5, `and MMS is on it (${r[1].toFixed(2)} px)`);
    const at = await P.js(`await __D.zoomTo(60); const out = []; for (const s of [1140, 1170, 1200, 1230]) { __scene.setTime(__t0 + s); const I = await __D.frame(), q = __D.px(__D.place()); out.push(__D.orbits(I).length ? Math.max(__D.off(I, q), __D.mark(I, q)) : null); } return out`);
    ok(at.slice(0, 3).every(d => d !== null && d < 0.5) && at[3] === null, `at 60× the mark is on the line to the last position, and MMS is gone after it (${at.map(d => (d === null ? "none" : d.toFixed(2)))})`);
    eq(P.errors, [], "no errors"); await P.close();
  },

  async "three together and one far away"(open) {
    const P = await page(open, "far"); await P.js(`await __D.preset("3d")`);
    const r = await P.js(`const I = await __D.frame(), c = __scene.cameraCheck(), at = (rgb) => I.dots.filter(d => d.style.replace(/\\s/g, "").startsWith("rgb") && d.style.replace(/\\s/g, "").includes(rgb) && d.x > c.W - 200 && d.y > c.H - 220).at(-1); return { dots: ["235,235,235", "237,120,33", "18,140,102", "79,168,237"].map(at), hex: I.dots.filter(d => d.x > c.W - 200 && d.y > c.H - 220).map(d => d.style), names: __D.names(), regions: __scene.regionsAt(__scene.time).filter(x => /^MMS/.test(x.name)).map(x => x.name) }`);
    let d = r.dots; if (d.some(x => !x)) d = (await P.js(`const I = await __D.frame(), c = __scene.cameraCheck(); return ["#ebebeb", "#ed7821", "#128c66", "#4fa8ed"].map(h => I.dots.filter(d => d.style === h && d.x > c.W - 200 && d.y > c.H - 220).at(-1))`));
    ok(d.every(Boolean), `the formation's figure has four dots (${r.hex})`);
    if (d.every(Boolean)) { let least = Infinity; d.forEach((a, i) => d.slice(i + 1).forEach(b => { least = Math.min(least, Math.hypot(a.x - b.x, a.y - b.y)); })); ok(least > 4, `none of them on another (${least.toFixed(1)} px)`); }
    eq(r.names.length, 2, `on the figure: the three, and the fourth (${r.names})`); eq(r.regions, ["MMS1", "MMS2", "MMS3", "MMS4"], "each has its region where they are 21,000 km apart");
    await P.close();
    const Q = await page(open, "far", "", Infinity, "2024-05-11T00:40:00Z");   // (inside the magnetopause: they have field lines)
    const over = await Q.js(`document.querySelector('.hso-view [data-model="igrf"]').click(); await __D.preset("3d"); const I = await __D.frame(), of = (rgb) => I.lines.findLastIndex(l => l.style === "rgba(" + rgb + ", 0.9)" && !l.dash.length); return ["235, 235, 235", "237, 120, 33", "18, 140, 102"].map(of)`);
    ok(over[2] >= 0 && over[0] > over[1] && over[1] > over[2], `of field lines that lie on each other MMS1's is on top (${over})`);
    await Q.close();
  },

  async "field lines are off at every opening"(open) {
    const KEEP = `if (!localStorage.getItem("helios-live-view")) localStorage.setItem("helios-live-view", JSON.stringify({ model: "t89", picked: "t89", lines: true, bs: false }));`;
    const P = await page(open, "tight", KEEP), at = `return [__scene.fieldModel, document.querySelector('.hso-view [data-model="off"]').getAttribute("aria-pressed"), __scene.views.bs]`;
    eq(await P.js(at), ["off", "true", false], "a model picked on an earlier visit is not taken up, the other choices are");
    await P.js(`document.querySelector('.hso-view [data-model="igrf"]').click()`); eq((await P.js(at))[0], "igrf", "a pick holds for the open page");
    await P.send("Page.reload"); await wait(500); await P.until(READY); eq(await P.js(at), ["off", "true", false], "the next opening has them off again"); await P.close();
  },
};
run(CHECKS, (name, e) => { fails++; console.log(`  FAIL ${name}: ${e.message}`); }, 240e3).then(() => { console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0); });

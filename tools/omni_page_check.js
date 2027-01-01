/* What a reader sees of OMNI's two versions: the page itself in headless Chrome, with answers made here (the storm of 20 January 2026 from tools/omni_storm.json,
 * and a made-up wind). No request leaves this computer. tools/omni_check.js has the rules; this one looks at the figure, the 3-D view's line, the buttons and
 * the cards, and at what a click on "Ask again" does. The window and the view join HRO2 and HRO, from the same two answers.
 *
 *   node tools/omni_page_check.js            (without Chrome it says so and passes; $CHROME names another one)
 */
"use strict";
const fs = require("fs"), path = require("path"), { sscweb } = require("./conditions_sets.js"), Omni = require("../js/omni.js"), { run } = require("./page.js");
let passes = 0, fails = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
const eq = (v, ref, what) => ok(JSON.stringify(v) === JSON.stringify(ref), `${what}: ${JSON.stringify(v)} for ${JSON.stringify(ref)}`);

// ───────────────────────── the answers ─────────────────────────
const MIN = 60e3, STORM = JSON.parse(fs.readFileSync(path.join(__dirname, "omni_storm.json"), "utf8")), T0 = Date.parse(STORM.start), AT = "2026-01-20T05:45:00Z";
const FILL = { F: 9999.99, BX_GSE: 9999.99, BY_GSM: 9999.99, BZ_GSM: 9999.99, flow_speed: 99999.9, proton_density: 999.99, T: 9999999, Pressure: 99.99, E: 999.99, Beta: 999.99, Mach_num: 999.9, Mgs_mach_num: 99.9, AE_INDEX: 99999, AL_INDEX: 99999, AU_INDEX: 99999, SYM_H: 99999, PC_N_INDEX: 999.99, IMF: 99, PLS: 99 };
const J = (code, message) => JSON.stringify({ HAPI: "2.0", status: { code, message } }), NONE = J(1201, "OK - no data for time range");
const storm = (V) => STORM[V].map((r, i) => [T0 + i * MIN, Object.fromEntries(STORM.params.map((p, k) => [p, +r.split(",")[k]]))]);
/** A steady field all the while and a steady plasma until 05:45. */
const steady = storm("HRO2").map(([ms], i) => [ms, { F: 5, BX_GSE: 0, BY_GSM: 3, BZ_GSM: 4, ...(ms <= Date.parse(AT) ? { flow_speed: 400, proton_density: 5 } : {}) }]);
const csv = (rows, params, a, b) => rows.filter(([ms]) => ms >= a && ms < b).map(([ms, r]) => [new Date(ms).toISOString(), ...params.map(p => r[p] ?? FILL[p])].join(",") + "\r\n").join("") || NONE;
/** MMS on a circle of 10 R_E, every 30 s as the archive has it. */
const mec = (a, b, n) => { let s = ""; for (let ms = Math.ceil(a / 3e4) * 3e4; ms < b; ms += 3e4) { const w = ms / 864e5 * 2 * Math.PI, c = Array(17).fill(0); c[1] = 2; c[5] = c[9] = c[16] = 1; c[10] = 63712 * Math.cos(w); c[11] = 63712 * Math.sin(w); s += `${new Date(ms).toISOString()},${(n === 3 ? c.slice(10, 13) : c.slice(0, n)).join(",")}\n`; } return s || NONE; };
/** job.HRO2, job.HRO: rows, a status (403: turned away, and not asked for again by itself), or NONE; read at each request, so that a check can change its mind. */
function answer(job, address) {
  const u = new URL(address);
  if (u.hostname.startsWith("sscweb.")) { const x = sscweb(u); return !x || x === "fail" ? { status: 404, body: "" } : { body: typeof x === "string" ? x : JSON.stringify(x) }; }
  if (!u.hostname.startsWith("cdaweb.")) return null;
  const q = u.searchParams, id = q.get("id") || "", ps = (q.get("parameters") || "").split(","), a = Date.parse(q.get("time.min")), b = Date.parse(q.get("time.max")), V = { OMNI_HRO2_1MIN: "HRO2", OMNI_HRO_1MIN: "HRO" }[id];
  if (/_MEC_/.test(id)) { job.mec = (job.mec || 0) + 1; const s = mec(a, b, ps.length > 3 ? 17 : 3); return { body: job.gap && id.startsWith(job.gapIn || "MMS") ? s.split("\n").filter(l => !l.startsWith(job.gap)).join("\n") || NONE : s }; }
  if (!V || !ps.includes("F")) return { body: NONE };          // (AL and Kp alone: none here)
  job.asked.push(V); if (V === "HRO2" && ps.includes("PC_N_INDEX")) return { status: 404, body: J(1407, "unknown dataset parameter") };
  const x = job[V]; return typeof x === "number" ? { status: x, body: J(1500, "offline") } : { body: typeof x === "string" ? x : csv(x, ps, a, b), after: job.after || 0 };
}

// ───────────────────────── the page ─────────────────────────
// in the page, before its scripts: the texts its canvases draw, each with its place, and the 3-D view
const HOOK = `(() => { const T = window.__texts = []; let n = 0; const ft = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (s, x, y, ...a) { if (T.length > 6000) T.splice(0, 3000); T.push({ s: String(s), x, y, w: this.measureText(s).width, n, c: this.canvas }); return ft.call(this, s, x, y, ...a); };
  let V; Object.defineProperty(window, "HSOView", { configurable: true, get: () => V, set(f) { V = function (o) { return (window.__view = f.call(this, o)); }; } });
  const two = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.__line = async () => { if (!window.__view) return null; n++; __view.redraw(); await two(); const l = T.filter(t => t.n === n && /OMNI|olar wind|IMF|2 nPa|Bz 0|MMS's/.test(t.s) && t.x === 56).filter((t, i, a) => a.findIndex(q => q.s === t.s && q.y === t.y) === i); return { s: l.map(t => t.s).join(" "), right: Math.max(0, ...l.map(t => t.x + t.w)), y: l.map(t => t.y) }; };
  window.__ask = () => { const b = document.querySelector(".hso-again"); if (!b || b.hidden || !b.offsetParent) return null; const r = b.getBoundingClientRect(), v = b.offsetParent.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { x: r.x - v.x, right: r.right - v.x, bottom: r.bottom - v.y, W: v.width, H: v.height, free: top === b }; };
  window.__fw = () => { const w = [...document.querySelectorAll(".fw")].find(e => e.offsetParent), b = w && w.querySelector(".fw-banner"); return w ? { note: b.hidden ? "" : b.querySelector(".fw-bt").textContent, ask: !b.hidden && !b.querySelector(".fw-again").hidden } : null; };
  window.__gray = () => { let k = 0; for (const c of document.querySelectorAll(".fw canvas")) if (c.width && c.height) { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 0x95) < 3 && Math.abs(d[i + 1] - 0xa5) < 3 && Math.abs(d[i + 2] - 0xa6) < 3) k++; } return k; };
})();`;
/** A tab on app.html with these answers (tools/page.js), once its boundaries stand. */
async function tab(open, job, { w, h, more = "" } = {}) {
  job.asked = []; const P = await open(`app.html?t=${AT}${more}`, { w, h, hook: HOOK, answer: (url) => answer(job, url) }), close = P.close;
  P.job = job; P.close = () => { eq(P.errors, [], "no error in the page"); return close(); };
  await P.until("return !!window.__view && !!__view.boundaryAt(7200)");
  // and the spacecraft have come, about 2 s later: until then the view says that they have not, in front of what these checks read
  ok(await P.until(`const l = HSO_SOURCE.tasks(); return l.length > 5 && l.filter(x => /MEC|SSCWeb/.test(x[0])).every(x => x[1] !== "loading")`), "the spacecraft's positions are settled");
  return P;
}

/** R0 at 05:45 as the window has it (js/omni.js; tools/omni_check.js holds it against the audit's numbers). */
const R0 = (() => { const a = (V) => Omni.read(csv(storm(V), Omni[V].params, T0, T0 + 864e5), Omni[V].params, T0, T0 + 864e5), j = Omni.join(a("HRO2"), a("HRO")); return j.r0[j.ms.indexOf(Date.parse(AT))]; })();
const NOPE = "OMNI did not answer.", ASSUMED = "The boundaries are drawn for an assumed 2 nPa and Bz 0.";
const CHECKS = {
  async "both versions: the figure, its chips, the view"(open) {
    const P = await tab(open, { HRO2: storm("HRO2"), HRO: storm("HRO") }, { more: "&open=omni" });
    eq(await P.until("const f = __fw(); return f && /gray/.test(f.note) ? f : null"), { note: "OMNI HRO2, 1-minute. In gray, HRO: where HRO2 has no value, or no plasma within 2 minutes.", ask: false }, "the figure's note names both");
    const gray = await P.until("const k = __gray(); return k > 300 ? k : null"); ok(gray > 300, `HRO's minutes are gray (${gray} pixels)`);
    const chips = await P.js(`const c = [...document.querySelectorAll(".fw canvas")].filter(x => x.offsetParent).pop(), r = c.getBoundingClientRect(), from = __texts.length, out = new Set(); for (let k = 1; k < 60; k++) { const o = { clientX: r.x + r.width * k / 60, clientY: r.y + r.height * 0.4, bubbles: true, pointerType: "mouse" }; const e = document.elementFromPoint(o.clientX, o.clientY); if (!e) continue; for (const t of ["pointermove", "mousemove"]) e.dispatchEvent(new (t[0] === "p" ? PointerEvent : MouseEvent)(t, o)); await new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f))); } return __texts.map(t => t.s).filter(s => /km\\/s|HRO$|^V /.test(s)).slice(-400).map(s => (/ · HRO$/.test(s) ? "HRO" : "other")).filter((x, i, a) => a.indexOf(x) === i).sort();`);
    eq(chips, ["HRO", "other"], "under the pointer a value of HRO's is named so, and one of HRO2's is not");
    const v = await P.js("const x = __view.boundaryAt(7200); return [x.mpR0, x.dpAssumed]"); ok(Math.abs(v[0] - R0) < 1e-4 && !v[1], `the view's magnetopause at 05:45 is the window's, ${R0}: ${v}`);
    eq(P.job.asked.sort(), ["HRO", "HRO2"], "one request for each version, for the two of them");
    eq([(await P.js("return __line()")).s, await P.js("return __ask()")], ["", null], "and it has nothing to say");
    await P.close();
  },
  async "both refused: the line, the button, the card, and asking again"(open) {
    const P = await tab(open, { HRO2: 403, HRO: 403 }, { w: 820, h: 1180 }), L = await P.until("const l = await __line(); return l && l.s ? l : null"), A = await P.until("return __ask()");
    eq(L && L.s, `${NOPE} ${ASSUMED}`, "the view's line"); ok(A && A.free && Math.max(L.right, A.right) <= A.W - 188 - 4, `clear of the formation's card: the line to ${L && L.right}, the button to ${A && A.right} of ${A && A.W}`);
    const why = await P.js(`const c = [...document.querySelectorAll("canvas")].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0], r = c.getBoundingClientRect(); for (let y = 0.15; y < 0.8; y += 0.01) for (let x = 0.15; x < 0.95; x += 0.02) { const o = { clientX: r.x + r.width * x, clientY: r.y + r.height * y, bubbles: true, pointerType: "mouse" }; c.dispatchEvent(new PointerEvent("pointermove", o)); c.dispatchEvent(new MouseEvent("mousemove", o)); const h = document.querySelector(".hc-r"); if (h && h.offsetParent) return [...h.parentElement.querySelectorAll(".hc-p")].map(x => x.textContent).filter(x => !/^GSE/.test(x)).join(" "); } return null;`);
    eq(why, "for an assumed 2 nPa and Bz 0", "a point of the orbit says what its region rests on");
    const n = P.job.asked.length; Object.assign(P.job, { HRO2: storm("HRO2"), HRO: storm("HRO"), after: 1500 }); ok(await P.click(".hso-again"), "the button is there to click");
    eq((await P.until("const l = await __line(); return /yet/.test(l.s) && !/did not/.test(l.s) ? l : null", 1400) || {}).s, `The solar wind has not come yet. ${ASSUMED}`, "while it is on its way, that is said"); eq(await P.js("return __ask()"), null, "and nothing is there to ask again");
    ok(await P.until("return !__view.boundaryAt(7200).dpAssumed"), "it comes: the boundaries are the storm's"); eq([(await P.js("return __line()")).s, await P.js("return __ask()"), P.job.asked.slice(n).sort()], ["", null, ["HRO", "HRO2"]], "the line and the button are gone, and each was asked for once");
    await P.close();
  },
  async "a phone on its side"(open) {
    const P = await tab(open, { HRO2: 403, HRO: 403 }, { w: 844, h: 390 }), L = await P.until("const l = await __line(); return l && l.s ? l : null"), A = await P.until("return __ask()");
    eq([L && L.s, L && L.y.length], ["Assumed 2 nPa and Bz 0.", 1], "a few words in one row"); ok(A && A.free && A.x > L.right && A.right < A.W && A.bottom < A.H, `and the button after them, in reach: ${JSON.stringify(A)}`);
    await P.close();
  },
  async "the window's own Ask again"(open) {
    const P = await tab(open, { HRO2: 403, HRO: storm("HRO") }, { more: "&open=omni" });
    eq(await P.until("const f = __fw(); return f && f.ask && /^OMNI /.test(f.note) ? f : null"), { note: "OMNI HRO, 1-minute. OMNI_HRO2_1MIN data from 02:44 to 08:46 UT did not load: CDAWeb did not deliver them. OMNI_HRO_1MIN is drawn in place of OMNI_HRO2_1MIN.", ask: true }, "HRO alone: named, and what failed");
    ok(await P.js("return __gray()") < 20, "with one version nothing is gray"); eq((await P.js("return __line()")).s, "OMNI's HRO2 did not answer: the boundaries are drawn from its HRO.", "and the view says it too");
    Object.assign(P.job, { HRO2: storm("HRO2") }); ok(await P.click(".fw-again"), "asked again");
    ok(await P.until("return /gray/.test(__fw().note) && !__fw().ask && __gray() > 300"), "the open figure takes HRO2 in, and HRO's minutes go gray");
    eq((await P.until("const l = await __line(); return l && !l.s ? l : null") || {}).s, "", "and so do the boundaries: nothing is said any more"); ok(Math.abs(await P.js("return __view.boundaryAt(7200).mpR0") - R0) < 1e-4, "which are HRO2's now");
    await P.close();
  },
  async "HRO refused, for the window and the view"(open) {
    const P = await tab(open, { HRO2: storm("HRO2"), HRO: 403 }, { more: "&open=omni" });
    eq(await P.until("const f = __fw(); return f && f.ask && /^OMNI /.test(f.note) ? f : null"), { note: "OMNI HRO2, 1-minute. OMNI_HRO_1MIN data from 02:44 to 08:46 UT did not load: CDAWeb did not deliver them.", ask: true }, "the window has HRO2, and says that nothing fills it");
    eq([(await P.js("return __line()")).s, await P.js("return __view.boundaryAt(7200).dpAssumed"), await P.js("return HSO_SOURCE.tasks().find(x => x[0] === 'OMNI solar wind')[1]")], ["", false, "short"], "the view has HRO2 too: nothing of its boundaries is missing, and the data list says incomplete");
    await P.close();
  },
  async "MMS's orbit without a day's file"(open) {
    const P = await tab(open, { HRO2: storm("HRO2"), HRO: storm("HRO"), gap: "2026-01-20" });
    await P.until(`const l = HSO_SOURCE.tasks(); return l.length > 5 && l.every(x => x[1] !== "loading")`); const L = await P.js(`return HSO_SOURCE.tasks().filter(x => /^MMS/.test(x[0])).map(x => x.slice(0, 2))`);
    eq([(await P.js("return __line()")).s, L], ["", [["MMS ephemeris (MEC)", "none"], ["MMS2–4 positions (MEC)", "none"], ["MMS positions (SSCWeb) and computed frames", "ok"]]], "MEC has no data that day: SSCWeb's positions are drawn, and nothing is missing");
    const frames = "const f = (await HSO_SOURCE.scene())[0].frames, g = (t) => { const k = f.t.reduce((b, x, i) => (Math.abs(x - t) < Math.abs(f.t[b] - t) ? i : b), 0); return Math.atan2(f.geo[k][1], f.geo[k][0]); }, d = (g(0) - g(14400)) * 180 / Math.PI; return Math.abs(((d % 360) + 540) % 360 - 180)";
    const turned = await P.js(frames); ok(Math.abs(turned - 60.16) < 6, `the Earth turns on: ${turned} degrees in four hours`);
    await P.close();
  },
  async "an old wind keeps its age"(open) {
    const P = await tab(open, { HRO: steady, HRO2: NONE }), said = []; await P.until("return !__view.boundaryAt(7200).dpAssumed");
    for (const min of [10, 12, 15, 40]) { await P.js(`__view.setTime(${7200 + 60 * min})`); said.push((await P.js("return __line()")).s); }
    eq(said, ["Solar wind plasma measured 10 min earlier (OMNI HRO).", "Solar wind plasma measured 12 min earlier (OMNI HRO).", "Solar wind plasma measured 15 min earlier (OMNI HRO).", "No solar wind plasma within 30 minutes. The boundaries are drawn for an assumed 2 nPa."], "at 05:55, 05:57, 06:00 and 06:25, with the same boundaries behind the first three");
    await P.close();
  },
};
run(CHECKS, (name, e) => ok(false, `${name}: ${e.message}`)).then((seen) => {
  console.log(`${seen ? Object.keys(CHECKS).join("\n") : ""}\n\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
}).catch((e) => { console.log("  FAIL", e); process.exit(1); });

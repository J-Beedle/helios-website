/* The data windows of Helios Live before their data, and one alone in its tab: the page itself in headless Chrome (tools/page.js), with the archives refusing
 * and each window's data given out by this check, when it says so. No request leaves this computer.
 *   - A window's tools can be opened before its data have come, in every mission's window: they say that the data are on their way, list the subplots when
 *     they come, and say so when they do not. (Until 2026-12-24 they threw, and stayed shut.)
 *   - The craft picked last is the one a window shows, whichever answers first. (Until 2026-12-24 one picked before it, and slower, took its place.)
 *   - An archive that refuses is not one with no data: the window says what did not come, and "Ask again" fills it in. (tools/refused_check.js has every
 *     loader; here is what the reader sees. The energies of THEMIS's electrons are in tools/centertags_check.js.)
 *   - Geotail's rows say whose their values are, under the pointer, in the tools and in a saved file. (tools/records_check.js has which values those are.)
 *   - A subplot on a log axis whose values are all 0 is not drawn beside others, and a saved file has its zeros and says so.
 *     So does one that is saved where nothing else is chosen: its frame stands empty.
 *   - One that is 0 in all of the loaded data has no row at all, as before, and its zeros are in the saved file. So are GOES's channels that are 0, beside those that are drawn.
 *   - An energy channel that is 0 all through the window, beside others above 0, is in the saved file of MAVEN, STEREO-A, Geotail and MESSENGER.
 *   - Alone in its tab (?solo=…) a window's subplot editor stands beside it, in sight. (The rule that puts the page's own parts away hid it too.)
 *
 *   node tools/windows_page_check.js        (without Chrome it says so and passes; $CHROME names another one)
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, TOP } = require("./page.js"), hso = fs.readFileSync(path.join(TOP, "js/hso.js"), "utf8");
let passes = 0, fails = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
const eq = (v, ref, what) => ok(JSON.stringify(v) === JSON.stringify(ref), `${what}: ${JSON.stringify(v)} for ${JSON.stringify(ref)}`);

/** One craft of each mission that has a data window, as js/hso.js has them: { mission: key }. (SDO's and the Mars craft's windows are pictures.) */
const PICTURES = ["sdo", "mro", "tianwen1", "perseverance", "curiosity"];
const ONE = {}; for (const [, key, mission] of hso.matchAll(/\b(\w+): \{ name: "[^"]+", col: [^,]+, mission: "(\w+)"/g)) if (!PICTURES.includes(mission) && !(mission in ONE)) ONE[mission] = key;
const keys = Object.values(ONE), six = Array.from({ length: Math.ceil(keys.length / 6) }, (_, i) => keys.slice(6 * i, 6 * i + 6));
ok(["mms", "tha", "c4", "omni", "idx", "l1", "goes", "maven", "sta", "rbsp", "arase", "geotail", "tracers", "psp", "solo", "messenger"].every(m => ONE[m]), `the missions with a window: ${Object.keys(ONE).join(" ")}`);
/** Every record set a subplot may read, by the names js/hso.js has for them, with times but no values. */
const SETS = [...new Set([...hso.matchAll(/\b[SV]c\("(\w+)"|\bds: "(\w+)"|\bspec: "(\w+)"/g)].map(m => m[1] || m[2] || m[3]))];
// in the page, before its scripts: js/hso-live.js's source gives a window its data when __give(key) says so, and __refuse(key) fails it
const HOOK = `(() => { let V; const held = new Map(), of = (k) => { k = String(k); if (!held.has(k)) { const h = {}; h.p = new Promise((r, f) => { h.r = r; h.f = f; }); held.set(k, h); } return held.get(k); };
  Object.defineProperty(window, "HSO_SOURCE", { configurable: true, get: () => V, set(v) { V = v; v.craft = v.mission = (k) => of(k).p; } });
  const N = 241, set = () => ({ t: Float64Array.from({ length: N }, (_, i) => 60 * i), spec: new Uint8Array(32 * N).fill(90), etab: Float32Array.from({ length: 32 }, (_, i) => 10 * 1.3 ** i), eidx: new Uint8Array(N), store: [3, 9], cols: { spec: 32, etab: 32 } });
  window.__give = (k) => of(k).r({ sv: Object.fromEntries(${JSON.stringify(SETS)}.map(n => [n, set()])), bu: null, kind: String(k), label: "" });
  window.__refuse = (k) => of(k).f(new Error("refused"));
  window.__tools = () => [...document.querySelectorAll(".fw")].map(w => { const s = w.querySelector(".fw-side"), t = [...s.querySelectorAll("[data-tab]")].map(b => b.disabled ? "shut" : "open"); return { up: !s.hidden, says: s.innerText.replace(/\\s+/g, " "), analysis: t[1] || "none", figure: w.querySelector(".panel-loading").hidden ? "" : w.querySelector(".panel-loading").innerText.replace(/\\s+/g, " ") }; });
})();`;
const AT = "2024-05-11T03:00:00Z", none = () => null, LOADING = /Plot selection The data are still loading\. The subplots will be listed here\. Corrections/;
const CHECKS = {};
for (const some of six) {
  const names = some.join(" ");
  CHECKS[`tools opened before the data: ${names}`] = async (open) => {
    const P = await open(`app.html?t=${AT}&open=${some.join()}`, { answer: none, hook: HOOK, w: 1440, h: 900 }), windows = `document.querySelectorAll(".fw").length === ${some.length}`;
    ok(await P.until(`return ${windows}`), `${names}: the windows stand`);
    await P.js(`for (const b of document.querySelectorAll(".fw .fw-sb")) b.click();`);
    let T = await P.js("return __tools()"); eq(P.errors, [], `${names}: opening the tools throws nothing`);
    eq(T.map(t => t.up && LOADING.test(t.says)), some.map(() => true), `${names}: they say that the data are still loading: ${JSON.stringify(T.map(t => t.says.slice(0, 160)))}`);
    ok(T.every(t => t.analysis !== "open"), `${names}: the analysis waits for the data: ${T.map(t => t.analysis)}`);
    // every setting that is there can be used already
    await P.js(`for (let k = 0; k < 40; k++) { const all = [...document.querySelectorAll(".fw-side input:not(:disabled), .fw-side select:not(:disabled)")], x = all[k]; if (!x) break; if (x.type === "checkbox") x.click(); else x.dispatchEvent(new Event("change", { bubbles: true })); }`);
    eq(P.errors, [], `${names}: nor does any setting in them`); T = await P.js("return __tools()"); ok(T.every(t => LOADING.test(t.says)), `${names}: and they still say so`);
    // half of them get their data, the others do not
    await P.js(`${JSON.stringify(some)}.forEach((k, i) => (i % 2 ? __refuse : __give)(k));`);
    await P.until(`return __tools().every(t => !/still loading/.test(t.says))`, 5e3); T = await P.js("return __tools()");
    T.forEach((t, i) => (i % 2 ? ok(/Plot selection \S.*(s'|[^s]'s) data could not be loaded\. Corrections/.test(t.says) && t.says.includes(t.figure.replace(/ ?Ask again$/, "")), `${some[i]}, refused: the tools say what the figure says: ${t.says.slice(0, 160)} | ${t.figure}`)
      : ok(+(/Plot selection (\d+) selected Preset/.exec(t.says) || [])[1] > 0 && t.analysis !== "shut", `${some[i]}: with the data the subplots are listed: ${t.says.slice(0, 160)}`)));
    // and the other half of them
    await P.js(`for (const b of document.querySelectorAll(".fw .fw-sb")) b.click();`); eq((await P.js("return __tools()")).map(t => t.up), some.map(() => false), `${names}: closed again`);
    eq(P.errors, [], `${names}: no error in the page`); await P.close();
  };
}
CHECKS["the other half of the windows"] = async (open) => {
  for (const some of six) { const P = await open(`app.html?t=${AT}&open=${some.join()}`, { answer: none, hook: HOOK, w: 1440, h: 900 }); await P.until(`return document.querySelectorAll(".fw").length === ${some.length}`);
    await P.js(`for (const b of document.querySelectorAll(".fw .fw-sb")) b.click(); ${JSON.stringify(some)}.forEach((k, i) => (i % 2 ? __give : __refuse)(k));`); await P.until(`return __tools().every(t => !/still loading/.test(t.says))`, 5e3);
    (await P.js("return __tools()")).forEach((t, i) => ok(i % 2 ? /Plot selection \d+ selected Preset/.test(t.says) : /(s'|[^s]'s) data could not be loaded/.test(t.says), `${some[i]}: ${i % 2 ? "its subplots are listed" : "refused, and said so"}: ${t.says.slice(0, 160)}`)); eq(P.errors, [], `${some.join(" ")}: no error in the page`); await P.close(); }
};
CHECKS["a window alone in its tab"] = async (open) => {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const P = await open(`app.html?t=${AT}&solo=omni&stack=omBz,omV`, { answer: none, hook: HOOK, w, h }); ok(await P.until(`return !!document.querySelector("#solo-win .fw-sb")`), `${w}: it stands`);
    await P.js(`document.querySelector("#solo-win .fw-sb").click();`); ok(LOADING.test((await P.js("return __tools()"))[0].says), `${w}: its tools before the data`); await P.js(`__give("omni")`); await P.until(`return !/still loading/.test(__tools()[0].says)`, 5e3);
    ok(/Plot selection 2 selected/.test((await P.js("return __tools()"))[0].says), `${w}: with the data its tools show the two subplots of the address, not the usual ones: ${(await P.js("return __tools()"))[0].says.slice(0, 160)}`);
    await P.js(`document.querySelector("#solo-win .fw-sb").click();`); await P.js("await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));");
    const at = await P.js(`const r = document.querySelector("#solo-win .fw-over").getBoundingClientRect(); return [r.x + 20, r.y + r.height * 0.3]`); await P.mouse(at[0], at[1], "right");
    const ed = await P.js(`const e = document.querySelector(".sp-ed"); if (!e) return null; const r = e.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + 12); return { w: r.width, h: r.height, in: r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, seen: !!top && e.contains(top) }`);
    ok(ed && ed.w > 200 && ed.h > 60 && ed.in && ed.seen, `${w}: a click with the right button on a row's label opens its editor, in sight and on the screen: ${JSON.stringify(ed)}`);
    ok(await P.click(".sp-ed .sp-x") && await P.js(`return !document.querySelector(".sp-ed")`), `${w}: and its × closes it`);
    eq(await P.js(`return [...document.body.children].filter(e => e.id !== "solo-win" && e.offsetWidth && !e.matches(".sp-ed")).map(e => e.tagName + "." + e.className)`), [], `${w}: nothing else of the page is there`);
    eq(P.errors, [], `${w}: no error in the page`); await P.close();
  }
};
/** The first window: whose name is on it, whose data its figure is labeled with, and what stands over the figure and in its banner. */
const SHOWN = `const w = document.querySelector(".fw"), b = w.querySelector(".panel-loading"), n = w.querySelector(".fw-banner"), button = (e) => [...e.querySelectorAll("button")].filter(x => x.offsetParent && /Ask again/.test(x.textContent)).length;
  return { name: w.querySelector(".fw-pb span").textContent, of: w.getAttribute("aria-label"), over: b.hidden ? "" : b.textContent.replace(/\\s+/g, " "), overAsk: b.hidden ? 0 : button(b), says: n.hidden ? "" : n.querySelector(".fw-bt").textContent, ask: n.hidden ? 0 : button(n) };`;
const pick = (k) => `document.querySelector('.fw .fw-pb').click(); document.querySelector('.fw .fw-pick [data-n="${k}"]').click();`, SOON = 400;
CHECKS["the craft picked last"] = async (open) => {
  const { wait } = require("./page.js"), one = async (first) => { const P = await open(`app.html?t=${AT}&open=1`, { answer: none, hook: HOOK, w: 1440, h: 900 }); await P.until(`return document.querySelector(".fw .fw-pb")`); if (first) { await P.js(first); await P.until(`return document.querySelector(".fw .fw-pb span").textContent === "MMS1"`); } return P; };
  const is = async (P, k, what) => { await wait(SOON); const s = await P.js(SHOWN); eq([s.name, s.of, s.over], [`MMS${k}`, `MMS${k} data`, ""], what); };
  { const P = await one("__give(1)"); await is(P, 1, "MMS1, its data there");
    await P.js(pick(2)); await P.js(pick(3)); await P.js("__give(3)"); await is(P, 3, "MMS2 picked, then MMS3, which answers first"); await P.js("__give(2)"); await is(P, 3, "and MMS2 after it: MMS3 stays");
    await P.js(pick(4)); await wait(SOON); ok(/Fetching MMS4/.test((await P.js(SHOWN)).over), "MMS4 picked: on its way"); await P.js(pick(3)); await is(P, 3, "back to MMS3 while MMS4 is on its way"); await P.js("__refuse(4)"); await is(P, 3, "MMS4 does not come: nothing is said over MMS3");
    await P.js(pick(1)); await is(P, 1, "MMS1 again"); await P.js(pick(2)); await is(P, 2, "and MMS2, whose data came meanwhile"); eq(P.errors, [], "no error in the page"); await P.close(); }
  { const P = await one(); await P.js(pick(2)); await P.js("__refuse(1)"); await wait(SOON); let s = await P.js(SHOWN); ok(!/could not be loaded/.test(s.over) && /Fetching MMS2/.test(s.over), `MMS2 picked before MMS1 had come, and MMS1 fails: nothing is said of it: ${s.over.slice(0, 120)}`);
    await P.js("__give(2)"); await is(P, 2, "MMS2 comes"); await P.js(pick(1)); await wait(SOON); s = await P.js(SHOWN); ok(/MMS1's data could not be loaded/.test(s.over), `MMS1 picked: it could not be loaded: ${s.over}`);
    await P.js(pick(2)); await is(P, 2, "and MMS2 again: nothing stands over its figure"); eq(P.errors, [], "no error in the page"); await P.close(); }
};
CHECKS["an archive that refuses, and is asked again"] = async (open) => {
  // (made-up records: 0 for a flag or a quality, so that the electrons are at the energies of the magnetosphere's sweep)
  const t0 = Date.parse(AT), rows = (url) => { const ps = new URL(url).searchParams.get("parameters").split(","), quiet = ps.length === 1 && /flag/.test(ps[0]) ? "0" : "", first = /quality/.test(ps[0]) ? "0," : ""; return Array.from({ length: 200 }, (_, i) => `${new Date(t0 - 3600e3 + 36e3 * i).toISOString()},${quiet || first + Array(90).fill(1.5 + 0.01 * (i % 9)).join()}`).join("\n") + "\n"; };
  const NO = { status: 400, body: JSON.stringify({ status: { code: 1500, message: "Internal server error" } }) }, NODATA = { body: JSON.stringify({ status: { code: 1201, message: "OK - no data for time range" } }) }, span = "from 00:59 to 05:01 UT";
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    let gone = /./; const P = await open(`app.html?t=${AT}&solo=thd`, { w, h, answer: (url) => (!/cdaweb.*\/hapi\/data/.test(url) ? null : /OMNI|MEC/.test(url) ? NODATA : gone.test(url) ? NO : { body: rows(url) }) });
    const until = (re) => P.until(`const s = (() => { ${SHOWN} })(); return ${re}.test(s.says) && s;`, 30e3), again = async () => { await P.click(".fw-banner .fw-again"); };
    let s = await until(/No THEMIS-D data came/); eq([s && s.says, s && s.ask, s && s.over], [`No THEMIS-D data came for this window. Some data did not load because CDAWeb did not deliver them: THD_L2_ESA from 00:51 to 05:09 UT, ${["FGM", "MOM", "FIT", "GMOM"].map(x => `THD_L2_${x} ${span}`).join(", ")}.`, 1, ""], `${w}: every request refused: what did not come is named, and none of it is called missing in the archive`);
    gone = /TH._L2_(MOM%40|FGM)/; await again(); s = await until(/reduced mode/);
    eq([s && s.says, s && s.ask, s && s.over], [`Some data did not load because CDAWeb did not deliver them: THD_L2_FGM ${span}, THD_L2_MOM ${span}. The ion moments are from ESA's reduced mode, in place of MOM's. The electron moments are from ESA's reduced mode, in place of MOM's.`, 1, ""], `${w}: asked again, and three of its sets are refused: the rest is drawn, and what stands in is named`);
    gone = /TH._L2_FGM/; await again(); s = await until(/^THD_L2_FGM data/); eq([s && s.says, s && s.ask], [`THD_L2_FGM data ${span} did not load: CDAWeb did not deliver them.`, 1], `${w}: asked again, one is refused`);
    const field = `return (await HSO_SOURCE.mission("thd")).sv.fgm.t.length`, before = await P.js(field); gone = /^$/; await again(); s = await until(/^$/);
    eq([s && s.says, s && s.ask, before, await P.js(field)], ["", 0, 0, 200], `${w}: asked again, and all has come: nothing is said, and the field is in the figure`); eq(P.errors, [], `${w}: no error in the page`); await P.close();
  }
};
CHECKS["an archive that comes back: the window asks once more by itself"] = async (open) => {
  // (the page's minute lasts a second and a half here)
  const t0 = Date.parse(AT), hook = `{ const s = window.setTimeout; window.setTimeout = (f, ms, ...a) => s(f, ms === 60000 ? 1500 : ms, ...a); }`, { wait } = require("./page.js");
  const rows = (url) => { const ps = new URL(url).searchParams.get("parameters").split(","), quiet = ps.length === 1 && /flag/.test(ps[0]) ? "0" : "", first = /quality/.test(ps[0]) ? "0," : ""; return Array.from({ length: 200 }, (_, i) => `${new Date(t0 - 3600e3 + 36e3 * i).toISOString()},${quiet || first + Array(90).fill(1.5 + 0.01 * (i % 9)).join()}`).join("\n") + "\n"; };
  const NO = { status: 400, body: JSON.stringify({ status: { code: 1500, message: "Internal server error" } }) }, NODATA = { body: JSON.stringify({ status: { code: 1201, message: "OK - no data for time range" } }) };
  for (const back of [true, false]) {
    let gone = /TH._L2_FGM/, asked = 0; const P = await open(`app.html?t=${AT}&solo=thd`, { w: 1440, h: 900, hook, answer: (url) => { if (!/cdaweb.*\/hapi\/data/.test(url)) return null; if (/THD_L2_FGM/.test(url)) asked++; return /OMNI|MEC/.test(url) ? NODATA : gone.test(url) ? NO : { body: rows(url) }; } });
    const s = await P.until(`const s = (() => { ${SHOWN} })(); return /^THD_L2_FGM data/.test(s.says) && s;`, 30e3); eq([!!s && s.ask, asked], [1, 1], "its field is refused: said, with the button"); if (back) gone = /^$/;
    if (back) { ok(await P.until(`const s = (() => { ${SHOWN} })(); return s.says === "" && !s.ask;`, 8e3), "a minute later the window has asked again by itself, and nothing is missing"); eq(await P.js(`return (await HSO_SOURCE.mission("thd")).sv.fgm.t.length`), 200, "the field is in the figure"); }
    else { await wait(7000); eq([asked, (await P.js(SHOWN)).ask], [2, 1], "refused again: one more round and no more, and the button stays"); }
    eq(P.errors, [], "no error in the page"); await P.close();
  }
};
CHECKS["what a figure is made from, and what did not come: two sentences"] = async (open) => {
  const t0 = Date.parse(AT), rows = (url) => Array.from({ length: 300 }, (_, i) => `${new Date(t0 - 9000e3 + 60e3 * i).toISOString()},${Array(new URL(url).searchParams.get("parameters").split(",").length).fill(4 + 0.1 * (i % 9)).join()}`).join("\n") + "\n";
  const P = await open(`app.html?t=${AT}&solo=idx`, { w: 1440, h: 900, answer: (url) => (!/cdaweb.*\/hapi\/data/.test(url) ? null : /OMNI2_H0/.test(url) ? { status: 503, body: "" } : { body: rows(url) }) });
  const s = await P.until(`const s = (() => { ${SHOWN} })(); return /OMNI2_H0/.test(s.says) && s;`, 30e3);
  ok(s && /shifted to the bow-shock nose\. OMNI2_H0_MRG1HR data from /.test(s.says), `the indices' window: ${s && s.says}`); eq(P.errors, [], "no error in the page"); await P.close();
};
CHECKS["a flux of 0 all through the window: not drawn on a log axis, and in the saved file"] = async (open) => {
  // STEREO-A's field and two HET channels: always 0; 0 and a missing one; and one with a value above 0
  const LINES = `[0, 1].map(c => ({ ds: "het", name: "f", c, color: "#000", label: "p" + c }))`, source = (values) => `(() => { let V; Object.defineProperty(window, "HSO_SOURCE", { configurable: true, get: () => V, set(v) { V = v; v.mission = async () => {
    const t = () => Float64Array.from({ length: 3 }, (_, i) => (${Date.parse(AT)} - V.t0) / 1000 + 60 * i), b = new Float32Array(12).fill(5);
    return { sv: { fgm: { t: t(), b, cols: { t: 1, b: 4 } }, het: { t: t(), f: Float32Array.from(${values}), cols: { t: 1, f: 2 } } }, bu: null, kind: "sta", label: "STEREO-A", relabel: { stHet: { lines: ${LINES} } } }; }; } }); })();`;
  const FRAMES = "await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));", hetOf = (z) => (/time_utc,p0[^\n]*\n([\s\S]*?\n)(?!\d{4}-)/.exec(z.replace(/PK[\s\S]{0,30}?(?=\n|$)/g, "\n")) || ["", ""])[1].split("\n").filter(l => /^\d{4}-/.test(l)).map(l => l.split(",").slice(1, 3).map(x => /^[\d.nan]+/.exec(x)[0]).join());
  for (const [values, drawn, cells] of [["[0, 0, 0, 0, 0, 0]", false, ["0,0", "0,0", "0,0"]], ["[0, NaN, 0, 0, 0, 0]", false, ["0,nan", "0,0", "0,0"]], ["[0, 0, 0, 3, 0, 0]", true, ["0,0", "0,3", "0,0"]], ["[NaN, NaN, NaN, NaN, NaN, NaN]", null, []]]) {
    const P = await open(`app.html?t=${AT}&solo=sta`, { answer: none, hook: source(values), w: 1440, h: 900 }); await P.until(`const b = document.querySelector(".fw .panel-loading"); return b && b.hidden`); await P.js(FRAMES);
    await P.js(`const f = URL.createObjectURL; URL.createObjectURL = (b) => { window.__saved = b; return f.call(URL, b); }; document.querySelector(".fw-csv").click();`); const z = await P.js("return window.__saved && await __saved.text()") || "";
    const line = (/\d\d HET flux\.csv — [^\n]*/.exec(z) || [""])[0];
    eq([/HET flux\.csv — /.test(z), /Not drawn: none of its own values is above 0, and the axis is logarithmic\./.test(line), hetOf(z)], [drawn !== null, drawn === false, cells], `HET ${values}: ${line}`);
    ok(/ B[^\n]*\.csv — [^\n]*3 rows/.test(z), `the field beside it is saved as before: ${(/README[\s\S]{0,900}/.exec(z) || [z.slice(0, 300)])[0]}`); eq(P.errors, [], "no error in the page"); await P.close();
  }
};
CHECKS["a product that is 0 in all of the loaded data: no row in the figure, and in the saved file"] = async (open) => {
  // the field of STEREO-A with HET (js/hso-live.js orZeros gives it as `zeros`), with and without the field; HET with a record in the range or not; MESSENGER's spectrogram; and GOES, some of whose channels are drawn.
  // The reader cannot choose such a product: it is saved where the figure's rows are given without it (a window opened in its own tab), and so are EPIC's electrons, which are no usual row
  const F = `fgm: { t: t(), b, cols: { t: 1, b: 4 } }`, HET = (at) => `zeros: { stHet: { sets: { het: { t: t().map(x => x + ${at}), f: Float32Array.of(0, NaN, 0, 0, 0, 0), cols: { t: 1, f: 2 } } }, row: { lines: [0, 1].map(c => ({ ds: "het", name: "f", c, color: "#000", label: "p" + c })) } } }`;
  const FIPS = `zeros: { hgFips: { sets: { fips: { t: t(), spec: new Uint8Array(6), specLog: new Float32Array(6).fill(-Infinity), etab: Float32Array.of(100, 200), eidx: new Uint8Array(3), store: [0, 8], cols: { t: 1, spec: 2, etab: 2, eidx: 1 } } } } }`;
  const EPIC = `zeros: { geEpiE: { sets: { epiE: { t: t(), v: new Float32Array(3), cols: { t: 1, v: 1 } } } } }`;
  const source = (craft) => `(() => { let V; Object.defineProperty(window, "HSO_SOURCE", { configurable: true, get: () => V, set(v) { V = v; v.mission = async () => {
    const t = () => Float64Array.from({ length: 3 }, (_, i) => (${Date.parse(AT)} - V.t0) / 1000 + 60 * i), b = new Float32Array(12).fill(5); return Object.assign({ bu: null, label: "" }, ${craft}); }; } }); })();`;
  const NOT = "Not drawn: none of its own values is above 0, and the ", runs = {}, FRAMES = "await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));";
  for (const [name, key, craft, file, said, cells] of [
    ["none", "sta", `{ sv: { ${F} } }`, null], ["HET", "sta", `{ sv: { ${F} }, ${HET(0)} }`, "HET flux", `${NOT}axis is logarithmic.`, "0,nan 0,0 0,0"], ["HET, not in the range", "sta", `{ sv: { ${F} }, ${HET(1e6)} }`, null],
    ["HET alone", "sta", `{ sv: {}, ${HET(0)} }`, "HET flux", `${NOT}axis is logarithmic.`, "0,nan 0,0 0,0"], ["FIPS", "messenger", `{ sv: { ${F} }, ${FIPS} }`, "FIPS H⁺", `${NOT}color scale is logarithmic.`, "0,0 0,0 0,0"],
    ["HET, in its own tab", "sta&stack=b", `{ sv: { ${F} }, ${HET(0)} }`, "HET flux", `${NOT}axis is logarithmic.`, "0,nan 0,0 0,0"], ["EPIC's electrons", "geotail", `{ sv: { ${F} }, ${EPIC} }`, "EPIC e⁻", `${NOT}axis is logarithmic.`, "0 0 0"]]) {
    const P = await open(`app.html?t=${AT}&solo=${key}`, { answer: none, hook: source(craft), w: 1440, h: 900 }); await P.until(`const b = document.querySelector(".fw .panel-loading"); return b && b.hidden`); await P.js(FRAMES);
    const picture = await P.js(`return document.querySelector(".fw-plot").toDataURL()`); await P.js(`const f = URL.createObjectURL; URL.createObjectURL = (b) => { window.__saved = b; return f.call(URL, b); }; document.querySelector(".fw-csv").click();`); const z = await P.js("return window.__saved && await __saved.text()") || "";
    runs[name] = picture; const csv = file && z.split("PK\u0003\u0004").find(x => x.includes(`${file}.csvtime_utc`)) || "", rows = csv.split("\n").filter(l => /^\d{4}-/.test(l)).map(l => l.split(",").slice(1).map(x => /^[\d.nan]+/.exec(x)[0]).join()).join(" ");
    eq([/\.csv — (HET flux|FIPS H⁺|EPIC e⁻)/.test(z), said ? z.includes(said) : !/Not drawn/.test(z), rows], [!!file, true, cells || ""], `${name}: ${(/README[\s\S]{0,1500}/.exec(z) || [z.slice(0, 300)])[0]}`);
    if (name === "HET alone") ok(!/Not saved, with no data[^\n]*HET/.test(z), "a product that is saved is not among those without data"); eq(P.errors, [], `${name}: no error in the page`); await P.close();
  }
  ok(runs.none.length > 5000 && runs.HET === runs.none, "the figure is the same with HET's zeros as without");
  // GOES's own answers. LASP's rows: protons >1 MeV above 0, >500 MeV at 0 with a missing one, and the rest of them, as the electrons >0.8 and >4 MeV, its fill; the electrons >2 MeV
  // above 0, or at 0, or everything at 0. A channel at 0 has a file of its own beside that of the drawn ones; one without data is nowhere
  // (the lines are counted from the file's name on: before it stands the file's time in two bytes, and from 01:16 to 01:23 on the reader's clock one of them is a line's end)
  for (const [name, p1, e2, address] of [["with others above 0", 5, 7, ""], ["the electrons at 0", 5, 0, ""], ["the same in its own tab", 5, 0, "&stack=b,gP"], ["all of them at 0", 0, 0, ""]]) {
    const L = -100000, rows = Array.from({ length: 24 }, (_, i) => [new Date(Date.parse("2024-05-11T00:00:00Z") + 3e5 * i).toISOString(), p1, L, L, L, L, L, L, e2, L, L, i === 6 ? L : 0].join()).join("\n");
    const P = await open(`app.html?t=2024-05-11T01:00:00Z&solo=g16${address}`, { w: 1440, h: 900, answer: (url) => (/goesp_part_flux_P5M/.test(url) ? { body: `time,${Array.from({ length: 11 }, (_, i) => `c${i}`).join()}\n${rows}\n` } : /lasp\.colorado\.edu/.test(url) ? { body: "time,a\n\n" } : null) });
    await P.until(`const b = document.querySelector(".fw .panel-loading"); return b && b.hidden`); await P.js(FRAMES);
    await P.js(`const f = URL.createObjectURL; URL.createObjectURL = (b) => { window.__saved = b; return f.call(URL, b); }; document.querySelector(".fw-csv").click();`); const z = await P.js("return window.__saved && await __saved.text()") || "";
    const says = (z.match(/^\d\d [^\n]*\.csv — [^\n]*/gm) || []).map(l => l.replace(/^\d\d (.*?)\.csv — .*?: (.*?) \(.*$/, "$1: $2") + (/ rows\. Not drawn: none of its own values is above 0, and the axis is logarithmic\.$/.test(l) ? ", not drawn" : "")), first = (z.split("PK\u0003\u0004").find(x => /Protons[^\n]*0 throughout\)\.csvtime_utc/.test(x)) || "").split(".csvtime_utc").pop().split("\n").slice(1, 3).map(l => l.split(",").slice(1).join());
    const [HP, HE] = ["Protons", "Electrons"].map(x => `${x} >E, primary feed`), zero = " (0 throughout)", low = HP.replace(">", "-"), lowE = HE.replace(">", "-");
    eq([says, first], [[...(p1 ? [`${low}: >1 MeV`] : []), ...(e2 ? [`${lowE}: >2 MeV`] : []), `${low}${zero}: ${p1 ? "" : ">1 MeV, "}>500 MeV, not drawn`, ...(e2 ? [] : [`${lowE}${zero}: >2 MeV, not drawn`])], [p1 ? "nan" : "0,nan", p1 ? "0" : "0,0"]], `GOES, ${name}: ${(/README[\s\S]{0,1700}/.exec(z) || [z.slice(0, 300)])[0]}`);
    ok(!/Not saved, with no data[^\n]*feed|not known whether the satellite|0\.8 MeV|>4 MeV|>10 MeV/.test(z), "and a channel without data is not named");
    if (!p1) eq(await P.js(`const b = document.querySelector(".fw-banner"); return b.hidden ? "" : b.querySelector(".fw-bt").textContent`), "Only integral particle fluxes came for this window. They are 0 throughout and are not drawn. A saved file has them.", "nothing but zeros: the window says so");
    eq(P.errors, [], "no error in the page"); await P.close();
  }
  // Geotail's own answers, with nothing but EPIC's electrons at 0: a figure without a line says why
  const zero = Array.from({ length: 100 }, (_, i) => `${new Date(Date.parse("2008-02-14T02:40:00Z") + 96e3 * i).toISOString()},${Array(12).fill("-1.0E31").join()},0`).join("\n") + "\n", NODATA = { body: JSON.stringify({ status: { code: 1201, message: "OK - no data for time range" } }) };
  const P = await open("app.html?t=2008-02-14T04:00:00Z&solo=geotail", { w: 1440, h: 900, answer: (url) => (/\/hapi\/data\?id=/.test(url) ? (/id=GE_K0_EPI/.test(url) ? { body: zero } : NODATA) : null) }); await P.until(`const b = document.querySelector(".fw .panel-loading"); return b && b.hidden`);
  const NOTE = "Only EPIC's electron flux came for this window. It is 0 throughout and is not drawn. A saved file has it."; eq(await P.js(`const b = document.querySelector(".fw-banner"); return b.hidden ? "" : b.querySelector(".fw-bt").textContent`), NOTE, "nothing but zeros: the window says so");
  await P.js(`const f = URL.createObjectURL; URL.createObjectURL = (b) => { window.__saved = b; return f.call(URL, b); }; document.querySelector(".fw-csv").click();`); const z = await P.js("return window.__saved && await __saved.text()") || "";
  ok(z.includes(`The window's note: ${NOTE}`) && /EPIC e⁻\.csv — [^\n]* rows\. Not drawn/.test(z), `and they are in the saved file: ${(/README[\s\S]{0,1500}/.exec(z) || [z.slice(0, 300)])[0]}`);
  if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, "geotail_zeros.png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); eq(P.errors, [], "no error in the page"); await P.close();
};
CHECKS["an energy channel that is 0 all through the window is in the saved file, beside the others: MAVEN, STEREO-A, Geotail, MESSENGER"] = async (open) => {
  // The archives' own answers, made up: in each product one channel at 0 in all that is loaded, with one record missing, one above 0 only in the hour before the figure, and the rest above 0.
  // What is missing has a mark of its own, which is not 0: -1.0E31 from CDAWeb, nan from AMDA, and for LEP's counts a value below 0. (Voyager and New Horizons have no data window on the site.)
  const I = (n) => Array.from({ length: n }, (_, i) => i), NODATA = { body: JSON.stringify({ status: { code: 1201, message: "OK - no data for time range" } }) }, FILL = "-1.0E31";
  const flux = (none, before, all, fill = FILL) => (i, k) => (none.includes(k) ? (i === 60 ? fill : 0) : all || (before.includes(k) && i >= 30) ? 0 : 5 + k % 9);
  const lep = (i, k) => (k < 4 ? 100 : k === 260 ? 0 : k > 260 ? Math.round(30 * 1.25 ** ((k - 261) % 32)) : flux([128, 129, 130, 131], [120, 121, 122, 123], false, -1)(i, k < 132 ? k : k - 128));
  const HET = { parameters: [{ name: "Time" }, { name: "Electron_Flux", bins: [{ centers: [1, 2, 3.4] }] }, { name: "Proton_Flux", bins: [{ centers: I(11).map(i => 14 + 5 * i) }] }], stopDate: "2025-12-31T00:00:00Z" };
  // the address, the answers [columns, their values], and of each file: its columns, how many are 0 with a record missing, how many are 0, and how many are above 0
  const KP = (all) => [24, (i, k) => (k < 6 ? 3 : k === 23 ? 500 : k > 8 && k < 12 ? 2 : flux([7, 13, 20], [8, 12, 19], all)(i, k))];
  for (const [name, address, step, sets, want] of [
    ["MAVEN", "2017-06-22T04:00:00Z&solo=maven&stack=b,elecSpec,mvStaN,mvSep,mvNgims", 60e3, { MVN_SWE_L2_SVYSPEC: [64, flux([60], [61])], "MVN_INSITU_KP-4SEC": KP() },
      { "SWEA e⁻": [64, 1, 1, 62], "STATIC nᵢ": [3, 1, 1, 1], "SEP ions, e⁻": [4, 1, 1, 2], "NGIMS neutrals": [7, 1, 1, 5] }],
    ["MAVEN, with the key parameters at 0", "2017-06-22T04:00:00Z&solo=maven&stack=b,elecSpec,mvSep", 60e3, { MVN_SWE_L2_SVYSPEC: [64, flux([60], [61])], "MVN_INSITU_KP-4SEC": KP(true) }, { "SWEA e⁻": [64, 1, 1, 62], "SEP ions, e⁻, not drawn": [4, 1, 3, 0] }],
    ["MAVEN, with SEP alone, at 0", "2017-06-22T04:00:00Z&solo=maven&stack=mvSep", 60e3, { MVN_SWE_L2_SVYSPEC: [64, flux([60], [61])], "MVN_INSITU_KP-4SEC": KP(true) }, { "SEP ions, e⁻, not drawn": [4, 1, 3, 0] }],
    ["STEREO-A", "2023-05-11T03:00:00Z&solo=sta", 60e3, { STA_L1_HET: [14, flux([12], [1])] }, { "HET flux": [14, 1, 1, 12] }],
    ["Geotail", "2008-02-14T04:00:00Z&solo=geotail&stack=b,geLepE,geLepI,geEpi,geEpiE", 60e3, { GE_K0_EPI: [13, flux([10], [9, 12])], GE_K0_LEP: [325, lep] },
      { "LEP e⁻": [32, 1, 1, 30], "LEP ions": [32, 1, 1, 30], "EPIC ions": [12, 1, 1, 10], "EPIC e⁻, not drawn": [1, 0, 1, 0] }],
    ["MESSENGER", "2013-05-11T03:00:00Z&solo=messenger", 60e3, { "mess-fips-espec": [64, flux([5], [6], false, "nan")] }, { "FIPS H⁺": [60, 1, 1, 58] }]]) {
    const at = Date.parse(address.slice(0, 20)), P = await open(`app.html?t=${address}`, { w: 1440, h: 900, answer: (url) => { const [, what, id] = /\/hapi\/(data|info)\?id=([^&]+)/.exec(url) || []; if (!what) return null; if (what === "info") return id === "STA_L1_HET" ? { body: JSON.stringify(HET) } : { status: 404, body: "{}" };
      const [n, f] = sets[id] || []; return f ? { body: I(90).map(i => `${new Date(at - 3600e3 + step * i).toISOString()},${I(n).map(k => f(i, k)).join()}`).join("\n") + "\n" } : NODATA; } });
    await P.until(`const b = document.querySelector(".fw .panel-loading"); return b && b.hidden`, 30e3); await P.js("await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));");
    await P.js(`const f = URL.createObjectURL; URL.createObjectURL = (b) => { window.__saved = b; return f.call(URL, b); }; document.querySelector(".fw-csv").click();`); const z = await P.js("return window.__saved && await __saved.text()") || "", got = {};
    for (const [, no, file, says] of z.matchAll(/^(\d\d) ([^\n]*)\.csv — ([^\n]*)/gm)) { const rows = (z.split("PK\u0003\u0004").find(x => x.includes(`/${no} ${file}.csvtime_utc`)) || "").split("\n").slice(1).filter(l => /^\d{4}-/.test(l)).map(l => l.split(",").slice(1).map(x => (/^(nan|[\d.e+-]+)/.exec(x) || [""])[0]));
      const of = (k) => { const v = rows.map(r => r[k]), m = v.filter(x => x === "nan").length; return v.length < 50 || v.includes("") ? "short" : m > 1 ? "missing" : v.some(x => Number(x) > 0) ? (m ? "holed" : "above") : m ? "0, one missing" : "0"; }, n = I((rows[0] || []).length).map(of);
      got[file + (/Not drawn: none of its own values is above 0/.test(says) ? ", not drawn" : "")] = [n.length, ...["0, one missing", "0", "above"].map(x => n.filter(y => y === x).length)]; }
    eq(got, want, `${name}: ${(/README[\s\S]{0,1600}/.exec(z) || [z.slice(0, 300)])[0]}`); eq(P.errors, [], `${name}: no error in the page`); await P.close();
  }
};
CHECKS["Geotail's rows and where they are from"] = async (open) => {
  // made-up records in the files' units: two hours in the magnetosphere, where the definitive file has no velocity, and two in the wind, slow in the second hour
  const at = Date.parse("2008-02-14T04:00:00Z"), I = (n) => Array.from({ length: n }, (_, i) => i), csv = (n, step, f) => I(n).map(i => { const t = at - 7200e3 + step * i; return `${new Date(t).toISOString()},${f(t >= at, t >= at + 3600e3)}`; }).join("\n") + "\n", NO = "-1.0E31";
  const ROWS = { GE_K0_CPI: csv(225, 64e3, (w, slow) => (w ? (slow ? "2.4,540,-310,-15,5,6,40,-310,-30" : "2.4,2100,-590,-15,5,6,150,-590,-60") : `0.04,${NO},${NO},${NO},${NO},0.9,1300,-12,8`)), GE_H0_CPI: csv(150, 96e3, (w, slow) => (w ? `${slow ? -310 : -600},-20,3,${slow ? 40000 : 160000},2.6` : `${NO},${NO},${NO},${NO},${NO}`)), GE_K0_MGF: csv(225, 64e3, (w) => (w ? "-28,16,18" : "150,40,220")), GE_K0_EPI: csv(150, 96e3, () => [...I(12).map(c => 10 ** (3 - c / 4)), 500].join()) };
  const NODATA = { body: JSON.stringify({ status: { code: 1201, message: "OK - no data for time range" } }) }, answer = (url) => { const id = /\/hapi\/data\?id=([^&]+)/.exec(url); return id ? (ROWS[id[1]] ? { body: ROWS[id[1]] } : NODATA) : null; };
  const P = await open("app.html?t=2008-02-14T04:00:00Z&solo=geotail", { w: 1440, h: 900, answer }); await P.until(`const b = document.querySelector(".fw .panel-loading"); return b && b.hidden`);
  const box = await P.js(`const r = document.querySelector(".fw-over").getBoundingClientRect(); return [r.x, r.y, r.width, r.height]`);
  for (const x of [0.3, 0.8]) for (const y of [0.1, 0.3, 0.5, 0.7, 0.9]) await P.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box[0] + box[2] * x, y: box[1] + box[3] * y });
  await P.js("await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));"); eq(P.errors, [], "the pointer over every row throws nothing");
  await P.js(`document.querySelector(".fw .fw-sb").click(); [...document.querySelectorAll(".fw-side button, .fw-side summary")].find(b => b.textContent.trim() === "CPI").click();`); const T = (await P.js(`return document.querySelector(".fw-side").textContent`)).replace(/\s+/g, " ");
  for (const name of ["Ion density (CPI hot plasma, GE_K0_CPI; solar wind, GE_H0_CPI)", "Ion velocity V (≈GSE, CPI solar wind, GE_H0_CPI)", "Tᵢ, scalar (CPI hot plasma, GE_K0_CPI; solar wind, GE_H0_CPI)"]) ok(T.includes(name), `the tools name the row "${name}": ${T.slice(0, 700)}`);
  await P.js(`const f = URL.createObjectURL; URL.createObjectURL = (b) => { window.__saved = b; return f.call(URL, b); }; document.querySelector(".fw-csv").click();`); const z = await P.js("return window.__saved && await __saved.text()") || "";
  ok(/moved from the archive's time tag, their start, to their middle: [^\n]*GE_K0_MGF by 23 s/.test(z) && /GE_H0_CPI by 48 to 50 s/.test(z), "a saved file says which records were moved, and by how much: each by half of its own 96 s, the last by half of 99 s"); ok(/Ion density[^\n]*rows\. From CPI hot plasma, GE_K0_CPI; CPI solar wind, GE_H0_CPI\./.test(z) || /N[^\n]*rows\. From CPI hot plasma, GE_K0_CPI; CPI solar wind, GE_H0_CPI\./.test(z), `and where a row's values are from: ${(/README[\s\S]{0,2600}/.exec(z) || [""])[0]}`);
  ok(z.includes("\nIn solar wind below about 325 km/s, the density of CPI's definitive file often reads low.\n"), "and what is doubtful of them, as the window itself says");
  // EPIC's ions, picked: the energies they are drawn at, under the row's name
  const EPIC = "The energies of EPIC's ion channels come from one table for all records. They are not checked for each record.", side = `return document.querySelector(".fw-side").textContent.replace(/\\s+/g, " ")`;
  ok(!(await P.js(side)).includes(EPIC), "without EPIC's ions the tools say nothing of their energies");
  await P.js(`[...document.querySelectorAll(".fw-side button")].find(b => b.textContent.trim() === "LEP · EPIC").click(); document.querySelector('.fw-side [data-kind="geEpi"]').click();`); await P.js("await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));");
  ok((await P.js(side)).includes(EPIC), `with them they say that one table has them: ${(await P.js(side)).slice(0, 900)}`);
  if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, "geotail_epic.png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  eq(P.errors, [], "no error in the page"); await P.close();
};
run(CHECKS, (name, e) => ok(false, `${name}: ${e.message}`)).then((seen) => {
  console.log(`${seen ? Object.keys(CHECKS).join("\n") : ""}\n\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
}).catch((e) => { console.log("  FAIL", e); process.exit(1); });

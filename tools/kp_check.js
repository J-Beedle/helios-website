#!/usr/bin/env node
/* An assumed Kp is called assumed, at any time (js/hsoview.js, js/hso.js, js/hso-live.js), and a measured one is named with its time where field lines
 * and feet are traced with it: they are drawn for the moment loaded, wherever the time bar stands. Of a past moment without Kp and AL the Aurora card,
 * a spacecraft's card, the lines' key and the View menu all say "assumed", the LEO view says so in a line, and the data list has no check mark.
 * The page's own scripts on made-up answers (tools/mms_positions_check.js). No network.
 * Run: node tools/kp_check.js [another copy of the site]     (exit status 1 on any failure; some 20 s)
 */
"use strict";
const fs = require("fs"), path = require("path");
const { open, AT, MIN, HOUR, iso } = require("./mms_positions_check.js");
let fails = 0, passes = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
function eq(v, ref, what) { const a = JSON.stringify(v), b = JSON.stringify(ref); ok(a === b, `${what}: ${a}, expected ${b}`); }
async function part(what, f) { console.log(what); try { await f(); } catch (e) { ok(false, `${what}: threw ${e && e.stack}`); } }

const NODATA = '{\n"HAPI": "2.0",\n"status": {"code": 1201, "message": "OK - no data for time range"}\n}\n', RE = 6371.2;
/** OMNI2's hourly KP1800 (stamped HH:30) as code(ms) has it, and AL as al(ms) has it; null for no value at all. */
const indices = (code, al = null) => (id, a, b) => {
  const hourly = id === "OMNI2_H0_MRG1HR", f = hourly ? code : al, step = hourly ? HOUR : MIN, out = [];
  for (let t = Math.floor(a / step) * step + (hourly ? 30 * MIN : 0); f && t < b; t += step) if (t >= a) out.push(`${iso(t)},${f(t)}\n`);
  return out.join("") || NODATA;
};
/** THEMIS-A at 8 R_E toward the Sun, inside the magnetopause, and MMS from SSCWeb: MEC, which has a Kp of its own, has nothing here. */
const sats = (id, ms) => (id === "themisa" ? [8 * RE, 1500 + (ms - AT) / 1e5, 2000] : /^mms/.test(id) ? [20 * RE, (ms - AT) / 1e5, 0] : null), NOMEC = { all: { rows: () => false } };
const LIST = "Kp (OMNI2) and AL (OMNI)", OVAL = "The oval is drawn for an assumed Kp of 2.", NOTE = `No Kp or AL for this time. ${OVAL}`, REFUSED = `No Kp or AL: OMNI did not send them. ${OVAL}`, LINES = "The field lines are drawn for an assumed Kp of 2.", MENU = "IGRF-14 with T89 (Tsyganenko 1989)";
/** The View menu's own line on the model, by its own code (js/hso.js), for this view. */
const src = fs.readFileSync(path.join(__dirname, "../js/hso.js"), "utf8"), capCode = /const modelCap = \(\) => \{([\s\S]*?)\n    \};/.exec(src)[1];
const menu = (p) => { const el = {}; new Function("box", "st", "scene", capCode)({ querySelector: () => el }, { model: p.view.fieldModel }, p.view); return el.textContent; };
/** What a page says of its Kp with T89 on: the Aurora card, the spacecraft's card, the menu, the LEO view's line. */
async function said(o, t = 7200) {
  const p = await open(Object.assign({ mec: NOMEC, ssc: sats }, o)); p.words(t); p.view.setFieldModel("t89"); p.view.setView("auroraCard", true);
  const leo = p.words(t, "leo"), a = p.view.auroraInfo(); p.words(t, "mag");
  const card = p.cardOf("contextmenu", /FIELD LINE/);
  return { p, oval: a.oval, from: a.ovalFrom, feet: a.feet, menu: menu(p), card: (card || []).find(l => /FIELD LINE/.test(l)), note: leo.filter(x => /oval is drawn/.test(x)), list: p.list[LIST], errors: p.errors };
}

(async () => {
  await part("a past moment without Kp and without AL", async () => {
    const ASSUMED = { oval: "Starkov 1994 · assumed Kp 2.0", from: "Kp: assumed. No index loaded.", feet: "Spacecraft feet: IGRF-14 + T89, assumed Kp 2.0.", menu: `${MENU} at an assumed Kp of 2.0. No Kp was found for this moment.`, card: "FIELD LINE · IGRF-14 + T89, assumed Kp level 2", note: [NOTE] };
    for (const [what, index, status] of [["no data", () => NODATA, "none"], ["fills alone", indices(() => 99, () => 99999), "none"], ["refused", () => 403, "error"], ["one refused, the others empty", (id) => (id === "OMNI_HRO_1MIN" ? 403 : NODATA), "error"], ["answered without a byte", () => "", "short"]]) {
      const { p, list, errors, ...s } = await said({ index });
      eq(s, { ...ASSUMED, note: [status === "none" ? NOTE : REFUSED], menu: ASSUMED.menu.replace(/No Kp.*/, /^refused|byte$/.test(what) ? "OMNI did not send it." : "$&") }, what); eq([list, errors, p.S.kpSrc], [status, [], "assumed"], `${what}: the data list`);
    }
  });
  await part("while it is awaited", async () => {
    // (MMS's positions are awaited to the end of these two, from SSCWeb, which has no Kp)
    const some = async (o) => { const p = await open({ mec: NOMEC, ssc: "silent", ...o }); p.words(); p.view.setFieldModel("t89"); p.view.setView("ref", true); return [p.words(7200, "leo").filter(x => /oval is drawn/.test(x)), menu(p).replace(/^.*2\.0\. /, ""), p.words(7200, "mag").some(x => x.includes(LINES)), p.S.waits.mms, p.errors]; };
    eq(await some({ index: () => null }), [[`The Kp and AL of this time have not come yet. ${OVAL}`], "The Kp of this time has not come yet.", true, 1, []], "OMNI2 is still asked");
    eq(await some({ index: () => 403 }), [[REFUSED], "OMNI did not send it.", true, 1, []], "it has refused, and MMS alone is awaited");
    const p = await open({ mec: NOMEC, ssc: 403, index: () => 403 }); p.words(); p.view.setFieldModel("t89"); const has = () => p.words(7200, "mag").some(x => x.includes(LINES)), a = has(); p.view.setView("ref", true); eq([a, has()], [false, true], "without a spacecraft there is no line to speak of, but for the reference lines");
    eq(await some({ index: (id) => (/HRO/.test(id) ? null : NODATA) }), [[`The Kp and AL of this time have not come yet. ${OVAL}`], "No Kp was found for this moment.", true, 1, []], "OMNI2 has none, and AL is awaited");
  });
  await part("a measured one", async () => {
    for (const [code, kp, level] of [[20, "2.0", 2], [33, "3.3", 3], [0, "0.0", 0]]) {
      const { p, ...s } = await said({ index: indices(() => code) });
      eq([s.oval, s.from, s.feet, s.menu, s.note, s.list, s.errors], [`Starkov 1994 · Kp ${kp} (OMNI2)`, "Kp: OMNI2, through NASA CDAWeb.", `Spacecraft feet: IGRF-14 + T89, Kp ${kp} at 12:00 UTC.`, `${MENU} for Kp ${kp} at 12:00 UTC.`, [], "ok", []], `Kp ${kp}`);
      ok(/^FIELD LINE · IGRF-14 \+ T89, Kp level \d at 12:00 UTC$/.test(s.card) && s.card.includes(`level ${level} `), `Kp ${kp}: the spacecraft's card (${s.card})`);
    }
    const m = await said({ mec: undefined, ssc: sats, index: () => NODATA });
    eq([m.oval, m.feet, m.menu], ["Starkov 1994 · Kp 5.0 (MMS MEC)", "Spacecraft feet: IGRF-14 + T89, Kp 5.0 at 12:00 UTC.", `${MENU} for Kp 5.0 at 12:00 UTC.`], "MEC's own, where OMNI2 has none");
  });
  await part("as the time moves", async () => {
    // Kp 2 to 12:00 UT, 5 after it: the oval follows the time bar, the lines and the feet do not
    const step = indices((t) => (t < AT ? 20 : 50)), a = await said({ index: step }, 3600), b = await said({ index: step }, 7200);
    eq([a.oval, a.feet, a.menu], ["Starkov 1994 · Kp 2.0 (OMNI2)", "Spacecraft feet: IGRF-14 + T89, Kp 5.0 at 12:00 UTC.", `${MENU} for Kp 5.0 at 12:00 UTC.`], "an hour before the moment loaded: the feet name their time");
    eq([b.oval, b.feet], ["Starkov 1994 · Kp 5.0 (OMNI2)", "Spacecraft feet: IGRF-14 + T89, Kp 5.0 at 12:00 UTC."], "at it");
    // Kp for the moment alone, none two hours on; and the other way round
    const now = indices((t) => (t < AT + 3 * HOUR && t >= AT ? 40 : 99)), gone = await said({ index: now }, 0);
    eq([gone.oval, gone.feet, gone.note], ["Starkov 1994 · assumed Kp 2.0", "Spacecraft feet: IGRF-14 + T89, Kp 4.0 at 12:00 UTC.", [NOTE]], "the minute shown has none: the oval's is assumed, the feet's is not");
    const later = indices((t) => (t < AT ? 30 : 99)), c = await said({ index: later }, 0);
    eq([c.oval, c.feet, c.note], ["Starkov 1994 · Kp 3.0 (OMNI2)", "Spacecraft feet: IGRF-14 + T89, Kp 3.0 at 12:00 UTC.", []], "the nearest hour within 90 minutes still counts");
  });
  await part("AL without Kp", async () => {
    const s = await said({ index: indices(() => 99, () => -300) });
    ok(/^Starkov 1994 · AL −300 nT/.test(s.oval), `the oval is AL's: ${s.oval}`);
    eq([s.feet, s.note, s.list], ["Spacecraft feet: IGRF-14 + T89, assumed Kp 2.0.", [], "ok"], "the feet's Kp is assumed; the oval's line has nothing to say");
  });
  await part("Kp without AL, and AL without Kp, where the other was refused", async () => {
    const kp = indices(() => 33), al = indices(() => 99, () => -300);
    for (const [what, index, want] of [["AL refused", (id, ...ab) => (/HRO/.test(id) ? 403 : kp(id, ...ab)), "short"], ["Kp refused", (id, ...ab) => (/HRO/.test(id) ? al(id, ...ab) : 403), "short"],
      ["one of AL's two refused, and the other has it", (id, ...ab) => (id === "OMNI_HRO_1MIN" ? 403 : /HRO/.test(id) ? al(id, ...ab) : kp(id, ...ab)), "ok"],
      ["one of AL's two refused, and the other has none", (id, ...ab) => (id === "OMNI_HRO_1MIN" ? 403 : /HRO/.test(id) ? NODATA : kp(id, ...ab)), "short"], ["neither has any", (id, ...ab) => (/HRO/.test(id) ? NODATA : kp(id, ...ab)), "ok"]]) { const s = await said({ index }); eq([s.list, s.note, s.errors], [want, [], []], `${what}: the data list`); }
  });
  await part("the last days, which no archive's Kp has reached: NOAA's own list", async () => {
    const at = Date.UTC(2026, 11, 25, 13), LAST = `The oval is drawn for an assumed Kp of 2.`, file = JSON.stringify([9, 12, 15].map((h, i) => ({ time_tag: `2026-12-25T${String(h).padStart(2, "0")}:00:00`, Kp: [3, 4.33, 5][i], a_running: 5, station_count: 8 })));
    const now = async (o) => { const p = await open({ at, mec: NOMEC, ssc: sats, index: () => NODATA, ...o }); p.words(); p.view.setFieldModel("t89"); p.view.setView("auroraCard", true); return { p, says: () => [p.words(7200, "leo").filter(x => /oval is drawn/.test(x)).join(), p.view.auroraInfo().oval, menu(p).replace(/^[^)]*\) /, "")] }; };
    const a = await now({ noaa: () => file }); eq([...a.says(), a.p.list["Kp (NOAA SWPC)"], a.p.errors], ["", "Starkov 1994 · Kp 4.3 (NOAA SWPC)", "for Kp 4.3 at 13:00 UTC.", "ok", []], "it is used, and named");
    // refused: that is not "no Kp for this time", and it is asked for again
    let up = false; const b = await now({ noaa: () => (up ? file : 503) }); eq([...b.says(), b.p.list["Kp (NOAA SWPC)"], b.p.errors], [`No Kp: NOAA SWPC did not send it. ${LAST}`, "Starkov 1994 · assumed Kp 2.0", "at an assumed Kp of 2.0. NOAA SWPC did not send it.", "error", []], "refused");
    up = true; b.p.S.askAgain(); for (let k = 0; k < 400 && b.p.S.kp === 2; k++) await new Promise(r => setTimeout(r, 5)); eq([b.p.S.kp, b.p.S.kpSrc, b.says()[0]], [4.33, "NOAA", ""], "asked again, it joins the view");
    const c = await now({ noaa: () => 503, index: () => 403 }); eq(c.says()[0], `No Kp or AL: OMNI did not send them. ${LAST}`, "OMNI and NOAA have both refused: OMNI's is the one that is named");
  });
  await part("the oval turned off, and IGRF alone", async () => {
    const p = await open({ mec: NOMEC, ssc: sats, index: () => NODATA }); p.words();
    p.view.setView("oval", false); eq(p.words(7200, "leo").filter(x => /oval is drawn/.test(x)), [], "no line for an oval that is not drawn");
    p.view.setView("oval", true); p.view.setView("auroraCard", true); p.view.setFieldModel("igrf"); p.words(7200, "leo");
    eq([p.view.auroraInfo().feet, menu(p)], ["Spacecraft feet: IGRF-14 alone.", "IGRF-14 alone: the internal field, with no open flux. The trace stops at 60 Rₑ. A line that goes past it is dashed."], "IGRF has no Kp");
  });
  console.log(`${passes} checks passed, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})();

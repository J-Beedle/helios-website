#!/usr/bin/env node
/* What a past moment's boundaries are drawn for, and what the view says of it (js/omni.js, context() in js/hso-live.js, js/hsoview.js):
 *   - plasma and field each from the nearest minute that has them, at most 30 minutes from the time shown. Past that: 2 nPa and Bz 0;
 *   - the view says so in one line, and so does each card that names a region. A wind more than 5 minutes old is said with its age;
 *   - "no data" and "failed" in the data list are two things, and neither is a check mark;
 *   - HRO2 is drawn for, and HRO where that has nothing, by js/omni.js's join. The cards name the version, and the view says where HRO2 did not answer;
 *   - the IMF dial and the faint outlines of one and two hours before follow the time shown.
 * The page's own scripts on made-up answers (tools/mms_positions_check.js). No network.
 * Run: node tools/wind_check.js      (exit status 1 on any failure; some 10 s)
 */
"use strict";
const { open, WIND, AT, MIN, iso } = require("./mms_positions_check.js");
let fails = 0, passes = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
function eq(v, ref, what) { const a = JSON.stringify(v), b = JSON.stringify(ref); ok(a === b, `${what}: ${a}, expected ${b}`); }

const FILL = "9999.99,9999.99,9999.99,9999.99", NOFLOW = "99999.9,999.99,99.99", FIELD = "5,2,3,-3", FLOW = "400,5,1.6";
/** OMNI's rows over the span asked for: at(m) → the cells of the minute m minutes from the moment, or null for no row. */
const rows = (at) => (a, b) => { const out = []; for (let t = Math.ceil(a / MIN) * MIN; t < b; t += MIN) { const c = at(Math.round((t - AT) / MIN)); if (c) out.push(`${iso(t)},${c}\n`); } return out.join("") || NODATA; };
const NODATA = '{\n"HAPI": "2.0",\n"status": {"code": 1201, "message": "OK - no data for time range"}\n}\n', json = (code) => JSON.stringify({ HAPI: "2.0", status: { code, message: "x" } });
const only = (from, to, cells = `${FIELD},${FLOW}`) => rows(m => (m >= from && m <= to ? cells : `${FILL},${NOFLOW}`));

const BOUNDS = "The boundaries are drawn for", NONE = `${BOUNDS} an assumed 2 nPa and Bz 0.`;
/** The view's line on the wind, its rows joined again. */
const line = (w) => { const i = w.findIndex(x => /^(OMNI|No (IMF|solar)|Solar wind (measured|plasma)|IMF measured)/.test(x)); if (i < 0) return ""; const out = []; for (let k = i; k < w.length && !/^(☀|θc|MMS|\d+ km|TQF|Formation|[NS]$)/.test(w[k]) && out.join(" ").length < 200; k++) out.push(w[k]); return out.join(" "); };
const wind = (p) => p.list["OMNI solar wind"], drawn = (p, t = 7200) => { p.words(t); const q = p.view.boundaryAt(t); return [q.dpAssumed ? "2 assumed" : +q.dp.toFixed(2), q.bzAssumed ? "0 assumed" : q.bz]; };
const dial = (w) => w.find(x => /^θc/.test(x)) || null;
async function part(what, f) { console.log(what); try { await f(); } catch (e) { ok(false, `${what}: threw ${e && e.stack}`); } }

(async () => {
  await part("the wind is there", async () => {
    const p = await open(), w = p.words();
    eq([wind(p), drawn(p), line(w)], ["ok", [1.6, -3], ""], "drawn for it, and nothing is said");
    ok(dial(w) === "θc 135°", `the IMF dial: ${dial(w)}`);
    eq([p.cardOf("pointermove").length, p.cardOf("contextmenu", /MMS/).some(l => /assumed|earlier|later/.test(l))], [4, false], "the cards name the region, and whose wind it is drawn for");
  });
  await part("OMNI has nothing, or does not answer", async () => {
    const cases = [["fills alone", rows(() => `${FILL},${NOFLOW}`), "none"], ["HAPI's 1201", () => NODATA, "none"], ["1201 with a 404", () => [404, NODATA], "none"], ["1405, past the set's end", () => [400, json(1405)], "none"], ["204", () => 204, "none"], ["an empty answer", () => "", "none"],
      ["404", () => 404, "error"], ["500", () => [403, "offline"], "error"], ["HAPI's 1500", () => json(1500), "error"], ["a page in place of data", () => "<html><body>Service unavailable</body></html>\n", "error"], ["rows with cells missing", rows(() => "5,1"), "error"]];
    for (const [what, answer, status] of cases) {
      const p = await open({ wind: answer, wind2: answer }), w = p.words(), hover = p.cardOf("pointermove"), card = p.cardOf("contextmenu", /MMS/);
      eq([wind(p), drawn(p), line(w)], [status, ["2 assumed", "0 assumed"], `${status === "none" ? "OMNI has no data here." : "OMNI did not answer."} ${NONE}`], what);
      eq([hover && hover[1], card && card.find(l => /assumed/.test(l)), dial(w)], ["for an assumed 2 nPa and Bz 0", "for an assumed 2 nPa and Bz 0", null], `${what}: the hover card, the spacecraft's card, and no IMF dial`);
    }
  });
  await part("HRO2, and HRO where it has nothing", async () => {
    // HRO2: 2.5 nPa and Bz -6, HRO: 1.6 and -3
    const TWO = "8,2,3,-6,500,5,2.5", HRO = rows(() => `${FIELD},${FLOW}`);
    const says = async (o) => { const p = await open({ wind: HRO, ...o }), w = p.words(), c = p.cardOf("contextmenu", /MMS/) || []; return [wind(p), drawn(p), line(w)]; };
    eq(await says({ wind2: rows(() => TWO) }), ["ok", [2.5, -6], ""], "HRO2 is drawn for, and nothing is said");
    eq(await says({ wind2: rows(m => (m < -1 || m > 1 ? TWO : `${FILL},${NOFLOW}`)) }), ["ok", [2.5, -3], ""], "three minutes without it: the plasma is its next minute's, the field HRO's own minute");
    eq(await says({ wind2: rows(m => (Math.abs(m) > 9 ? TWO : `${FILL},${NOFLOW}`)) }), ["ok", [1.6, -3], ""], "19 minutes: HRO fills them");
    eq(await says({ wind2: () => NODATA }), ["ok", [1.6, -3], ""], "HRO2 has nothing here: HRO");
    eq(await says({ wind2: () => 403 }), ["short", [1.6, -3], "OMNI's HRO2 did not answer: the boundaries are drawn from its HRO."], "HRO2 refused: HRO, and the view says so");
    eq(await says({ wind: () => 403, wind2: rows(() => TWO) }), ["short", [2.5, -6], ""], "HRO refused: nothing of the boundaries is missing");
    const p = await open({ wind: HRO, wind2: rows(() => TWO) });
    eq(p.asks.filter(x => /^OMNI/.test(x)).sort(), ["OMNI_HRO2_1MIN", "OMNI_HRO_1MIN"], "one request for each");
    await p.source.mission("omni"); eq(p.asks.filter(x => /^OMNI/.test(x)).length, 2, "and none more for OMNI's window: it takes the same answers");
    const near = { ssc: (id) => (id === "goes19" || id === "themisa" ? [8 * 6371.2, 0, 0] : null), mec: { all: { rows: () => false } } }, card = async (o) => { const x = await open({ wind: HRO, ...near, ...o }); x.words(); return (x.cardOf("contextmenu", /THEMIS-A|GOES/) || []).filter(l => /^(Region|Wind)/.test(l)); };
    eq([await card({ wind2: rows(() => TWO) }), await card({}), await card({ wind2: () => 403 }), await card({ wind2: rows(m => (m < -1 || m > 1 ? TWO : `${FILL},${NOFLOW}`)) }), await card({ wind: () => 403, wind2: () => 403 })].map(l => l.slice(1).join(" ")),
      ["Wind: OMNI HRO2.", "Wind: OMNI HRO (HRO2 has no data here).", "Wind: OMNI HRO.", "Wind: OMNI HRO2. Its field: HRO.", ""], "a spacecraft's card names the version drawn");
    eq(await card({ wind2: rows(() => TWO), ssc: (id) => (id === "themisa" ? [25 * 6371.2, 0, 0] : null) }), ["Wind: OMNI HRO2."], "and so does that of one in the solar wind, whose region the bow shock decides");
  });
  await part("the nearest minute, at most 30 minutes away", async () => {
    const at = async (from, to, cells) => { const p = await open({ wind: only(from, to, cells) }), w = p.words(); return [...drawn(p), line(w)]; };
    eq(await at(-20, -20), [1.6, -3, "Solar wind measured 20 min earlier (OMNI HRO)."], "20 minutes old: drawn for, and its age said");
    eq(await at(12, 12), [1.6, -3, "Solar wind measured 13 min later (OMNI HRO)."], "12 minutes to come (its middle, 12.5)");
    eq(await at(-4, -4), [1.6, -3, ""], "a few minutes: nothing is said");
    eq([(await at(-30, -30))[0], (await at(-31, -31))[0], (await at(29, 29))[0], (await at(30, 30))[0]], [1.6, "2 assumed", 1.6, "2 assumed"], "29.5 minutes either way are near enough, 30.5 are not");
    eq(await at(-121, -119), ["2 assumed", "0 assumed", `No solar wind within 30 minutes. ${NONE}`], "two hours old: not used (until 2026-12-26 it was)");
    const late = await open({ wind: only(-20, -20) }), card = (late.words(), late.cardOf("pointermove"));
    eq(card[1], "solar wind of 20 min earlier", "and the card names its age");
  });
  await part("plasma and field each by itself", async () => {
    const p = await open({ wind: rows(m => `${m === -18 ? FIELD : FILL},${m === 3 ? FLOW : NOFLOW}`) });
    eq([drawn(p), line(p.words())], [[1.6, -3], "IMF measured 18 min earlier (OMNI HRO)."], "each from its own minute");
    const b = await open({ wind: rows(() => `5,2,3,9999.99,${FLOW}`) }), w = b.words();
    eq([wind(b), drawn(b), line(w), dial(w), b.cardOf("pointermove")[1]], ["ok", [1.6, "0 assumed"], `No IMF within 30 minutes. ${BOUNDS} an assumed Bz of 0.`, null, "for an assumed Bz of 0"], "no Bz: the pressure is measured, Bz is not");
    const n = await open({ wind: rows(() => `${FIELD},400,999.99,99.99`) });
    eq([drawn(n), line(n.words())], [["2 assumed", -3], `No solar wind plasma within 30 minutes. ${BOUNDS} an assumed 2 nPa.`], "a speed without a density makes no pressure");
  });
  await part("as the time moves", async () => {
    // the wind ends 40 minutes before the moment
    const p = await open({ wind: rows(m => (m < -40 ? `5,2,${m % 2 ? 3 : -3},-3,${FLOW}` : `${FILL},${NOFLOW}`)) }), T = (m) => 7200 + 60 * m;
    const a = p.words(T(-60)), b = p.words(T(-20)), c = p.words(T(0)), d = p.words(T(-60));
    eq([dial(a), line(a)], ["θc 135°", ""], "while it is there");
    eq([dial(b), line(b)], ["θc 135°", "Solar wind measured 21 min earlier (OMNI HRO)."], "21 minutes past its end");
    eq([dial(c), line(c), drawn(p)], [null, `No solar wind within 30 minutes. ${NONE}`, ["2 assumed", "0 assumed"]], "41 minutes past it the dial goes too");
    eq([dial(d), line(d)], [dial(a), ""], "and back");
    // the same boundary from another minute's wind: Bz and |B| hold, By turns
    const q = await open({ wind: rows(m => `5,2,${m < 0 ? 3 : 0},-3,${FLOW}`) });
    eq([dial(q.words(T(-10))), dial(q.words(T(10))), dial(q.words(T(-10)))], ["θc 135°", "θc 180°", "θc 135°"], "the dial follows By where the boundaries stay the same");
    ok(p.view.boundaryAt(T(0)).bzAssumed && !p.view.boundaryAt(T(-60)).bzAssumed, "boundaryAt says which of the two is assumed");
  });
  await part("with the boundaries off", async () => {
    const p = await open({ wind: () => 404 }); p.words(); p.view.setView("mp", false); p.view.setView("bs", false);
    eq([line(p.words()), p.cardOf("pointermove")[1]], ["", "for an assumed 2 nPa and Bz 0"], "no line of them, but the region's name still says it");
  });
  await part("an answer that breaks off", async () => {
    // half of it comes, and what follows is refused
    let n = 0; const half = rows(m => (m < 0 ? `${FIELD},${FLOW}` : null)), p = await open({ wind: (a, b) => (n++ ? 403 : half(a, b)) });
    eq([wind(p), drawn(p, 7200 - 600), line(p.words(7200 - 600))], ["short", [1.6, -3], ""], "before its end it is drawn for");
    eq(line(p.words(7200 + 3600)), `No solar wind within 30 minutes. ${NONE} OMNI's HRO answer stops at 11:59.`, "past its end the view says where it stops");
  });
  console.log(`${passes} checks passed, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})();

#!/usr/bin/env node
/* Checks tools/mro_data.js without the network: the two answers of Horizons kept in tools/mro_answers.json (2026-12-25), and
   a stand-in that answers as Horizons does, from the page's own table. Everything is written to a folder of its own. */
"use strict";
const fs = require("fs"), os = require("os"), path = require("path");
const MRO = require("./mro_data.js"), KEPT = JSON.parse(fs.readFileSync(path.join(__dirname, "mro_answers.json"), "utf8")), PAGE = path.join(__dirname, "..", "assets/data/mro");
let n = 0, bad = 0;
const same = (what, got, want) => { n++; const pass = JSON.stringify(got) === JSON.stringify(want); if (!pass) bad++; console.log(`${pass ? "ok  " : "FAIL"} ${what}${pass ? "" : `: ${JSON.stringify(got)} (expected ${JSON.stringify(want)})`}`); };
const iso = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " "), H6 = 6 * 3600e3, D = 864e5;
const top = fs.mkdtempSync(path.join(os.tmpdir(), "helios-mro-")), dir = path.join(top, "mro");
const fresh = () => { for (const f of fs.readdirSync(top)) fs.rmSync(path.join(top, f), { recursive: true }); fs.cpSync(PAGE, dir, { recursive: true }); };
/** Every file under the folder with its digest, in one line: the table and whatever was left beside it. */
const files = () => fs.readdirSync(top, { recursive: true }).filter(f => fs.statSync(path.join(top, f)).isFile()).sort().map(f => `${f}:${MRO.digest(fs.readFileSync(path.join(top, f)))}`).join();
const page = MRO.readTable(PAGE);
/** Horizons, from the page's table: o: { cut: the prediction's day in Horizons' words or null, or a function of the request's number, last (ms), state(t, s): what it sends for t, row(line, t),
 *  fail(k): throws or returns another text for the k-th request }. */
function stand(o = {}) {
  const asked = [], last = o.last ?? page.last;
  const ask = async (a, b, step = H6) => {
    asked.push([a, b, step]);
    const cut = typeof o.cut === "function" ? o.cut(asked.length) : o.cut === undefined ? "2026-Dec-22" : o.cut;
    const head = `  Trajectory starts after Centaur launch stage separation (cruise phase).\n${cut === null ? "" : `  Trajectory after ${cut} is a planning PREDICTION.\n`}`;
    const f = o.fail && o.fail(asked.length);
    if (typeof f === "string") return f;
    if (a > last) { const e = new Date(last + 3 * 3600e3 + 23 * 60e3).toUTCString().split(" "); return `${head}\nNo ephemeris for target "Mars Reconnaissance Orbiter (spacecraft)" after A.D. ${e[3]}-${e[2].toUpperCase()}-${e[1]} ${e[4]}.8146 UT\n`; }
    let out = `${head}$$SOE\n`;
    for (let t = a; t <= b; t += step) { const s = page.at(t), v = o.state ? o.state(t, s, asked.length) : s, line = `${(t / D + 2440587.5).toFixed(9)}, A.D. ${iso(t)}, ${v.map(x => ` ${(+x).toExponential(15).toUpperCase()}`).join(", ")},`; out += `${o.row ? o.row(line, t) : line}\n`; }
    return `${out}$$EOE\n`;
  };
  return { ask, asked };
}
const run = async (what, S, o = {}) => { const said = []; let error = null, r = null; try { r = await MRO[what]({ ask: S.ask, dir, pause: async () => {}, log: (l) => said.push(l), now: Date.UTC(2027, 0, 3, 15), ...o }); } catch (e) { error = e.message; } return { r, said, error }; };

(async () => {
  // the kept answers
  const K = MRO.ends(KEPT.past), S = MRO.rows(KEPT.states);
  same("Horizons' own answer: the last 6-hour state and the day the prediction starts", [iso(K.last), iso(K.cut)], ["2027-05-07 12:00", "2026-12-22 00:00"]);
  same("Horizons' own answer: an ordinary answer names that day too", /Trajectory after 2026-Dec-22 is a planning PREDICTION/.test(KEPT.states), true);
  same("Horizons' own states are the page's, to the page's rounding", S.length === 7 && S.every(({ t, s }) => { const p = page.at(t); return [0, 1, 2].every(k => Math.abs(p[k] - s[k]) <= 5.01e-4) && [3, 4, 5].every(k => Math.abs(p[k] - s[k]) <= 5.01e-7); }), true);
  // --check
  fresh();
  const before = files(), kept = [KEPT.past, KEPT.states];
  let R = await run("check", { ask: async () => kept.shift() });
  same("--check with the kept answers: the same", [R.r && R.r.same, R.said.length, /^The same: the table ends at 2027-05-07 12:00, the prediction starts on 2026-12-22, and 7 states /.test(R.said[0])], [true, 1, true]);
  let A = stand(); R = await run("check", A);
  same("--check asks for two answers, the second a few states", [A.asked.length, A.asked[1][2] / D >= 1, (A.asked[1][1] - A.asked[1][0]) / A.asked[1][2] <= 8], [2, true, true]);
  R = await run("check", stand({ cut: "2027-Jan-05", state: (t, s) => (t >= Date.UTC(2026, 11, 22) ? [s[0] + 5, ...s.slice(1)] : s) }));
  same("--check: another start of the prediction, and states that moved", [R.r.same, R.r.changes], [false, ["The prediction starts on 2027-01-05. In the page's table it starts on 2026-12-22.", "The states asked for in the prediction moved by up to 5.000 km."]]);
  R = await run("check", stand({ state: (t, s) => (t < Date.UTC(2026, 11, 22) ? [s[0], s[1] + 0.25, ...s.slice(2)] : s) }));
  same("--check: a fit that was corrected, with the same end and start", R.r.changes, ["The states asked for before the prediction moved by up to 0.250 km."]);
  R = await run("check", stand({ last: page.last - 40 * D }));
  same("--check: a table that ends earlier", R.r.changes, ["The table ends at 2027-03-28 12:00. The page's ends at 2027-05-07 12:00."]);
  R = await run("check", stand({ cut: null }));
  same("--check: an answer without the prediction's line", R.r.changes, ["Horizons' answer does not say where the prediction starts."]);
  R = await run("check", stand({ fail: (k) => (k === 2 ? "busy" : null) }));
  same("--check: no states came", R.error, "Horizons sent no states");
  same("--check writes nothing", files(), before);
  // a new table
  A = stand(); R = await run("build", A);
  const I = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")), old = page.index;
  same("a table read again and unchanged: the same files, the new day of reading", [R.error, I.digests, I.read, I.predictedAfter, A.asked.length], [null, old.digests, "2027-01-03", "2026-12-22", 23]);
  same("… and it says so by fit and prediction", R.said.filter(l => /states, \d+ moved/.test(l)), ["fit in both: 30364 states, 0 moved, median 0.000 km, largest 0.000 km", "predicted in both: 547 states, 0 moved, median 0.000 km, largest 0.000 km"]);
  fresh();
  R = await run("build", stand({ cut: "2027-Jan-05", state: (t, s) => (t >= Date.UTC(2026, 11, 24) ? [s[0] + (t - Date.UTC(2026, 11, 24)) / D, ...s.slice(1)] : s) }));
  const J = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
  same("a revision that ends on the same day: the changed years, and only they, have new addresses", [J.last, old.years.filter(y => J.digests[y] !== old.digests[y])], [old.last, [2026, 2027]]);
  same("… how far the states moved", R.said.filter(l => /states, \d+ moved/.test(l)), ["fit in both: 30364 states, 0 moved, median 0.000 km, largest 0.000 km", "predicted before, fit now: 56 states, 47 moved, median 5.000 km, largest 11.750 km (2027-01-04 18:00)", "predicted in both: 491 states, 491 moved, median 73.250 km, largest 134.500 km (2027-05-07 12:00)"]);
  // nothing is written where something is wrong, and nothing is left beside it
  const wrong = async (what, o, want, how = {}) => { fresh(); const was = files(), r = await run("build", stand(o), how); same(`${what}: it stops, and the files are as they were`, [r.error, files() === was], [want, true]); };
  await wrong("no start of the prediction in the answer", { cut: null }, "Horizons' answer does not say where the prediction starts. Nothing was changed. (--no-cutoff takes such a table.)");
  await wrong("a start in words it cannot read", { cut: "22 December 2026" }, "Horizons' answer does not say where the prediction starts. Nothing was changed. (--no-cutoff takes such a table.)");
  await wrong("a start past the table's end", { cut: "2028-Jan-01" }, "Horizons' prediction starts on 2028-01-01, outside the table. Nothing was changed.");
  await wrong("Horizons fails in the middle", { fail: (k) => { if (k === 12) throw new Error("Horizons 2016-01-01 00:00: HTTP 503"); } }, "Horizons 2016-01-01 00:00: HTTP 503");
  await wrong("two empty answers", { fail: (k) => (k === 12 || k === 13 ? "" : null) }, "Horizons sent no table for 2016");
  await wrong("a row is missing", { row: (l, t) => (t === Date.UTC(2015, 5, 1) ? "" : l) }, "2015: 1460 states, expected 1461");
  await wrong("a row is ten minutes off", { row: (l, t) => (t === Date.UTC(2015, 5, 1) ? l.replace(/^[\d.]+/, ((t + 600e3) / D + 2440587.5).toFixed(9)) : l) }, "2015: state 605 is at 2015-06-01 00:10, expected 2015-06-01 00:00");
  await wrong("a number is none", { state: (t, s) => (t === Date.UTC(2015, 5, 1) ? [NaN, ...s.slice(1)] : s) }, "2015: the state at 2015-06-01 00:00 is not a number");
  await wrong("a cell is empty", { row: (l, t) => (t === Date.UTC(2015, 5, 1) ? l.split(",").map((c, i) => (i === 4 ? " " : c)).join(",") : l) }, "2015: the state at 2015-06-01 00:00 is not a number");
  await wrong("a later answer names another start of the prediction", { cut: (k) => (k > 11 ? "2027-Jan-05" : "2026-Dec-22") }, "2016: Horizons names a prediction from 2027-01-05 on. Its first answer named a prediction from 2026-12-22 on.");
  await wrong("a later answer names no start", { cut: (k) => (k > 11 ? null : "2026-Dec-22") }, "2016: Horizons names no start of the prediction. Its first answer named a prediction from 2026-12-22 on.");
  await wrong("--no-cutoff, and a later answer names a start after all", { cut: (k) => (k > 11 ? "2026-Dec-22" : null) }, "2016: Horizons names a prediction from 2026-12-22 on. Its first answer named no start of the prediction.", { noCutoff: true });
  await wrong("Horizons renews its table between two years", { state: (t, s, k) => (k > 21 ? [s[0] + 3, ...s.slice(1)] : s) }, "1 January 2026 differs between the files of 2025 and 2026");
  // one empty answer is asked for again; a table without a prediction is taken on demand
  fresh(); A = stand({ fail: (k) => (k === 5 ? "" : null) }); R = await run("build", A);
  same("one empty answer: asked for again, and the table is whole", [R.error, A.asked.length], [null, 24]);
  fresh(); R = await run("build", stand({ cut: null }), { noCutoff: true });
  same("--no-cutoff: a table without a start of the prediction", [R.error, JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")).predictedAfter], [null, null]);
  // a run that was stopped between the two halves of its swap
  fresh(); const was = files(); fs.renameSync(dir, `${dir}.old`); R = await run("build", stand({ fail: () => { throw new Error("no answer"); } }));
  same("a run stopped in its swap: the next one puts the table back first", [R.error, files() === was], ["no answer", true]);
  // the second half of the swap fails: the new folder cannot take the old one's place
  fresh(); { const whole = files(), move = fs.renameSync; fs.renameSync = (a, b) => { if (a.endsWith(".new")) throw new Error("EACCES: permission denied"); return move(a, b); }; R = await run("build", stand()); fs.renameSync = move;
    same("the swap fails halfway: the old table is put back, and nothing is left beside it", [R.error, files() === whole], ["EACCES: permission denied", true]); }
  // a run that was stopped while it removed the old folder: the table is the new one, and what is left of the old one goes
  fresh(); fs.cpSync(dir, `${dir}.old`, { recursive: true }); fs.rmSync(path.join(dir + ".old", "2006.json")); fs.cpSync(dir, `${dir}.new`, { recursive: true }); R = await run("build", stand({ state: (t, s) => (t >= Date.UTC(2027, 3, 1) ? [s[0] + 1, ...s.slice(1)] : s) }));
  same("a run stopped while it removed the old table: the next one works, and leaves only the table", [R.error, fs.readdirSync(top), MRO.readTable(dir).at(page.last)[0] - page.at(page.last)[0]].map(x => (typeof x === "number" ? +x.toFixed(3) : x)), [null, ["mro"], 1]);
  same("git does not take what a stopped run leaves beside the table", ["new", "old"].every(x => fs.readFileSync(path.join(__dirname, "..", ".gitignore"), "utf8").split("\n").includes(`assets/data/mro.${x}/`)), true);
  // the page's own table
  same("the page's table is whole, and its digests are its files'", (() => { try { return !!MRO.verify(PAGE); } catch (e) { return e.message; } })(), true);
  fs.rmSync(top, { recursive: true });
  console.log(bad ? `${bad} of ${n} FAILED` : `all ${n} passed`);
  process.exit(bad ? 1 : 0);
})();

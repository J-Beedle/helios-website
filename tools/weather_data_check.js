/* Checks the weather's data (js/weather-data.js): NOAA's packed numbers against another program's reading of the same file, the directions against what the air does, every way of
 * packing it knows, files that are cut off or altered, which run and hour a time gets, which bytes are asked for, and what happens when a server fails. No network: tools/weather/ has
 * what the servers sent on 2026-12-31. Run: node tools/weather_data_check.js */
"use strict";
const crypto = require("crypto"), path = require("path"), fs = require("fs");
const W = require("../js/weather-data.js"), X = require("./weather_fixture.js");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL " + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m}: ${a} is not ${b} ± ${tol}`);
const why = (f) => { try { f(); return "nothing"; } catch (e) { return e.why || `${e.name}: ${e.message}`; } }, whyOf = (p) => p.then(() => "nothing", (e) => e.why || e.name);
const HOUR = 3600e3, DAY = 864e5, DEG = Math.PI / 180, U = (s) => Date.parse(s), say = (t) => new Date(t).toISOString().slice(0, 13), wait = (ms) => new Promise(r => setTimeout(r, ms));
const NX = 360, NY = 181, G = {};

// ── the numbers, against Unidata's netCDF-Java ──
{
  const E = JSON.parse(X.file("expected.json").reduce((s, b) => s + String.fromCharCode(b), ""));
  for (const [id, e] of Object.entries(E.fields)) {
    const f = W.decodeFor(X.RECORDED[id], id, X.RUN, X.AHEAD); G[id] = f.values;
    eq([f.nx, f.ny, f.step, say(f.run), say(f.valid)], [NX, NY, 1, "2026-12-30T18", "2026-12-31T00"], `${id}: the grid and the hour`);
    const v = Float32Array.from(f.values, x => x + 0);        // (−0 is 0)
    eq(crypto.createHash("sha256").update(Buffer.from(v.buffer)).digest("hex"), e.sha256, `${id}: all 65,160 values, bit for bit`);
    eq([Math.min(...v), Math.max(...v)], [e.lowest, e.highest], `${id}: lowest and highest`);
    E.places.forEach(([name, la, lo], i) => near(W.at(f.values, NX, NY, la, lo), e.at[i], 1e-4, `${id} at ${name}`));
  }
  eq([E.places.length >= 20, Object.keys(E.fields).length], [true, 4], "28 places, four fields");
}
// ── the directions, against what the air does ──
{
  const u = G["u@surface"], v = G["v@surface"], p = G.pressure, idx = (la, lo) => (90 - la) * NX + (((lo % 360) + 360) % 360);
  const mean = (a, from, to) => { let s = 0, n = 0; for (let la = from; la <= to; la++) for (let lo = 0; lo < NX; lo++) { s += a[idx(la, lo)]; n++; } return s / n; };
  ok(mean(u, 8, 20) < -2 && mean(u, -20, -8) < -2, "the trade winds blow toward the west on both sides of the equator"); ok(mean(u, -55, -40) > 4, "the westerlies of the southern ocean blow toward the east");
  ok(mean(v, 8, 15) < -1 && mean(v, -20, -10) > 1, "and the trades blow toward the equator: v is toward the north");
  // around the deepest low of each hemisphere: the wind along the circle, counterclockwise as seen from above
  for (const [name, from, to, turn] of [["northern", 30, 70, 1], ["southern", -65, -30, -1]]) {
    let best = [1e9]; for (let la = from; la <= to; la++) for (let lo = 0; lo < NX; lo++) if (p[idx(la, lo)] < best[0]) best = [p[idx(la, lo)], la, lo];
    let along = 0, n = 0; for (let a = 0; a < 360; a += 15) { const dx = Math.cos(a * DEG), dy = Math.sin(a * DEG), la = best[1] + 5 * dy, lo = best[2] + 5 * dx / Math.cos(best[1] * DEG); along += -W.at(u, NX, NY, la, lo) * dy + W.at(v, NX, NY, la, lo) * dx; n++; }
    ok(turn * along / n > 4, `the wind goes ${turn > 0 ? "counterclockwise" : "clockwise"} around the deepest low of the ${name} hemisphere (${(best[0] / 100).toFixed(0)} hPa at ${best[1]}, ${best[2]}): ${(along / n).toFixed(1)} m/s`);
  }
  // the wind along the pressure's lines: v goes with ∂p/∂x in the north and against it in the south
  for (const [name, from, to, sign] of [["north", 35, 60, 1], ["south", -60, -35, -1]]) {
    let sxy = 0, sxx = 0, syy = 0; for (let la = from; la <= to; la++) for (let lo = 0; lo < NX; lo++) { const g = (p[idx(la, lo + 2)] - p[idx(la, lo - 2)]) / Math.cos(la * DEG), y = v[idx(la, lo)]; sxy += g * y; sxx += g * g; syy += y * y; }
    ok(sign * sxy / Math.sqrt(sxx * syy) > 0.6, `the wind from the pressure in the ${name}: ${(sxy / Math.sqrt(sxx * syy)).toFixed(2)}`);
  }
  // at a pole there is one wind: every meridian's u and v are its parts, which holds only where the longitudes and both signs are right
  for (const [name, row, s] of [["north", 0, 1], ["south", NY - 1, -1]]) {
    const V = []; for (let lo = 0; lo < NX; lo++) { const a = u[row * NX + lo], b = v[row * NX + lo], l = lo * DEG; V.push([-Math.sin(l) * a - s * Math.cos(l) * b, Math.cos(l) * a - s * Math.sin(l) * b]); }
    const m = [0, 1].map(k => V.reduce((t, q) => t + q[k], 0) / NX), off = Math.max(...V.map(q => Math.hypot(q[0] - m[0], q[1] - m[1])));
    ok(Math.hypot(...m) > 1 && off < 0.15, `one wind at the ${name} pole: ${Math.hypot(...m).toFixed(2)} m/s, apart by ${off.toFixed(2)}`);
  }
  eq([W.windOf(0, -5).from, W.windOf(5, 0).from, W.windOf(0, 5).from, W.windOf(-5, 0).from, W.windOf(3, 4).speed, W.windOf(5, 0).toward], [0, 270, 180, 90, 5, 90], "a north wind blows toward the south");
  eq([0, 11, 12, 180, 350, 359].map(W.pointOf), ["N", "N", "NNE", "S", "N", "N"], "the points of the compass");
}
// ── reading between the points ──
{
  const g = new Float32Array(NX * NY); for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) g[j * NX + i] = i < 180 ? i : 360 - i;
  eq([W.at(g, NX, NY, 0, 359.5), W.at(g, NX, NY, 0, -0.5), W.at(g, NX, NY, 0, 180), W.at(g, NX, NY, 0, -180), W.at(g, NX, NY, 90, 10), W.at(g, NX, NY, -90, 10.25), W.at(g, NX, NY, 0, 720.5)], [0.5, 0.5, 180, 180, 10, 10.25, 0.5], "across Greenwich, at the date line and at the poles");
  eq([...W.blend(Float32Array.of(0, 10), Float32Array.of(10, 0), 0.25)], [2.5, 7.5], "a quarter of the way"); eq([...W.blend(Float32Array.of(1, 2), null, 0)], [1, 2], "one hour alone");
}
// ── every way of packing ──
{
  const run = U("2026-12-30T18:00Z"), f = (la, lo) => Math.round(100 * ((20 * Math.sin(2 * lo * DEG) + 9 * Math.cos((lo - 20) * DEG)) * Math.cos(la * DEG) + la / 5)) / 100, holes = (la, lo) => (la < -40 || (lo > 100 && lo < 170 && la > 0) || (lo === 30 && la === 10) ? NaN : f(la, lo));
  const same = (how, g, name) => {
    const v = W.decodeFor(X.gribOf("u@surface", run, 9, g, how), "u@surface", run, 9), step = v.step; let off = 0, gaps = 0;
    for (let j = 0; j < v.ny; j++) for (let i = 0; i < v.nx; i++) { const a = v.values[j * v.nx + i], b = g(90 - j * step, i * step); if (Number.isNaN(a) !== Number.isNaN(b)) gaps++; else if (!Number.isNaN(b)) off = Math.max(off, Math.abs(a - b)); }
    ok(off < 1e-4 && !gaps, `${name}: off by ${off}, ${gaps} gaps in the wrong place`);
  };
  same({ template: 0 }, f, "simple packing"); same({ template: 2 }, f, "groups"); same({ template: 3, order: 1 }, f, "groups of differences"); same({ template: 3, order: 2 }, f, "groups of second differences");
  for (const t of [2, 3]) for (const m of [1, 2]) for (const order of t === 3 ? [1, 2] : [0]) same({ template: t, missing: m, order }, holes, `missing values ${m} in template ${t}, order ${order}`);
  for (const t of [0, 2, 3]) same({ template: t, bitmap: true }, holes, `a bitmap with template ${t}`);
  for (const scan of [0x00, 0x40, 0x80, 0xc0, 0x20, 0x60, 0xa0, 0xe0, 0x10, 0x50, 0x90, 0x30, 0xf0]) same({ template: 3, scan }, f, `scanning mode 0x${scan.toString(16)}`);
  same({ template: 3, west: 180 }, f, "a grid that begins at the date line"); same({ template: 0, west: 180, scan: 0xc0 }, f, "and one from there westward and northward");
  eq(why(() => W.decode(X.gribOf("u@surface", run, 9, f, { scan: 0x01 }))), "bad", "a scanning mode it does not know");
  eq(why(() => W.decode(X.gribOf("u@surface", run, 9, f, { west: 2 }))), "bad", "columns beside the degrees");
}
// ── a field is only taken for what it is ──
{
  const run = X.RUN, q = (id, as, r = run, h = 6) => why(() => W.decodeFor(X.RECORDED[id], as, r, h));
  eq([q("u@surface", "u@surface"), q("u@surface", "v@surface"), q("u@surface", "u@850"), q("cloud", "cloud-low"), q("u@surface", "u@surface", run, 3), q("u@surface", "u@surface", run - 6 * HOUR, 6), q("u@surface", "u@surface", run - 6 * HOUR, 12)], ["nothing", "bad", "bad", "bad", "bad", "bad", "bad"], "the quantity, the height, the hour and the start");
  const g = (f, how, id = "cloud") => why(() => W.decodeFor(X.gribOf(id, run, 6, f, how), id, run, 6));
  eq([g(() => 50), g(() => 50, { mean: true }), g(() => 180), g((la) => (la > 0 ? NaN : 5), { bitmap: true })], ["nothing", "bad", "bad", "nothing"], "an average over hours, and a value that cannot be");
  eq(W.decode(Uint8Array.from([...X.RECORDED.cloud, 1, 2, 3])).length, 1, "bytes after the message do not matter");
  // the length of the last group, one less and one more than it is
  for (const by of [-1, 1]) { const b = X.RECORDED.cloud.slice(), dv = new DataView(b.buffer); let p = 16; while (b[p + 4] !== 5) p += dv.getUint32(p); dv.setUint32(p + 42, dv.getUint32(p + 42) + by); eq(why(() => W.decode(b)), "bad", "groups that do not fill the grid"); }
}
// ── damaged files: an answer or a "bad", never anything else and never without end ──
{
  const whole = X.gribOf("u@surface", X.RUN, 6, (la, lo) => la / 3 + Math.sin(lo * DEG) * 5, { template: 3 }), real = X.RECORDED["u@surface"], says = new Map(), t0 = Date.now(), tell = (r) => says.set(r, (says.get(r) || 0) + 1);
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  for (let n = 0; n < whole.length; n++) tell(why(() => W.decodeFor(whole.slice(0, n), "u@surface", X.RUN, 6)));
  eq([...says], [["bad", whole.length]], "cut off at any byte"); says.clear();
  for (let k = 0; k < 6000; k++) { const b = whole.slice(); for (let m = 0; m <= k % 3; m++) b[k % 2 ? rnd(220) : rnd(b.length)] = rnd(256); tell(why(() => W.decodeFor(b, "u@surface", X.RUN, 6))); }
  for (let k = 0; k < 300; k++) { const b = real.slice(); b[k % 2 ? 16 + rnd(210) : rnd(b.length)] ^= 1 << rnd(8); tell(why(() => W.decodeFor(b, "u@surface", X.RUN, 6))); }
  ok([...says.keys()].every(k => k === "bad" || k === "nothing") && says.get("bad") > 2000, `altered bytes: ${JSON.stringify([...says])}`); ok(Date.now() - t0 < 20e3, "and in time");
  eq([new Uint8Array(0), new Uint8Array(19), new TextEncoder().encode("<html>an error page of some words</html>"), new Uint8Array(5000)].map(b => why(() => W.decode(b))), ["bad", "bad", "bad", "bad"], "no GRIB at all");
}
// ── the index ──
{
  const text = X.file("index.txt").reduce((s, b) => s + String.fromCharCode(b), ""), rows = W.readIndex(text, X.RUN), of = (id, h = 6) => { const r = W.lineOf(rows, id, h); return r && [r.from, r.to]; };
  eq([of("u@surface"), of("v@surface"), of("cloud"), of("pressure"), of("rain")], [[34848767, 34926584], [34926584, 35005120], [36871440, 36942940], [0, 74935], [35113741, 35163569]], "where NOAA's fields begin and end, and not the averages beside them");
  eq([of("u@surface")[1] - of("u@surface")[0], of("v@surface")[1] - of("v@surface")[0], of("cloud")[1] - of("cloud")[0]], [X.RECORDED["u@surface"].length, X.RECORDED["v@surface"].length, X.RECORDED.cloud.length], "as long as what was recorded there");
  eq([of("u@surface", 3), of("u@500")], [null, null], "nothing for another hour or a height that is not there");
  eq([why(() => W.readIndex(text, X.RUN - DAY)), why(() => W.readIndex("<html>\n<body>", X.RUN)), why(() => W.readIndex("", X.RUN)), why(() => W.readIndex("1:500:d=2026123018:A:b:anl:\n2:20:d=2026123018:C:d:anl:\n", X.RUN)), why(() => W.readIndex("1:-5:d=2026123018:A:b:anl:\n", X.RUN))], ["bad", "bad", "bad", "bad", "bad"], "an index of another run, a page of words, nothing, one that goes backward");
  const two = W.readIndex("1:0:d=2026123018:UGRD:850 mb:anl:\n1.1:0:d=2026123018:VGRD:850 mb:anl:\n2:700:d=2026123018:TMP:850 mb:anl:\n", X.RUN);
  eq(two.map(r => [r.from, r.to]), [[0, 700], [0, 700], [700, null]], "two fields in one message, and the last one of a file");
  eq(W.ranges([{ id: "b", from: 200, to: 300 }, { id: "a", from: 100, to: 200 }, { id: "c", from: 90000, to: 90100 }]).map(g => [g.from, g.to, g.parts.map(p => p.id).join("")]), [[100, 300, "ab"], [90000, 90100, "c"]], "neighbors in one request");
  { const rows = W.readIndex(["630:36466145:d=2026123018:LCDC:low cloud layer:6 hour fcst:", "631:36536441:d=2026123018:LCDC:low cloud layer:0-6 hour ave fcst:", "632:36607594:d=2026123018:MCDC:middle cloud layer:6 hour fcst:", "633:36667267:d=2026123018:MCDC:middle cloud layer:0-6 hour ave fcst:", "634:36729399:d=2026123018:HCDC:high cloud layer:6 hour fcst:", "635:36797799:d=2026123018:HCDC:high cloud layer:0-6 hour ave fcst:"].join("\n"), U("2026-12-30T18:00Z"));
    eq(W.ranges(["cloud-low", "cloud-middle", "cloud-high"].map(w => ({ id: w, ...W.lineOf(rows, W.WANTS[w][0], 6) }))).map(g => [g.from, g.to, g.parts.length]), [[36466145, 36797799, 3]], "the three layers of clouds of a real file in one request"); }
}
// ── which run and which hour ──
{
  const N = U("2026-12-30T18:00Z"), of = (t) => { const A = W.around(U(t), N); return [A.a, A.b].filter(Boolean).map(h => `${say(h.run)}+${h.hour}`).concat(+A.weight.toFixed(3)); };
  eq(of("2026-12-31T00:20Z"), ["2026-12-30T18+6", "2026-12-30T18+9", 0.111], "the present: the newest run"); eq(of("2027-01-03T00:00Z"), ["2026-12-30T18+78", 0], "three days on, on one of its hours");
  eq(of("2026-12-30T17:00Z"), ["2026-12-30T12+3", "2026-12-30T18+0", 0.667], "a past time: from the start before it, and the start after it"); eq(of("2024-05-11T04:20Z"), ["2024-05-11T00+3", "2024-05-11T06+0", 0.444], "a storm of 2024");
  { const A = W.around(U("2026-12-31T15:00Z"), N, 12 * 3600e3); eq([say(A.a.valid), say(A.b.valid), A.weight], [say(U("2026-12-31T12:00Z")), say(U("2027-01-01T00:00Z")), 0.25], "twelve hours apart, for a time that runs fast"); }
  eq([why(() => W.around(U("2020-12-31T23:59Z"), N)), why(() => W.around(U("2027-01-15T18:01Z"), N)), why(() => W.around(NaN, N)), of("2027-01-15T18:00Z")[0]], ["before", "after", "bad", "2026-12-30T18+384"], "outside its reach");
  eq([W.fileOf(N, 6), W.fileOf(U("2021-01-01T12:00Z"), 0), W.fileOf(U("2021-03-22T06:00Z"), 3), W.fileOf(U("2021-03-22T12:00Z"), 102), W.fileOf(N, 6, "0p25")], ["gfs.20261230/18/atmos/gfs.t18z.pgrb2.1p00.f006", "gfs.20210101/12/gfs.t12z.pgrb2.1p00.f000", "gfs.20210322/06/gfs.t06z.pgrb2.1p00.f003", "gfs.20210322/12/atmos/gfs.t12z.pgrb2.1p00.f102", "gfs.20261230/18/atmos/gfs.t18z.pgrb2.0p25.f006"], "the names of the files, as the bucket has them");
  eq(Object.values(W.WANTS).flat().filter(id => !W.FIELDS[id]), [], "every want has its fields");
}

(async () => {
  const NOW = U("2026-12-31T00:20Z"), make = (B, o = {}) => W.create({ fetch: B.fetch, store: null, worker: null, gap: 0, now: () => NOW, ...o });
  // ── the client: what it asks for ──
  {
    const B = X.bucket(), w = make(B), m = await w.load(NOW, ["wind@surface", "cloud"]);
    eq(B.asked.map(a => a.replace(/gfs\.20261230\/18\/atmos\/gfs\.t18z\.pgrb2\.1p00\./g, "")), ["?list-type=2&max-keys=2&prefix=f096", "f006.idx", "f009.idx", ...["f006", "f009"].flatMap(f => { const r = W.readIndex(X.fileAt(X.RUN, +f.slice(1)).index, X.RUN), l = (id) => W.lineOf(r, id, +f.slice(1)); return [`${f} ${l("u@surface").from}-${l("v@surface").to - 1}`, `${f} ${l("cloud").from}-${l("cloud").to - 1}`]; })].sort((a, b) => B.asked.findIndex(x => x.endsWith(a)) - B.asked.findIndex(x => x.endsWith(b))), "a list, two indexes and the bytes of three fields in each file: u and v at once");
    eq([m.hours.map(h => h.hour), +m.weight.toFixed(3), say(m.run), m.forecast, m.nx, m.ny, m.missing], [[6, 9], 0.111, "2026-12-30T18", true, 360, 181, {}], "what came");
    const at = m.at(50, -30), n = B.asked.length; near(at["wind@surface"].speed, 9.5, 0.1, "the wind over the North Atlantic"); near(at["wind@surface"].from, 263, 1, "from the west"); near(at.cloud, 97, 1, "under clouds");
    await w.load(NOW + 60e3, ["wind@surface", "cloud"]); eq(B.asked.length, n, "a minute later nothing is asked for"); await w.load(NOW + HOUR, "wind@surface"); eq(B.asked.length, n, "nor an hour later: the same two of the model's hours");
    await w.load(NOW, "temp@850"); eq(B.asked.length, n + 2, "another field: its bytes alone, no index again");
    const one = await w.load(U("2026-12-31T03:00Z"), "wind@250"); eq([one.hours.length, one.weight, B.asked.length], [1, 0, n + 3], "on one of the model's hours one file is enough");
    eq([await whyOf(w.load(NOW, "snow")), await whyOf(w.load(NaN, "cloud")), await whyOf(w.load(U("2019-01-01T00:00Z"), "cloud")), await whyOf(w.load(NOW + 20 * DAY, "cloud"))], ["bad", "bad", "before", "after"], "what there is not"); eq(B.asked.length, n + 3, "asks for nothing");
    // two at once, one leaves
    const B2 = X.bucket(), w2 = make(B2), ac = new AbortController(), a = w2.load(NOW, "wind@surface", { signal: ac.signal }), b = w2.load(NOW, "wind@surface"); ac.abort(); eq(await whyOf(a), "AbortError", "one who no longer wants it"); ok((await b).has("wind@surface"), "the other gets it"); eq(B2.asked.length, 5, "asked for once");
    const ac3 = new AbortController(), B3 = X.bucket(); ac3.abort(); eq([await whyOf(make(B3).load(NOW, "cloud", { signal: ac3.signal })), B3.asked.length], ["AbortError", 0], "given up before it began");
  }
  // ── the newest run ──
  {
    const B = X.bucket({ newest: X.RUN - 6 * HOUR }), w = make(B); eq([say(await w.newest()), B.asked.length], ["2026-12-30T12", 2], "the last run is not there yet: the one before it"); await w.newest(); eq(B.asked.length, 2, "and that is not asked again at once");
    let t = NOW; const C = X.bucket(), v = make(C, { now: () => t }); await v.newest(); t += 9 * HOUR; await v.newest(); eq(C.asked.length, 2, "asked again when the next run is due"); C.refuse.add("list-type"); t += 11 * 60e3; eq(say(await v.newest()), "2026-12-30T18", "a refusal then: the run it knows");
    eq(await whyOf(make(X.bucket({ newest: X.RUN - 3 * DAY })).load(NOW, "cloud")), "none", "no run of the last day");
    const D = X.bucket(), d = make(D); await d.load(U("2024-05-11T04:20Z"), "wind@surface"); eq([D.asked.filter(a => a.includes("list-type")).length, D.asked.length], [0, 4], "for a day that is over the newest run is not asked for");
    // before the change of the model there is wind, and no cloud
    const e = await d.load(U("2021-02-01T04:00Z"), ["wind@surface", "cloud"]); eq([e.has("wind@surface"), e.has("cloud"), e.missing.cloud.why, new Date(e.missing.cloud.edge).toISOString(), e.values("cloud")], [true, false, "before", "2021-03-22T12:00:00.000Z", null], "early 2021"); eq([await whyOf(d.load(U("2021-02-01T04:00Z"), "cloud")), Object.keys(e.at(0, 0))], ["before", ["wind@surface"]], "clouds alone");
  }
  // ── when a server fails ──
  {
    const B = X.bucket(); B.lost.add("18/atmos/gfs.t18z.pgrb2.1p00.f009"); const w = make(B), m = await w.load(NOW, "wind@surface"); eq(m.hours.map(h => `${say(h.run)}+${h.hour}`), ["2026-12-30T18+6", "2026-12-30T12+15"], "a file that is not there: the same time from the run before"); const n = B.asked.length; await w.load(NOW, "wind@surface"); eq(B.asked.length, n, "and it is not asked for again");
    const C = X.bucket(); C.lost.add(".f009"); eq([await whyOf(make(C).load(NOW, "wind@surface")), C.asked.length], ["nothing", 6], "the run before has another hour for it"); C.lost.add(".f0"); const c = make(C), k = C.asked.length; eq(await whyOf(c.load(NOW, "wind@surface")), "none", "no file of any run"); ok(C.asked.length - k <= 5, "five lists at most");
    const D = X.bucket(), d = make(D); await d.newest(); D.refuse.add("pgrb2"); eq(await whyOf(d.load(NOW, "cloud")), "refused", "refused (403)"); const r = D.asked.length; eq([await whyOf(d.load(NOW, "cloud")), D.asked.length, d.resting().model > 4 * 60e3], ["rest", r, true], "then the server is left alone for five minutes");
    let late = NOW; const E = X.bucket(), e = make(E, { now: () => late }); await e.newest(); E.refuse.add("pgrb2"); await whyOf(e.load(NOW, "cloud")); E.refuse.clear(); late += 5 * 60e3 + 1; eq(await whyOf(e.load(NOW, "cloud")), "nothing", "and asked again after them");
    // answers that are not what was asked for
    const twist = (f) => { const B1 = X.bucket(); return make({ fetch: async (url, i) => f(await B1.fetch(url, i), url, i) }); }, part = (g) => (r2, url, i) => (i.headers && i.headers.Range ? g(r2, url, i) : r2), again = async (r2, h) => { const b = new Uint8Array(await r2.arrayBuffer()); return h(b); };
    eq(await whyOf(twist(part(async (r2) => new Response(r2.body, { status: 200 }))).load(NOW, "cloud")), "bad", "the whole file instead of a part: not read");
    eq(await whyOf(twist(part((r2) => again(r2, b => new Response(b.slice(0, b.length - 900), { status: 206 })))).load(NOW, "cloud")), "bad", "a part that is cut off"); eq(await whyOf(twist(part((r2) => again(r2, b => new Response(Uint8Array.from([...b, ...b]), { status: 206 })))).load(NOW, "cloud")), "bad", "one that is too long");
    eq(await whyOf(twist(part((r2) => again(r2, b => { b[40000] ^= 255; b[40001] ^= 255; b[20000] ^= 129; return new Response(b, { status: 206 }); }))).load(NOW, "pressure")), "bad", "one that is altered");
    eq(await whyOf(twist(part(() => new Response("<html>maintenance</html>", { status: 206 }))).load(NOW, "cloud")), "bad", "a page of words"); eq(await whyOf(twist(() => { throw new TypeError("Failed to fetch"); }).load(NOW, "cloud")), "offline", "no connection");
    // half of it fails: the other half is there
    const half = X.bucket(), hw = make({ fetch: async (url, i) => { const q = W.lineOf(W.readIndex(X.fileAt(X.RUN, 6).index, X.RUN), "cloud", 6); return i.headers && i.headers.Range === `bytes=${q.from}-${q.to - 1}` ? new Response("", { status: 500 }) : half.fetch(url, i); } }), h = await hw.load(NOW, ["wind@surface", "cloud"]); eq([h.has("wind@surface"), h.has("cloud"), h.missing.cloud.why, h.at(0, 0).cloud], [true, false, "offline", undefined], "the clouds fail, the wind is there");
    // twice in a row: a rest of a minute
    let asks = 0; const o = W.create({ fetch: async () => { asks++; throw new TypeError("Failed to fetch"); }, store: null, worker: null, gap: 0, now: () => NOW }); for (let i = 0; i < 6; i++) await whyOf(o.load(NOW, "cloud")); eq([asks, Math.round(o.resting().model / 1000)], [2, 60], "without a connection two requests go out, not six");
    // a line that says nothing, and one that never ends
    const slow = W.create({ fetch: (url, i) => new Promise((_, no) => i.signal.addEventListener("abort", () => no(new DOMException("x", "AbortError")))), store: null, worker: null, gap: 0, quiet: 60, whole: 200, now: () => NOW }); eq(await whyOf(slow.load(NOW, "cloud")), "slow", "no answer: given up");
    let sent = 0; const drip = W.create({ fetch: async (url, i) => new Response(new ReadableStream({ async pull(ctl) { await wait(20); if (i.signal.aborted) { ctl.error(new Error("aborted")); return; } sent++; ctl.enqueue(new Uint8Array(1)); } }), { status: 200 }), store: null, worker: null, gap: 0, quiet: 60, whole: 200, now: () => NOW }), t0 = Date.now(); eq(await whyOf(drip.load(NOW, "cloud")), "slow", "one byte now and then: given up too"); ok(Date.now() - t0 < 1500 && sent < 40, `after ${Date.now() - t0} ms`);
  }
  // ── a server that refuses and names a time (Retry-After; helios-website issue 36) ──
  {
    /** A gate on a clock of its own. say: what the next answer is; hold: answers come when they are let go. */
    const gate = () => { const X = { t: NOW, asked: [], say: { status: 200 }, line: [] }; X.g = W.Gate({ gap: 0, now: () => X.t, fetch: async (url) => { X.asked.push(url); const say = X.hold ? await new Promise(r => X.line.push(r)) : X.say; return new Response("x", { status: say.status, headers: Object.fromEntries(Object.entries({ "retry-after": say.retry, date: say.date }).filter(([, v]) => v !== undefined)) }); } });
      X.get = (u = "https://a.example/x") => X.g.get(u, { cap: 10 }).then(() => "came", (e) => ({ why: e.why, refused: !!e.refused, until: e.until && (e.until - X.t) / MIN })); X.left = (u = "https://a.example/x") => X.g.resting(u) / MIN; return X; }, MIN = 60e3, date = (min) => new Date(NOW + min * MIN).toUTCString();
    for (const status of [429, 503]) for (const [retry, by, min, what] of [["3600", undefined, 60, "seconds"], [date(45), undefined, 45, "a date"], [date(105), date(60), 45, "a date, by the server's own clock"], ["60", undefined, 5, "less than the gate's own five minutes"], [undefined, undefined, 5, "a hidden header"], ["soon", undefined, 5, "a word"], [date(-60), undefined, 5, "a date that is past"], ["99999999", undefined, 360, "years"]]) {
      const X = gate(); X.say = { status, retry, date: by }; eq([(await X.get()).why, X.left()], ["refused", min], `HTTP ${status}, ${what}: a rest of ${min} minutes`);
      X.say = { status: 200 }; X.t += min * MIN - 1; const n = X.asked.length, a = await X.get(); eq([a.why, a.refused, X.asked.length - n, await X.get("https://b.example/x")], ["rest", true, 0, "came"], "nothing is asked before, it is known for a refusal, and another server is asked all the while"); X.t += 1; eq(await X.get(), "came", "then it is asked");
    }
    // the gate's own waits grow as before, and a named time does not cut them short
    { const X = gate(), waits = []; for (const retry of [undefined, "700", "700", "7200", undefined]) { X.say = { status: 429, retry }; await X.get(); waits.push(X.left()); X.t += X.left() * MIN; } eq(waits, [5, 700 / 60, 20, 120, 20], "one refusal after another: the longer of the two, each time"); }
    // three on their way at once: a later answer lengthens the rest, and none shortens it
    for (const [says, min, what] of [[[["600"], ["3600"], ["60"]], 60, "the second names the latest time"], [[["3600"], [undefined], ["600"]], 60, "the first does"], [[[undefined], [undefined], [undefined]], 5, "none names one: they count once"], [[["3600"], [undefined, 200], [undefined, 500]], 60, "a good answer and a failure behind the refusal"]]) {
      const X = gate(); X.hold = true; const all = [1, 2, 3].map(() => X.get()); await wait(5); for (const [retry, status = 429] of says) { X.line.shift()({ status, retry }); await wait(2); } await Promise.all(all); eq([X.asked.length, X.left()], [3, min], `three on their way, ${what}: ${min} minutes`);
      X.hold = false; X.say = { status: 429 }; X.t += min * MIN; await X.get(); eq(X.left(), says[1][1] === 200 ? 5 : 10, "and the next refusal is the gate's second, or its first after an answer"); }
    // a server that rests because it was silent, and then refuses one that was on its way
    { const X = gate(); X.hold = true; const all = [1, 2, 3].map(() => X.get()); await wait(5); for (const [status, retry] of [[500], [500], [429, "1800"]]) { X.line.shift()({ status, retry }); await wait(2); } await Promise.all(all); const a = await X.get(); eq([X.left(), a.why, a.refused], [30, "rest", true], "silent twice, then a refusal: its time, and it is known for a refusal"); }
    { const X = gate(); X.say = { status: 500 }; await X.get(); await X.get(); const a = await X.get(); eq([X.left(), a.why, a.refused], [1, "rest", false], "one that is only silent is not said to refuse"); }
    { const X = gate(); X.say = { status: 429, retry: "3600" }; await X.get(); X.t -= 2 * DAY; X.say = { status: 200 }; eq([X.left(), await X.get()], [0, "came"], "the computer's clock set back by two days: the refusal does not hold for two days"); }
    // given up while it stands in line, and the count of those on their way
    { const X = gate(); X.hold = true; const all = [1, 2, 3, 4, 5].map(() => X.get()); await wait(5); eq(X.asked.length, 3, "three at once"); X.line.shift()({ status: 429, retry: "3600" }); await wait(5); X.line.splice(0).forEach(r => r({ status: 200 })); const got = await Promise.all(all); eq([X.asked.length, got.map(a => a.why || a)], [3, ["refused", "came", "came", "rest", "rest"]], "those that stood in line are not sent after the refusal"); X.t += HOUR; X.hold = false; X.say = { status: 200 }; eq(await Promise.all([1, 2, 3].map(() => X.get())), ["came", "came", "came"], "and the line goes on after the time"); }
    // the whole of it: nothing more is asked of the bucket, and what is said is the refusal
    { const B = X.bucket(); let t = NOW, n = 0; const w = make({ fetch: async (url, i) => { n++; return new Response("", { status: 503, headers: { "Retry-After": "7200" } }); } }, { now: () => t }); await whyOf(w.load(NOW, "cloud")); const n0 = n; t += 119 * MIN; let e = null; await w.load(t, "cloud").catch(x => { e = x; }); eq([n - n0, e && e.why, e && e.refused, e && Math.round((e.until - t) / MIN)], [0, "rest", true, 1], "the weather's own requests: none for two hours, and the layer is told why and until when"); }
  }
  // ── the pace ──
  {
    let now3 = 0, most = 0; const starts = [], g = W.Gate({ fetch: async (url, i) => { starts.push(Date.now()); most = Math.max(most, ++now3); await wait(90); now3--; if (i.signal.aborted) throw new DOMException("x", "AbortError"); return new Response("x"); }, gap: 25 });
    await Promise.all(Array.from({ length: 9 }, () => g.get("https://a.example/x", { cap: 10 }))); ok(most <= 3 && g.stats.most <= 3, `at most three at once: ${most}`); ok(starts.slice(1).every((t, i) => t - starts[i] >= 23), "and one after the other");
    const ac = new AbortController(), p = Promise.all([1, 2, 3, 4].map(() => whyOf(g.get("https://a.example/x", { cap: 10, signal: ac.signal })))); ac.abort(); eq(await p, ["AbortError", "AbortError", "AbortError", "AbortError"], "in the line or on the way: given up"); eq(await whyOf(g.get("https://a.example/x", { cap: 10 })), "nothing", "and the line goes on");
  }
  // ── what is kept ──
  {
    const s = W.Shelf(100); s.set("a", 1, 40); s.set("b", 2, 40); s.get("a"); s.set("c", 3, 40); eq([s.get("a"), s.get("b"), s.get("c"), s.bytes], [1, undefined, 3, 80], "the one used longest ago goes first");
    const kept = new Map(), store = { get: async (p, id) => kept.get(p + id) || null, put: async (p, id, b) => { kept.set(p + id, b); }, drop: async (p, id) => { kept.delete(p + id); } }, B = X.bucket(); const m0 = await make(B, { store }).load(NOW, "cloud"); eq(kept.size, 2, "two fields are kept");
    const C = X.bucket(); const m1 = await make(C, { store }).load(NOW, "cloud"); eq(C.asked.length, 1, "the next visit asks for the newest run and nothing else"); ok([0, 1].every(k => m1.pair("cloud")[k].every((v, i) => v === m0.pair("cloud")[k][i])), "and has the same numbers"); const [k] = kept.keys(); kept.set(k, new Uint8Array(3000)); const D = X.bucket(); eq([await whyOf(make(D, { store }).load(NOW, "cloud")), D.asked.length, kept.get(k).length > 60000], ["nothing", 3, true], "one that is damaged is asked for again");
  }
  // ── the picture ──
  {
    const B = X.bucket(), w = make(B), p = await w.picture(NOW); eq([say(p.valid), p.width, p.height, p.north, p.south, p.blob.type, B.asked.length], ["2026-12-30T23", 1800, 720, 72, -72, "image/jpeg", 2], "the latest hour that the service lists");
    ok(B.asked[1].includes("time=2026-12-30T23:00:00.000Z") && B.asked[1].includes("bbox=-180,-72,180,72"), "asked for by that hour"); await w.picture(NOW + 60e3); eq(B.asked.length, 2, "once"); eq(say((await w.picture(U("2026-12-30T21:40Z"))).valid), "2026-12-30T21", "for a time before it the picture before it");
    eq([await whyOf(w.picture(NOW - 5.6 * HOUR)), await whyOf(w.picture(NOW - 2 * DAY)), await whyOf(w.picture(NOW + 2 * HOUR))], ["before", "before", "after"], "none for other days, none for the coming hours");
    const old = X.bucket({ pictures: [NOW - 5 * HOUR, NOW - 4 * HOUR] }); eq(await whyOf(make(old).picture(NOW)), "after", "a service that stands still: no old picture for the present");
    eq(await whyOf(make({ fetch: async (url, i) => (url.includes("GetMap") ? new Response("<ServiceException/>", { headers: { "content-type": "text/xml" } }) : X.bucket().fetch(url, i)) }).picture(NOW)), "bad", "words instead of a picture");
    // clouds out of the gray: brighter than the clear ground is, and not only bright
    const w1 = 360, h1 = 144, px = new Uint8ClampedArray(4 * w1 * h1), T = new Float32Array(NX * NY), C = new Float32Array(NX * NY), put = (x, y, v) => { px.fill(v, 4 * (y * w1 + x), 4 * (y * w1 + x) + 3); }, K = (la) => 300 - 50 * Math.abs(Math.sin(la * DEG)), clear = (la) => 118 - 2.35 * (K(la) - 273.15), of = (lo, la) => out[Math.floor(72 - la) * w1 + Math.floor(lo + 180)];
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { T[j * NX + i] = K(90 - j); C[j * NX + i] = i >= 180 ? 100 : 0; }
    for (let y = 0; y < h1; y++) for (let x = 0; x < w1; x++) { const la = 71.5 - y, lo = x - 179.5; put(x, y, lo > 30 && lo < 80 && y > 134 ? 254 : lo < -100 ? clear(la) + 60 : clear(la)); }
    const g = (v) => ({ values: v, nx: NX, ny: NY }), out = W.cloudOf(px, w1, h1, g(T), g(C)); near(W.clearLevel(px, w1, h1, g(T), g(C)), 118, 1.5, "the level of the clear sky, read from the picture");
    eq([of(60, 70), of(60, 0), of(-60, 60), of(50, -70), of(55, -63)], [0, 0, 0, 0, 0], "no cloud over cold clear ground, over warm clear ground, nor where the satellites see nothing"); near(of(-150, 65), 127, 8, "a cloud over cold ground"); near(of(-150, 0), 127, 8, "and one over warm ground");
  }
  // ── the worker: this same file, as a browser runs it ──
  {
    const src = fs.readFileSync(path.join(__dirname, "../js/weather-data.js"), "utf8"), self = { posted: [], postMessage(m, t) { this.posted.push([m, t]); } }; self.self = self;
    new Function("self", "importScripts", "window", "module", "globalThis", src)(self, () => {}, undefined, undefined, self);
    self.onmessage({ data: { job: 1, bytes: X.RECORDED.cloud, id: "cloud", run: X.RUN, hour: 6 } }); self.onmessage({ data: { job: 2, bytes: new Uint8Array(40), id: "cloud", run: X.RUN, hour: 6 } });
    const [[a, give], [b]] = self.posted; eq([a.job, a.field.values.length, give.length, b.job, /^GRIB2/.test(b.error)], [1, 65160, 1, 2, true], "a field, handed over and not copied, and a word on a bad one");
  }
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("  FAIL broke off:", e); process.exit(1); });

/* The satellites over the LEO view's globe (js/sgp4.js, js/satellites-data.js, js/satellites-layer.js, js/satellites-card.js): the model against its published numbers, what is asked of
 * CelesTrak and what is not, then the page itself with recorded orbits (tools/satellites/, of December 31, 2026; of Starlink every fortieth).
 *
 *   node tools/satellites_check.js             about a minute; needs Chrome for the page (else it says so and passes that half). No request leaves this computer.
 *                                              SHOTS=<folder> also writes pictures.
 */
"use strict";
const fs = require("fs"), path = require("path"), { run, wait, TOP } = require("./page.js"), { stage, plan } = require("./now_page_check.js");
const M = require("../js/sgp4.js"); global.SGP4 = M; const D = require("../js/satellites-data.js");
let passes = 0, fails = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const near = (a, b, e, what) => ok(Math.abs(a - b) <= e, `${what}: ${a}, expected ${b} ± ${e}`);
const has = (s, re, what) => ok(re.test(s || ""), `${what}: ${JSON.stringify(s)} lacks ${re}`);
const DEG = Math.PI / 180, MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR, read = (f) => fs.readFileSync(path.join(TOP, f), "utf8"), table = (g) => read(`tools/satellites/${g}.csv`);
const off3 = (a, b, k = 0) => Math.hypot(a[k] - b[k], a[k + 1] - b[k + 1], a[k + 2] - b[k + 2]);

// ───────────────────────── 1  the model ─────────────────────────
/** Elements as the two reports print them: [catalog number, year, day of the year, B*, inclination, node, eccentricity, perigee, mean anomaly, revolutions a day]. */
const el = ([id, year, day, bstar, i, node, e, peri, M0, n]) => ({ name: "", id, launch: "", epoch: Date.UTC(year, 0, 1) + (day - 1) * DAY, bstar, i, node, e, peri, M: M0, n });
{ // Spacetrack Report No. 3 (1980), its SGP4 test case. It was computed with the constants of 1980 and in short numbers: right to about 10 m.
  const o = M.start(el([88888, 1980, 275.98708465, 0.66816e-4, 72.8435, 115.9689, 0.0086731, 52.6988, 110.5714, 16.05824518]));
  for (const [t, ...s] of [[0, 2328.97048951, -5995.22076416, 1719.97067261, 2.91207230, -0.98341546, -7.09081703], [360, 2456.10705566, -6071.93853760, 1222.89727783, 2.67938992, -0.44829041, -7.22879231],
    [720, 2567.56195068, -6112.50384522, 713.96397400, 2.44024599, 0.09810869, -7.31995916], [1080, 2663.09078980, -6115.48229980, 196.39640427, 2.19611958, 0.65241995, -7.36282432], [1440, 2742.55133057, -6079.67144775, -326.38095856, 1.94850229, 1.21106251, -7.35619372]]) {
    const p = M.at(o, t); ok(off3(p, s) < 0.012, `the report of 1980, minute ${t}: ${off3(p, s).toFixed(4)} km off`); ok(off3(p, s, 3) < 2e-5, `and its speed: ${off3(p, s, 3)}`);
  }
}
// AIAA 2006-6753: rows of its verification file, near-Earth ones of different kinds (an eccentric orbit, one with drag, a round one, one low and falling)
for (const [e, rows] of [
  [[5, 2000, 179.78495062, 0.28098e-4, 34.2682, 348.7242, 0.1859667, 331.7664, 19.3264, 10.82419157], [[0, 7022.46529266, -1400.08296755, 0.03995155, 1.893841015, 6.405893759, 4.534807250], [360, -7154.03120202, -3783.17682504, -3536.19412294, 4.741887409, -4.151817765, -2.093935425], [720, -7134.59340119, 6531.68641334, 3260.27186483, -4.113793027, -2.911922039, -2.557327851], [4320, -9060.47373569, 4658.70952502, 813.68673153, -2.232832783, -4.110453490, -3.157345433]]],
  [[6251, 2006, 176.82412014, 0.12808e-3, 58.0579, 54.0425, 0.0030035, 139.1568, 221.1854, 15.56387291], [[0, 3988.31022699, 5498.96657235, 0.90055879, -3.290032738, 2.357652820, 6.496623475], [120, -3935.69800083, 409.10980837, 5471.33577327, -3.374784183, -6.635211043, -1.942056221]]],
  [[28057, 2006, 177.78615833, 0.35940e-4, 98.4283, 247.6961, 0.0000884, 88.1964, 271.9322, 14.35478080], [[0, -2715.28237486, -6619.26436889, -0.01341443, -1.008587273, 0.422782003, 7.385272942]]],
  [[88888, 1980, 275.98708465, 0.66816e-4, 72.8435, 115.9689, 0.0086731, 52.6988, 110.5714, 16.05824518], [[0, 2328.96975262, -5995.22051338, 1719.97297192, 2.912073281, -0.983417956, -7.090816210], [120, 1020.69234558, 2286.56260634, -6191.55565927, -3.746543902, 6.467532721, 1.827985678]]],
]) { const o = M.start(el(e)); for (const [t, ...s] of rows) { const p = M.at(o, t); ok(off3(p, s) < 2e-8 && off3(p, s, 3) < 2e-9, `the report of 2006, ${e[0]} at minute ${t}: ${off3(p, s).toExponential(1)} km, ${off3(p, s, 3).toExponential(1)} km/s off`); } }
{ // the turn into the Earth's frame: that report's example of April 6, 2004 (with its UT1), and a place found again
  const g = M.turn(Date.UTC(2004, 3, 6, 7, 51, 28) + 386.009 - 439.9619), x = 5094.18016210, y = 6127.64465950;
  near(g / DEG, 312.8098943, 1e-6, "the sidereal time"); near(Math.cos(g) * x + Math.sin(g) * y, -1033.4750313, 1e-4, "X in the Earth's frame"); near(Math.cos(g) * y - Math.sin(g) * x, 7901.3055856, 1e-4, "Y in the Earth's frame");
  const a = 6378.137, f = 1 / 298.257223563, e2 = f * (2 - f), ms = Date.UTC(2026, 11, 31), t = M.turn(ms); let worst = 0;
  for (const lat of [-89.9, -61, -30, 0, 12.5, 45, 78, 89.99]) for (const lon of [-179.5, -60, 0, 91]) for (const h of [180, 420, 850, 1900]) {
    const la = lat * DEG, lo = lon * DEG + t, N = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2), p = M.place([(N + h) * Math.cos(la) * Math.cos(lo), (N + h) * Math.cos(la) * Math.sin(lo), (N * (1 - e2) + h) * Math.sin(la), 0, 0, 0], ms);
    worst = Math.max(worst, Math.abs(p.lat - lat) * 111, Math.abs(((p.lon - lon + 540) % 360) - 180) * 111 * Math.cos(la), Math.abs(p.h - h));
  }
  ok(worst < 1e-3, `latitude, longitude and height come back to a meter: ${worst.toExponential(1)} km`);
}
{ // how a point over the globe moves, and how well it is carried on for the seconds between two computations
  const all = M.parse(table("starlink")).slice(0, 120).map(M.start), ms = Date.UTC(2026, 11, 31, 6), s = new Float64Array(6), p = new Float64Array(6), q = new Float64Array(6); let speed = 0, far = 0;
  for (const o of all) {
    const at = (t, to) => { M.at(o, (t - o.el.epoch) / MIN, s); M.onGlobe(s, M.turn(t), to, 0); }; at(ms, p); at(ms + 1000, q); speed = Math.max(speed, Math.hypot(...[0, 1, 2].map(k => q[k] - p[k] - p[k + 3])) / Math.hypot(p[3], p[4], p[5]));
    for (const dt of [-20, 20]) { at(ms + 1000 * dt, q); const vv = p[3] ** 2 + p[4] ** 2 + p[5] ** 2, pp = p[0] ** 2 + p[1] ** 2 + p[2] ** 2; far = Math.max(far, 6371.2 * Math.hypot(...[0, 1, 2].map(k => p[k] * (1 - 0.5 * dt * dt * vv / pp) + p[k + 3] * dt - q[k]))); }
  }
  ok(speed < 0.006, `how it moves is right to ${(100 * speed).toFixed(2)} %`); ok(far < 0.9, `carried on for 20 s it is ${far.toFixed(2)} km off at most`);
}
{ // the tables
  const all = Object.fromEntries(["stations", "weather", "science", "starlink"].map(g => [g, M.parse(table(g))])); eq(Object.values(all).map(a => a.length), [17, 74, 44, 279], "every row of the four tables is read");
  const iss = all.stations.find(e => e.id === 25544); eq([iss.name, iss.launch, new Date(iss.epoch).toISOString(), iss.n, iss.e, iss.i, iss.bstar > 0], ["ISS (ZARYA)", "1998-067A", "2026-12-30T20:38:54.877Z", 15.50071502, 0.00063807, 51.6327, true], "the ISS's");
  let threw = 0; for (const t of ["", "<html>", "a,b\n1,2"]) try { M.parse(t); } catch (e) { threw++; } eq(threw, 3, "what is no table is refused"); eq(M.parse(`${table("stations").split("\n")[0]}\nX,1,2026-13,,,,\nISS,1,2026-12-30T00:00:00,abc,0,0,0,0,0,0,U,1,1,1,0,0,0`).length, 0, "a row that is not whole is left out");
  eq(all.weather.filter(e => !M.start(e)).length > 15, true, "orbits of 225 minutes and more are not computed"); const F = M.Flock(table("weather")); eq([F.all, F.n], [74, 50], "of the weather satellites those in low orbit");
  const f = M.Flock(table("starlink")), out = new Float32Array(6 * f.n), h = (k) => (Math.hypot(out[6 * k], out[6 * k + 1], out[6 * k + 2]) - 1) * M.GLOBE; f.fill(Date.UTC(2026, 11, 31, 8), out); const hs = Array.from({ length: f.n }, (_, k) => h(k)).filter(x => x > -100).sort((a, b) => a - b);
  ok(hs[0] > 130 && hs[hs.length - 1] < 620 && hs[hs.length >> 1] > 330 && hs[hs.length >> 1] < 570, `Starlink's heights: ${hs[0].toFixed(0)} to ${hs[hs.length - 1].toFixed(0)} km, the middle one at ${hs[hs.length >> 1].toFixed(0)}`);
  eq(f.fill(Date.UTC(2027, 0, 20), out), f.n, "more than seven days from its orbit's date none is computed"); ok(out.every(v => v === 0), "and none is anywhere");
}
{ // who has a name
  const { list, out } = D.named({ stations: table("stations"), weather: table("weather"), science: table("science") }), by = (n) => list.find(s => s.name === n);
  eq([list.length, out.high, out.small, new Set(list.map(s => s.id)).size], [87, 33, 3, 87], "how many are drawn, are too high, are small ones let go from a station; none twice");
  eq(list.slice(0, 3).map(s => s.name), ["ISS", "Tiangong", "Hubble"], "the best known come first"); eq(list.filter(s => s.kind === "station").map(s => s.name), ["ISS", "Tiangong"], "a station with its ships and modules is one mark");
  eq(by("ISS").with, ["Progress MS-34", "Soyuz MS-29", "Progress MS-35", "Crew Dragon 13", "Progress MS-36", "Cygnus NG-25"], "the ships at the ISS, not its modules"); eq(by("Tiangong").with, ["Tianzhou-10", "Shenzhou-24"], "and at Tiangong");
  ok(!list.some(s => /GOES|METEOSAT|MMS|SMILE|CXO|XMM|POLAR|SDO/i.test(s.name)), "nothing of a high orbit"); eq([by("DMSP F18").launched, by("Swarm A").launched, by("CYGNSS 3").kind, by("Fengyun-3H").says], [2009, 2013, "weather", "China's weather satellite."], "what is known of them");
  eq([Object.keys(D.KNOWN).filter(k => !D.RANK.includes(+k)), D.RANK.filter(k => !D.KNOWN[k])], [[], []], "every known one has its rank"); ok(Object.values(D.KNOWN).every(([n, f, s]) => n.length < 15 && f && /\.$/.test(s) && !/[^\x20-\x7e–]/.test(n + f + s)), "short names, whole sentences");
  const free = table("stations").replace(/(CYGNUS NG-25,2026-271A,2026-12-30T)20:38:54.877632,15.50071502/, "$120:39:54.877632,15.55071502"), s = D.named({ stations: free }); eq([s.list.map(x => x.name), s.list[0].with.length], [["ISS", "Tiangong", "Cygnus NG-25"], 5], "a ship that flies by itself has a mark of its own");
}

// ───────────────────────── 2  what is asked of CelesTrak ─────────────────────────
async function asking() {
  const make = (answer) => { const X = { t: Date.UTC(2026, 11, 31), asked: [], box: new Map(), paused: null, most: 0, now: 0 }; X.open = () => D.create({ now: () => X.t, store: { get: async (g) => X.box.get(g) || null, put: async (g, csv, at) => { X.box.set(g, { csv, at }); } }, rest: { get: () => X.paused, set: (v) => { X.paused = v; } },
    fetch: async (u) => { X.asked.push(/GROUP=(\w+)/.exec(u)[1]); X.now++; X.most = Math.max(X.most, X.now); await wait(5); X.now--; return answer(u, X); } }); X.d = X.open(); return X; };
  const good = (u) => ({ status: 200, text: async () => table(/GROUP=(\w+)/.exec(u)[1]) }), all = (d, l = D.GROUPS) => Promise.all(l.map(g => d.load(g).then(() => "came", (e) => e.why)));
  for (const g of D.GROUPS) eq(D.url(g), `https://celestrak.org/NORAD/elements/gp.php?GROUP=${g}&FORMAT=csv`, "the address");
  ok(D.KEEP >= 2 * HOUR && D.REFUSED >= 2 * HOUR && D.SILENT >= 15 * MIN, "an answer is used, and a refusal minded, for at least as long as the usage policy asks");
  const X = make(good); eq(await all(X.d), ["came", "came", "came", "came"], "the four groups"); await all(X.d); eq([X.asked, X.most], [D.GROUPS, 1], "one request for each, one at a time, and none again");
  X.t += D.KEEP - MIN; await all(X.open()); eq(X.asked.length, 4, "the page opened again within six hours asks for nothing"); X.t += 2 * MIN; await X.open().load("stations"); eq(X.asked.slice(4), ["stations"], "after six hours one that is on is asked for again");
  await Promise.all([X.d.load("weather"), X.d.load("weather"), X.d.load("weather")]); eq(X.asked.slice(5), ["weather"], "three at once are one request"); eq(await X.d.load("active").catch(e => e.why), "bad", "no other group can be asked for");
  for (const [status, why] of [[403, "refused"], [404, "refused"], [301, "refused"], [503, "busy"]]) {
    const Y = make((u, Y) => (Y.fine ? good(u) : { status, text: async () => "" })); eq([await all(Y.d), Y.asked], [[why, why, why, why], ["stations"]], `HTTP ${status}: no further request of any group`);
    Y.fine = true; Y.t += 2 * HOUR - MIN; await all(Y.open()); eq(Y.asked.length, 1, "nor in the next two hours, nor by the page opened anew"); Y.t += 2 * MIN; eq(await all(Y.open(), ["stations"]), ["came"], "after them, one"); eq(Y.asked.length, 2, "only one");
  }
  const Z = make(() => ({ status: 200, text: async () => "No GP data found" })); eq([await all(Z.d), Z.asked.length], [["bad", "bad", "bad", "bad"], 1], "an answer that is no table ends the requests too"); const N = make(() => { throw new TypeError("Failed to fetch"); }); eq([await all(N.d), N.asked.length], [["silent", "silent", "silent", "silent"], 1], "so does no answer at all"); N.t += 29 * MIN; await all(N.d); eq(N.asked.length, 1, "for half an hour");
  // a refusal that names its own time (Retry-After; helios-website issue 36)
  const hour = (h) => new Date(Date.UTC(2026, 11, 31) + h * HOUR).toUTCString(), head = (retry, date) => ({ get: (k) => ({ "retry-after": retry, date })[k.toLowerCase()] ?? null });
  for (const [status, why] of [[429, "refused"], [503, "busy"]]) for (const [retry, date, h, what] of [["14400", undefined, 4, "seconds"], [hour(5), undefined, 5, "a date"], [hour(6), hour(2), 4, "a date, by the server's own clock"], ["99999999", undefined, 6, "years"], ["600", undefined, 2, "less than two hours"], [undefined, undefined, 2, "a hidden header"], ["soon", undefined, 2, "a word"]]) {
    const Y = make((u, Y) => (Y.fine ? good(u) : { status, headers: head(retry, date), text: async () => "" })); eq([(await all(Y.d))[0], Y.asked.length, (Y.d.pause().until - Y.t) / HOUR], [why, 1, h], `HTTP ${status}, ${what}: a rest of ${h} hours`);
    Y.fine = true; Y.t += h * HOUR - MIN; await all(Y.open()); eq(Y.asked.length, 1, "nor by the page opened anew before that"); Y.t += 2 * MIN; eq(await all(Y.open(), ["stations"]), ["came"], "after it, one"); }
  { // two pages in one browser: the shorter refusal of the second does not shorten the first's; a clock set back by two days
    let n = 0; const Y = make(() => ({ status: 429, headers: head(["18000", "60"][n++]), text: async () => "" })), other = Y.open(); const a = Y.d.load("stations").catch(e => e.why), b = other.load("weather").catch(e => e.why); await Promise.all([a, b]); eq([Y.asked.length, (Y.open().pause().until - Y.t) / HOUR], [2, 5], "two on their way: the later time holds"); Y.t -= 2 * DAY; eq(Y.open().pause(), null, "the computer's clock set back by two days: it does not hold for two days"); }
  const O = make((u, O) => (O.shut ? { status: 403, text: async () => "" } : good(u))); await O.d.load("stations"); const first = O.box.get("stations").at; O.shut = true; O.t += 7 * HOUR; eq((await O.d.load("stations")).at, first, "where the new one is refused the older one is used"); eq(O.asked.length, 2, "after one try");
}

// ───────────────────────── 3  the page's words and its policy ─────────────────────────
{
  const html = read("app.html"), csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1], about = html.slice(html.indexOf("The Satellites card of the LEO view"), html.indexOf("The Ground card of the LEO view")), own = ["sgp4", "satellites-data", "satellites-layer", "satellites-card"].map(f => read(`js/${f}.js`)).join("\n");
  ok(/connect-src [^;]*https:\/\/celestrak\.org[ ;]/.test(csp), "celestrak.org may be asked"); for (const w of ["approximate", "CelesTrak", "Kelso", "SGP4", "Vallado", "not measured", "seven days", "2,000 km", "once in six hours"]) ok(about.includes(w), `"About the data" says ${w}`);
  ok(/CelesTrak<\/a> \(T\. S\. Kelso\) and the U\.S\. Space Force \(the orbits/.test(html), "and the list of sources names it");
  // the page's own numbers of what the air can do, worked out again: how far ahead of its mark a station is after one day and three where the air slows it 30 % more than its orbit says
  const [iss, css] = [25544, 48274].map(id => M.parse(table("stations")).find(e => e.id === id)).map(e => [1, 3].map(d => off3(M.at(M.start(e), d * 1440, new Float64Array(6)), M.at(M.start({ ...e, bstar: 1.3 * e.bstar }), d * 1440, new Float64Array(6))))), said = (re) => (re.exec(about) || []).slice(1).map(Number);
  for (const [who, is, words] of [["Tiangong", css, said(/China's space station at 390 km would be about (\d+) km ahead of its mark after one day and about (\d+) km after three/)], ["the ISS", iss, said(/The International Space Station at 420 km would be about (\d+) km ahead after one day and about (\d+) km after three/)]]) ok(words.length === 2 && words.every((w, k) => Math.abs(w - is[k]) < 0.5 + 0.1 * is[k]), `${who}, 30 % more drag: the page says ${words} km, worked out here ${is.map(v => v.toFixed(1))}`);
  const tag = /<script src="js\/satellites-layer\.js\?v=\d+" data-with="([^"]+)"/.exec(html); ok(tag && /^js\/satellites-data\.js\?v=\d+ js\/sgp4\.js\?v=\d+$/.test(tag[1]), "the parts that are loaded later are named with their stamps"); ok(!/<script src="js\/(satellites-data|sgp4)/.test(html), "and are not loaded with the page");
  eq((own.match(/https?:\/\/[^\s"'`)]+/g) || []).filter(u => !u.startsWith("https://celestrak.org/")), [], "no other host is named"); ok(!/eval\(|new Function/.test(own), "nothing is run that comes from outside");
}

// ───────────────────────── 4  the page ─────────────────────────
const START = Date.UTC(2026, 11, 31, 8, 30), OLD = D.named({ stations: table("stations"), weather: table("weather"), science: table("science") }).list.filter(s => START - s.start.el.epoch > 7 * DAY).map(s => s.name);   // (in the recorded tables)
const HOOK = `window.__real = window.fetch.bind(window); window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => __csp.push(e.blockedURI + " " + e.violatedDirective));
  (${stage})(${START}, 1, ${JSON.stringify(plan())}, false); { const f = window.fetch; window.fetch = (u, i) => (/celestrak/.test(String(u)) ? __real(u, i) : f(u, i)); }`;
async function page(open, address, { w = 1440, h = 813, answer = null } = {}) {
  const got = [], T = await open(`app.html?${address}`, { w, h, hook: HOOK, answer: (u) => { const m = /^https:\/\/celestrak\.org\/NORAD\/elements\/gp\.php\?GROUP=(\w+)&FORMAT=csv$/.exec(u); if (/celestrak/.test(u)) got.push(m ? m[1] : u); return !m ? null : answer ? answer(m[1]) : { status: 200, body: table(m[1]), type: "text/plain" }; } });
  let from = 0; T.asked = () => { const l = got.slice(from); from = got.length; return l; };
  ok(await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && document.querySelector('.hs-satellites')) && (!window.NOW_GLOBE || HSO_STAGE.scene.rung === 'leo')"), `${address}: the view opens`);
  T.there = async () => { await wait(200); const v = await T.until("const i = HSO_STAGE.scene.satellitesInfo(); return i && !i.loading ? 1 : 0", 15e3); await wait(300); return v; };
  T.press = (sel) => T.js(`document.querySelector(${JSON.stringify(sel)}).click()`);
  T.shot = async (name) => { if (!process.env.SHOTS) return; const r = await T.send("Page.captureScreenshot", { format: "png" }); fs.mkdirSync(process.env.SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(r.data, "base64")); };
  T.done = async (what) => { eq(T.errors, [], `${what}: no error in the page`); eq(await T.js("return __csp.filter(s => /celestrak|sgp4/.test(s))"), [], `${what}: nothing of it is held back by the page's policy`); await T.close(); };
  return T;
}
const X = "const S = HSO_STAGE.scene, X = S.satellites.inside;";
const PARTS = {
  async named(open) {
    const T = await page(open, "t=now"); await wait(2000);
    eq(T.asked(), [], "off: CelesTrak is asked for nothing"); eq(await T.js("return [typeof SGP4, typeof SatellitesData, document.querySelectorAll('.sl-cv, .sat-card').length, HSO_STAGE.scene.satellitesInfo(), location.search, document.querySelector('.sl-row')]"), ["undefined", "undefined", 0, null, "?t=now", null], "nothing is loaded or made, no key, no word in the address");
    has(await T.js("const c = document.querySelector('.hs-satellites'), was = c.hidden; c.hidden = false; const s = c.innerText.replace(/\\s+/g, ' '); c.hidden = was; return s"), /^SATELLITES Off Named Starlink Both/i, "the card's title line");
    await T.press("[data-satellites=named]"); ok(await T.there(), "Named: they come"); eq([T.asked(), await T.js("return location.search")], [["stations", "weather", "science"], "?t=now&satellites=named"], "three requests, one after another, and the address");
    // each mark stands where the model has it: over its place, at its height, and none is behind the Earth
    const m = await T.js(`${X} const V = S.cameraCheck(), at = S.leoSeat(), B = S.leoCam, D = Math.PI / 180, u = [Math.cos(B.lat * D) * Math.cos(B.lon * D), Math.cos(B.lat * D) * Math.sin(B.lon * D), Math.sin(B.lat * D)]; X.paint();
      return { at, u, info: { n: S.satellitesInfo().named, older: S.satellitesInfo().older, list: S.satellitesInfo().list.length }, list: X.list.map(s => ({ name: s.name, old: Math.abs(Date.now() - s.start.el.epoch) > 7 * 864e5, seen: s.seen, x: s.x, y: s.y, p: [...s.at].slice(0, 3) })), W: innerWidth, H: innerHeight };`);
    let wrong = 0, behind = 0; for (const s of m.list.filter(s => s.seen)) { const z = s.p[0] * m.u[0] + s.p[1] * m.u[1] + s.p[2] * m.u[2], q = Math.sqrt(Math.max(0, s.p[0] ** 2 + s.p[1] ** 2 + s.p[2] ** 2 - z * z)), d = Math.hypot(s.x - m.at.x, s.y - m.at.y) / m.at.r; if (Math.abs(d - q) > 2e-3) wrong++; if (z < 0 && d < 0.999) behind++; }
    ok(m.list.filter(s => s.seen).length > 25, `${m.list.filter(s => s.seen).length} are in sight`); eq([wrong, behind], [0, 0], "each at its distance from the middle of the globe, none in front that is behind");
    eq([m.list.filter(s => s.old).map(s => s.name), m.list.filter(s => s.old && s.seen).length, m.info], [OLD, 0, { n: 87 - OLD.length, older: OLD.length, list: 87 - OLD.length }], "those whose orbit is older than seven days are not drawn, listed or counted");
    const h = m.list.filter(s => !s.old).map(s => (Math.hypot(...s.p) - 1) * 6371.2); ok(Math.min(...h) > 250 && Math.max(...h) < 1200, `their heights: ${Math.min(...h).toFixed(0)} to ${Math.max(...h).toFixed(0)} km`);
    has(await T.js("return document.querySelector('.ng-key .sl-row').innerText.replace(/\\s+/g, ' ')"), /^space station weather science approximate places$/, "the present's key"); has(await T.js("document.querySelector('[data-min=satellitesMin]').click(); return document.querySelector('.hs-satellites').innerText.replace(/\\s+/g, ' ')"), new RegExp(`The ${87 - OLD.length} satellites with a name.*Approximate places, computed from CelesTrak's orbits, about \\d+ hours old\\. ${OLD.length} more ha`), "the card"); await T.shot("check-named");
    // from the card's list: the globe turns to it, and its card opens
    await T.js("document.querySelector('.sl-list').open = true; document.querySelector('[data-satellite=\"25544\"]').click()"); await wait(1700);
    const c = await T.js(`${X} const k = document.querySelector('.sat-card'), r = k.getBoundingClientRect(), s = X.list[0], o = document.querySelector('#stage-body').getBoundingClientRect(); const nm = s.named, nx = nm[0] + o.x, ny = nm[1] + o.y; return { name: nx < r.right && nx + nm[2] > r.left && ny < r.bottom && ny + nm[3] > r.top, text: k.innerText.replace(/\\s+/g, ' '), hidden: k.hidden, over: s.x + o.x > r.left && s.x + o.x < r.right && s.y + o.y > r.top && s.y + o.y < r.bottom, seen: s.seen, x: s.x + o.x, y: s.y + o.y, place: document.querySelector('.ng-place') && !document.querySelector('.ng-place').hidden && document.querySelector('.ng-place').offsetWidth > 0 };`);
    has(c.text, /^International Space Station × Home to its crews since November 2000\. Height 4[0-4]\d km Speed 7\.6\d km\/s Over [\d.]+°[NS] [\d.]+°[EW] One orbit 93 min Orbit data Dec 30, 20:38 UTC At the station: Progress MS-34.* The place is approximate/, "the ISS's card"); eq([c.hidden, c.over, c.name, c.seen, !!c.place], [false, false, false, true, false], "it stands beside the station and its name, and no place is asked about"); await T.shot("check-iss");
    // (and stays beside it: a mark that goes on below its card has the card move aside)
    const aside = await T.js(`${X} const k = document.querySelector(".sat-card"), s = X.list[0]; k.style.left = Math.round(s.x - 60) + "px"; k.style.top = Math.round(s.y - 60) + "px"; await new Promise(r => setTimeout(r, 2600)); X.paint(); return [s.x - k.offsetLeft, s.y - k.offsetTop, k.offsetWidth, k.offsetHeight];`); ok(aside[0] < -5 || aside[1] < -5 || aside[0] > aside[2] + 5 || aside[1] > aside[3] + 5, `it moves aside: ${aside}`);
    // Escape, a click on another one, a click beside it
    await T.js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"); eq(await T.js("return document.querySelector('.sat-card').hidden"), true, "Escape closes it");
    await T.mouse(c.x, c.y); await wait(200); eq(await T.js("return [document.querySelector('.sat-card').hidden, document.querySelector('.sat-card .cc-h b').textContent, HSO_STAGE.scene.satellitesInfo().picked]"), [false, "International Space Station", 25544], "a click on its mark opens it");
    await T.press(".sat-card .cc-x"); eq(await T.js("return document.querySelector('.sat-card').hidden"), true, "its × closes it");
    // the time is moved
    const was = await T.js(`${X} return [...X.list[0].at].slice(0, 3)`), then = await T.js(`${X} const t = (Date.now() - HSO_STAGE.epoch) / 1000 + 1200; HSO_STAGE.setTime(t); await new Promise(r => setTimeout(r, 400)); return [...X.list[0].at].slice(0, 3)`); near(Math.acos(was.reduce((s, v, k) => s + v * then[k], 0) / Math.hypot(...was) / Math.hypot(...then)) / DEG, 1200 / (92.9 * 60) * 360, 6, "20 minutes on it has gone 78° of its orbit, less the Earth's turn");
    has(await T.js("HSO_STAGE.setTime((Date.now() - HSO_STAGE.epoch) / 1000 + 2.9 * 86400); await new Promise(r => setTimeout(r, 500)); return document.querySelector('.hs-satellites .sl-say').textContent"), /^This moment is 3 days from the orbits' date\. The lowest, such as Tiangong, can be some hundred kilometers/, "three days on it says that the marks can be far off");
    await T.press("[data-satellites=off]"); await wait(300); eq(await T.js("return [[...document.querySelectorAll('.sl-cv')].map(c => c.style.display), location.search, HSO_STAGE.scene.satellites.state.tick]"), [["none"], "?t=now", 0], "off again: the canvas goes, nothing moves, and the address says nothing"); eq(T.asked(), [], "and nothing more was asked for"); await T.done("named");
  },
  async starlink(open) {
    const T = await page(open, "t=now&satellites=starlink"); ok(await T.there(), "Starlink by an address"); eq(T.asked(), ["starlink"], "its one request, and none for the others");
    const n = await T.js(`${X} const s = X.many.state, b = s.xyz; let far = 0; for (let k = 0; k < b.length; k += 6) far = Math.max(far, Math.hypot(b[k], b[k + 1], b[k + 2])); return { n: X.many.n, len: b.length / 6, far, worker: X.many.worker, gl: !!X.G, late: Math.abs(s.ms - Date.now()), show: X.manyCv.style.display, said: S.satellitesInfo().starlink };`);
    eq([n.n, n.len, n.worker, n.gl, n.show], [279, 279, true, true, "block"], "a worker computes them and the graphics card draws them"); ok(n.far < 1.1 && n.late < 40e3 && n.said > 270, `they are of now, and low: ${JSON.stringify(n)}`);
    const lit = () => T.js(`${X} X.paint(); const cv = X.manyCv, g = cv.getContext("webgl2"), a = new Uint8Array(4 * cv.width * cv.height); g.readPixels(0, 0, cv.width, cv.height, g.RGBA, g.UNSIGNED_BYTE, a); let n = 0; for (let k = 3; k < a.length; k += 4) if (a[k] > 90) n++; return n;`), some = await lit(); ok(some > 80 && some < 4000, `dots are on the canvas: ${some} pixels`); await T.shot("check-starlink");
    eq(await T.js("return [document.querySelector('.sat-card'), document.querySelector('.sl-names').hidden, document.querySelector('.sl-list').hidden]"), [null, true, true], "they have no names, no cards and no list");
    // another view: nothing moves, nothing is drawn
    await T.js("HSO_STAGE.scene.setRung('mag')"); await wait(1500); eq(await T.js("return [[...document.querySelectorAll('.sl-cv')].every(c => c.style.display === 'none'), HSO_STAGE.scene.satellites.state.tick, HSO_STAGE.scene.satellites.state.paused]"), [true, 0, true], "on another view it rests"); await T.js("HSO_STAGE.scene.setRung('leo')"); await wait(1800); eq(await T.js(`${X} return X.manyCv.style.display`), "block", "and is there again on the globe");
    // the same page opened again: from this browser
    await T.js("location.reload()"); await wait(1500); ok(await T.until("return !!(window.HSO_STAGE && HSO_STAGE.scene && HSO_STAGE.scene.satellitesInfo && HSO_STAGE.scene.satellitesInfo() && HSO_STAGE.scene.satellitesInfo().starlink)"), "opened again they are there"); eq(T.asked(), [], "without a request"); await T.done("starlink");
  },
  async pass(open) {      // when a station comes over the reader's place: against the angle over the horizon worked out here, on the ellipsoid
    const T = await page(open, "t=now&satellites=named"); ok(await T.there(), "for a pass: they come"); await T.js("const f = document.querySelector('#ng-place'); f.value = '49.9, -97.1'; f.form.requestSubmit();"); await wait(1200);
    const a = 6378.137, e2 = 0.00669437999014, xyz = (lat, lon, h) => { const s = Math.sin(lat * DEG), N = a / Math.sqrt(1 - e2 * s * s), c = (N + h) * Math.cos(lat * DEG); return [c * Math.cos(lon * DEG), c * Math.sin(lon * DEG), (N * (1 - e2) + h) * s]; };
    const o = M.start(M.parse(table("stations")).find(e => e.id === 25544)), up = [Math.cos(49.9 * DEG) * Math.cos(97.1 * DEG), -Math.cos(49.9 * DEG) * Math.sin(97.1 * DEG), Math.sin(49.9 * DEG)], at = xyz(49.9, -97.1, 0);
    const high = (ms) => { const p = M.place(M.at(o, (ms - o.el.epoch) / MIN), ms), d = xyz(p.lat, p.lon, p.h).map((v, k) => v - at[k]); return Math.asin(d.reduce((s, v, k) => s + v * up[k], 0) / Math.hypot(...d)) / DEG; };
    const r = await T.js(`${X} const s = X.list[0], ms = Date.now(), p = X.nextPass(s, { lat: 49.9, lon: -97.1 }, ms); S.satellites.pick(25544); await new Promise(r => setTimeout(r, 200)); return { ms, p, text: document.querySelector(".sat-card").innerText.replace(/\\s+/g, " ") };`);
    let start = 0, end = 0, max = -90; for (let t = r.ms; t < r.ms + DAY; t += 5e3) { const h = high(t); if (h >= 10) { start = start || t; max = Math.max(max, h); } else if (start) { end = t; break; } }
    ok(r.p && Math.abs(r.p.start - start) < 30e3 && Math.abs(r.p.end - end) < 30e3 && Math.abs(r.p.max - max) < 1.5, `the next pass: ${JSON.stringify(r.p)}, worked out here ${JSON.stringify({ start, end, max })}`);
    const hm = (t) => new Date(t).toISOString().slice(11, 16); has(r.text, new RegExp(`Next over [^:]+: ${hm(r.p.start)} to ${hm(r.p.end)} UTC, 10° to ${Math.round(r.p.max)}° above the horizon, in`), "its card says it, with the height from which it counts"); await T.shot("check-pass");
    // over Fairbanks that day it rises, but never to 10°: the card must not say that it does not come
    await T.js("S = HSO_STAGE.scene.satellites; S.pick(null); const f = document.querySelector('#ng-place'); f.value = '64.84, -147.72'; f.form.requestSubmit();".replace("S = ", "const S = ")); await wait(1200);
    const low = await T.js(`${X} S.satellites.pick(25544); await new Promise(r => setTimeout(r, 200)); return document.querySelector(".sat-card").innerText.replace(/\\s+/g, " ");`); has(low, /In the next day it does not rise higher than 10° above the horizon at [^.]+\./, "where it stays low the card says how low"); await T.done("pass");
  },
  async refused(open) {
    const T = await page(open, "t=now&satellites=both", { answer: () => ({ status: 403, body: "no", type: "text/plain" }) }); await T.there(); eq(T.asked(), ["stations"], "refused: one request, and no other group is asked for"); has(await T.js("return document.querySelector('.hs-satellites .sl-say').textContent"), /^CelesTrak refused the request/, "the card says so"); has(await T.js("return document.querySelector('.ng-key .sl-row').textContent"), /refused by CelesTrak/, "and the key");
    await T.press("[data-satellites=off]"); await T.press("[data-satellites=both]"); await wait(500); await T.js("location.reload()"); await wait(4000); eq(T.asked(), [], "nor when it is switched on again, nor by the page opened again");
    // the time that is said: two hours from the refusal, or the server's own where that is later
    const said = "return document.querySelector('.hs-satellites .sl-say').textContent", at = (re, s) => { const m = re.exec(s) || []; return Math.round(((Date.UTC(2026, 11, 31, +m[1], +m[2]) - START) / MIN + 1440) % 1440); }, ONE = /^CelesTrak refused the request\. It gives an answer once in two hours to an address\. The page asks again after (\d\d):(\d\d) UTC\.$/;
    const own = await T.js(said); has(own, ONE, "the card says when the page asks again"); near(at(ONE, own), 120, 2, "in two hours"); await T.done("refused");
    const N = await page(open, "t=now&satellites=both", { answer: () => ({ status: 429, body: "no", type: "text/plain", headers: { "retry-after": "18000", "access-control-expose-headers": "Retry-After" } }) }); await N.there(); const later = await N.js(said); has(later, ONE, "a time of CelesTrak's own"); near(at(ONE, later), 300, 2, "in five hours"); await N.done("refused for five hours");
  },
  async past(open) {
    const T = await page(open, "t=2016-10-16T13:07&satellites=both"); await wait(2500); eq([T.asked(), await T.js("return HSO_STAGE.scene.rung")], [[], "leo"], "a moment of 2016: the globe, and CelesTrak is asked for nothing"); has(await T.js("return document.querySelector('.hs-satellites .sl-say').textContent"), /within seven days of today/, "the card says why there are none"); eq(await T.js("return document.querySelectorAll('.sl-cv').length"), 0, "no canvas is made"); await T.done("past");
    const U = await page(open, "t=2016-10-16T13:07#rung=leo"); eq(await U.js("return [...document.querySelectorAll('.hs-card')].filter(c => c.offsetParent).map(c => c.dataset.for)"), ["weather", "iono", "ground", "aurora"], "and without that in the address there is no card at such a moment"); await U.done("past, without");
  },
  async phone(open) {
    const T = await page(open, "t=now", { w: 390, h: 844 }); await T.press(".hv-btn"); await wait(200); await T.js("document.querySelector('.hv-phone [data-satellites=both]').click()"); ok(await T.there(), "a phone: by the View panel"); await T.js("document.querySelector('.sl-phone').scrollIntoView({ block: 'center' })"); await T.shot("check-phone-view");
    const r = await T.js("const p = document.querySelector('.sl-phone'), b = p.getBoundingClientRect(), v = document.querySelector('.hv-panel').getBoundingClientRect(); return [p.hidden, b.left >= v.left && b.right <= v.right, p.scrollWidth <= p.clientWidth + 1, [...document.querySelectorAll('.hv-phone [data-satellites]')].map(b => b.getAttribute('aria-pressed')).join()]"); eq(r, [false, true, true, "false,false,false,true"], "its rows fit"); await T.press(".hv-btn");
    { // the card of each one in sight: at the foot of the sheet, and over neither the headline nor the buttons
      const bad = await T.js(`${X} const box = (q) => { const e = document.querySelector(q); return e && e.checkVisibility({ visibilityProperty: true }) ? e.getBoundingClientRect() : null; }, out = [], on = (a, b) => !!b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1; let n = 0;
        for (const s of X.list.filter(s => s.seen && s.x > 8 && s.x < innerWidth - 8 && s.y > 120 && s.y < 400).slice(0, 14)) { S.satellites.pick(s.id, s.x, s.y); n++; await new Promise(r => setTimeout(r, 60)); const c = box(".sat-card"); for (const q of [".ng-say", ".ng-hemi", ".ng-lens"]) if (on(c, box(q))) out.push(s.name + " over " + q); } S.satellites.pick(null); return n < 3 ? ["only " + n + " in sight"] : out;`); eq(bad, [], "no satellite's card hides the headline, the sides or the lenses"); has(await T.js("return document.querySelector('.ng-key .sl-row').innerText.replace(/\\s+/g, ' ')"), /approximate places$/, "the key says approximate on a phone too");
    }
    await wait(700);   // (the card gone, the globe has to come to rest in its own room)
    const s = await T.js(`${X} const cv = document.querySelector('#stage-body > canvas'), o = cv.getBoundingClientRect(), hit = X.list.filter(s => s.seen && s.x > 20 && s.x < innerWidth - 20 && [0, 11].every(d => document.elementFromPoint(s.x + o.x + d, s.y + o.y + d / 3) === cv) && !X.list.some(q => q !== s && q.seen && Math.hypot(q.x - s.x, q.y - s.y) < 22))[0]; return hit ? [hit.full, hit.x + o.x, hit.y + o.y] : null;`); ok(s, "one can be touched"); if (s) { await T.send("Emulation.setTouchEmulationEnabled", { enabled: true }); for (const type of ["touchStart", "touchEnd"]) await T.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchStart" ? [{ x: s[1] + 11, y: s[2] + 4 }] : [] }); await wait(300); eq(await T.js("const k = document.querySelector('.sat-card'), r = k && k.getBoundingClientRect(); return k && [k.hidden, k.querySelector('b').textContent, r.left >= 0 && r.right <= innerWidth]"), [false, s[0], true], "a touch near it opens its card, on the screen"); await T.shot("check-phone"); } await T.done("phone");
  },
};
(async () => {
  await asking();
  const only = process.argv[2], parts = only ? { [only]: PARTS[only] } : PARTS;
  await run(parts, (name, e) => { fails++; console.log(`  FAIL ${name}: ${e.stack || e}`); });
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();

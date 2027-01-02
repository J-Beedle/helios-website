/* NOAA SWPC's maps of the ionosphere without the network, for tools/iono_check.js. tools/iono/ holds what the server sent on 2026-12-31: the GloTEC map of 07:55 UTC, its 5,184 cells in the
 * file's order with fewer digits, and the D-RAP table of 08:19 UTC as it came. Data of the U.S. government, public domain (weather.gov/disclaimer).
 *
 *   const N = swpc({ newest: Date.UTC(2026, 11, 31, 7, 55) });
 *   N.fetch(url) or N.answer(url) → { status, body, type } or null for another host's address
 *   N.asked      every request;  N.lost, N.refuse: sets of parts of addresses that are answered with 404 or 403, N.retry: the refusal's Retry-After;  N.quiet: true for a D-RAP table of zeros only;  N.gone: (latitude, longitude) → whether
 *                that cell of it has no number (written as −9999, made up: nobody has seen NOAA leave one out);  N.bare: the same of GloTEC's map, (latitude, longitude, the file's name of the quantity) → whether (written as 9.97e36);  N.drapAt: its time
 * Every map of the list has the recorded numbers, its electrons made larger by one hundredth an hour before the newest, so that two maps can be told apart.
 */
"use strict";
const fs = require("fs"), path = require("path"), zlib = require("zlib"), DIR = path.join(__dirname, "iono"), open = (f) => zlib.gunzipSync(fs.readFileSync(path.join(DIR, f))).toString();
const REC = JSON.parse(open("glotec-20261231T0755.json.gz")), DRAP = open("drap-20261231T0819.txt.gz"), MIN = 60e3, two = (n) => String(n).padStart(2, "0");
const nameOf = (t) => { const d = new Date(t); return `/products/glotec/geojson_2d_urt/glotec_icao_${d.getUTCFullYear()}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}T${two(d.getUTCHours())}${two(d.getUTCMinutes())}00Z.geojson`; };
/** The file of a map, written as NOAA writes it. f: a factor for the electrons; bare: as N.bare. */
const glotec = (t, f = 1, bare = null) => JSON.stringify({ type: "FeatureCollection", features: REC.cells.map(([lon, lat, tec, anomaly, h, n, q]) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: Object.assign({ tec: tec * f, anomaly, hmF2: h, NmF2: n * 1e8, quality_flag: q }, bare && Object.fromEntries(["tec", "anomaly", "hmF2", "NmF2"].filter(k => bare(lat, lon, k)).map(k => [k, 9.969209968386869e36]))) })), time_tag: `${new Date(t).toISOString().slice(0, 19)}Z`, product: "GloTEC Total Electron Content", cadence: 10 }, null, 4);
const drap = (t, quiet, gone) => DRAP.replace(/Valid At : .* UTC/, `Valid At : ${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`).replace(/^( *-?\d+ \|)(.*)$/gm, (_, a, b) => { let i = 0; return a + b.replace(/\d+\.\d/g, (v) => (gone && gone(parseInt(a, 10), 4 * i++ - 178) ? "-9999" : quiet ? "0.0" : v)); });
function swpc({ newest = Date.UTC(2026, 11, 31, 7, 55), days = 31, clock = null } = {}) {
  const N = { asked: [], lost: new Set(), refuse: new Set(), retry: null, quiet: false, gone: null, bare: null, drapAt: Date.UTC(2026, 11, 31, 8, 19), newest, holes: [] };
  N.answer = (url) => {
    const u = new URL(url); if (u.host !== "services.swpc.noaa.gov" || !/glotec|drap/.test(u.pathname)) return null;
    N.asked.push(u.pathname.replace(/^.*\//, ""));
    const is = (S) => [...S].some(s => u.pathname.includes(s)); if (is(N.refuse)) return { status: 403, body: "", headers: N.retry ? { "Retry-After": N.retry, "Access-Control-Expose-Headers": "Retry-After" } : {} }; if (is(N.lost)) return { status: 404, body: "" };
    if (u.pathname.endsWith("geojson_2d_urt.json")) { const l = []; for (let t = N.newest - days * 864e5; t <= N.newest; t += 10 * MIN) if (!N.holes.some(([a, b]) => t > a && t < b)) l.push({ url: nameOf(t), time_tag: `${new Date(t).toISOString().slice(0, 19)}Z` }); return { status: 200, body: JSON.stringify(l), type: "application/json" }; }
    if (u.pathname.endsWith("drap_global_frequencies.txt")) return { status: 200, body: drap(clock ? clock() : N.drapAt, N.quiet, N.gone), type: "text/plain" };
    const m = /_(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)00Z/.exec(u.pathname), t = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]); return { status: 200, body: glotec(t, 1 + (N.newest - t) / 36e7, N.bare), type: "application/geo+json" };
  };
  N.fetch = async (url, init) => { if (init && init.signal && init.signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" }); const a = N.answer(url); if (!a) throw new Error(`not NOAA's: ${url}`); return new Response(a.body, { status: a.status, headers: { "content-type": a.type || "text/plain" } }); };
  return N;
}
module.exports = { swpc, REC, DRAP, glotec, drap, nameOf };

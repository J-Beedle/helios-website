/* THEMIS's ESA spectrograms: the energies that the page takes from its tables (the rule of the flags) against each sample's own in the L2 file. Not a check
 * of make-believe data as the *_check.js are: it is run by hand, before a change of that rule or of js/hso-live.js's esaOwn is published.
 *
 *   node tools/esa_energy_compare.js thb 2011-07-31T10:00 2011-07-31T10:30            asks CDAWeb
 *   node tools/esa_energy_compare.js tha 2022-03-27T04:00 2022-03-27T08:00 --files esa.cdf [mom.cdf]      asks nobody: the team's own day files
 *   --all     every sample (else each run of samples with the same outcome is one line)
 *
 * The window is 4 hours at most, one window of the page's. The code is the page's: js/hso-live.js makes the window twice, first as if CDAWeb had no L2
 * file, then with it. CDAWeb is asked one request at a time, at most one a second: nine or so with HAPI (fluxes, moments, flag), and one for a subset of
 * the L2 file, which brings the energies (two with full mode). An answer is used for both windows and is not asked for again. A 403 or a 429 ends the run.
 * Each request is listed with its size and its time. The page gives the subset 60 s (OWN_WITHIN) and this tool 300 s: one that takes longer than 60 s is
 * compared here, and would not be used by the page.
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const SRC = ["omni", "now-rules", "igrf14", "hso-live"].map(n => [n, fs.readFileSync(path.join(__dirname, `../js/${n}.js`), "utf8")]);
const args = process.argv.slice(2), all = args.includes("--all"), k = args.indexOf("--files"), files = k < 0 ? [] : args.slice(k + 1).filter(x => x !== "--all");
const [probe, from, to] = args, utc = (s) => Date.parse(/Z$/.test(s || "") ? s : `${s}Z`), A = utc(from), B = utc(to);
if (!/^th[a-e]$/.test(probe || "") || !(B > A) || B - A > 4 * 3600e3 || (k >= 0 && !files.length)) { console.log("node tools/esa_energy_compare.js tha…the FROM TO [--all] [--files esa.cdf [mom.cdf]]      (UTC, 4 hours at most)"); process.exit(2); }

let line = Promise.resolve(), last = 0, sent = 0;
const answers = new Map(), nothing = () => ({ status: 404, body: Buffer.alloc(0) });
/** CDAWeb's answer to a request, one after another. */
function archive(url) {
  if (!answers.has(url)) answers.set(url, line = line.catch(() => {}).then(async () => {
    const wait = last + 1000 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    sent++; process.stderr.write(`${url}\n`); const begun = Date.now();
    try {
      const r = await fetch(url, { headers: { Accept: /\/WS\//.test(url) ? "application/json" : "*/*" }, signal: AbortSignal.timeout(180000) });
      if (r.status === 403 || r.status === 429) { console.log(`CDAWeb answers ${r.status}: no more requests are sent.`); process.exit(1); }
      const body = Buffer.from(await r.arrayBuffer()); process.stderr.write(`    HTTP ${r.status}, ${(body.length / 1e6).toFixed(2)} MB, ${((Date.now() - begun) / 1000).toFixed(1)} s\n`);
      return { status: r.status, body };
    } finally { last = Date.now(); }
  }));
  return answers.get(url);
}
const put = (text, was, is) => { if (!text.includes(was)) throw new Error(`js/hso-live.js has no "${was}"`); return text.replace(was, is); };
/** js/hso-live.js around the middle of [A, B]. own: whether it gets the L2 file's energies. */
function page(own, day) {
  const answer = (url) => {
    const u = new URL(url), id = u.searchParams.get("id") || "";
    if (/^\/tmp\/|^\/WS\/cdasr\//.test(u.pathname)) return !own ? nothing() : !day ? archive(url) : { status: 200, body: Buffer.from(JSON.stringify({ FileDescription: [{ Name: "https://cdaweb.gsfc.nasa.gov/tmp/esa.cdf" }] })) };
    if (!/^TH[A-E]_L2_(ESA|MOM|GMOM)@/.test(id) || u.hostname !== "cdaweb.gsfc.nasa.gov") return nothing();   // (the field, the solar wind and the rest are not asked for)
    return day ? day(id, u.searchParams) : archive(url);
  };
  const env = { document: { body: null }, location: { search: `?t=${new Date((A + B) / 2).toISOString()}`, hash: "" }, console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, addEventListener() {}, dispatchEvent: () => true,
    fetch: async (url) => { if (/^assets\//.test(url)) return Response.json({}); const r = /\/tmp\/esa\.cdf$/.test(url) ? { status: 200, body: fs.readFileSync(files[0]) } : await answer(String(url)); return new Response(r.body, { status: r.status }); },
    ...Object.fromEntries(["Event", "CustomEvent", "URL", "URLSearchParams", "Response", "Blob", "AbortController", "AbortSignal", "DOMException", "TextDecoder", "TextEncoder", "DecompressionStream"].map(q => [q, globalThis[q]])) };
  env.window = env; vm.createContext(env); for (const [n, text] of SRC) vm.runInContext(n === "hso-live" ? put(put(text, "window.HSO_SOURCE = {", "window.HSO_SOURCE = { cdfFile,"), "OWN_WITHIN = 60e3", "OWN_WITHIN = 300e3") : text, env, { filename: `js/${n}.js` });
  return env.HSO_SOURCE;
}
/** The team's own day files in place of HAPI: its rows of a request, from the file's variables of the same names. */
function dayFiles(reader) {
  const open = files.map(f => reader(null, true, null, new Uint8Array(fs.readFileSync(f)))), held = new Map();
  const variable = (cdf, name) => { const key = `${open.indexOf(cdf)} ${name}`; if (!held.has(key)) held.set(key, cdf.variable(name)); return held.get(key); };
  return async (id, q) => {
    const cdf = open[/_L2_ESA@/.test(id) ? 0 : /_L2_MOM@/.test(id) ? 1 : 2]; if (!cdf) return nothing();
    const names = q.get("parameters").split(",").filter(x => x !== "Time"), t0 = Date.parse(q.get("time.min")) / 1000, t1 = Date.parse(q.get("time.max")) / 1000;
    const clock = /_solarwind_flag$/.test(names[0]) ? `${names[0]}_time` : names[0].replace(/^(th._[a-z]{4}).*/, "$1_time"), t = await variable(cdf, clock), V = await Promise.all(names.map(n => variable(cdf, n))), rows = [];
    for (let i = 0; i < t.n; i++) if (t.data[i] >= t0 && t.data[i] < t1) rows.push(`${new Date(t.data[i] * 1000).toISOString()},${V.map(v => Array.from(v.data.subarray(i * v.elems, (i + 1) * v.elems), x => (Number.isFinite(x) ? x : "NaN")).join()).join()}`);
    return rows.length ? { status: 200, body: Buffer.from(`${rows.join("\n")}\n`) } : { status: 200, body: Buffer.from('{"status":{"code":1201,"message":"OK - no data for time range"}}') };
  };
}
/** A window with what follows it. */
async function made(S) { let r = await S.mission(probe); r = { ...r, sv: { ...r.sv } }; for (let p = r.later; p;) { const { later, says, ...sets } = (await p) || {}; Object.assign(r, says); Object.assign(r.sv, sets); p = later; } return r; }
/** The energies at which a sample's fluxes are drawn, low → high; null where it is not drawn. */
function drawn(S, i) {
  if (!S || i < 0 || !S.tabled[i]) return null;
  const n = S.n2 || S.etab.length / S.sweeps.length, o = S.eidx[i] * n, e = []; for (let c = 0; c < n; c++) if (S.spec[i * n + c]) e.push(S.etab[o + c]);
  return { e, sweep: S.sweeps[S.eidx[i]] };
}
const eV = (x) => (x < 100 ? x.toFixed(2) : x.toFixed(0)), span = (d) => (d ? `${d.sweep} ${d.e.length} channels ${eV(d.e[0])}–${eV(d.e[d.e.length - 1])} eV` : "not drawn");

(async () => {
  const day = files.length ? dayFiles(page(false).cdfFile) : null, rule = await made(page(false, day)), own = await made(page(true, day)), T0 = (A + B) / 2 - 2 * 3600e3;
  for (const [ds, Who] of [["isp", "ions"], ["esp", "electrons"]]) {
    const R = rule.sv[ds], O = own.sv[ds]; console.log(`\n${probe} ${Who}: by the flags' rule from ${R ? R.src || "ESA" : "nothing"}, with the L2 file from ${O ? O.src || "ESA" : "nothing"} (its energies: ${O ? O.ownIs || "not asked for" : "–"})`);
    if (!O) continue;
    const at = R ? new Map(Array.from(R.t, (t, i) => [Math.round(t * 1000), i])) : new Map(), sum = {}; let was = null;
    const put = () => { if (was) console.log(`${new Date(was.a).toISOString()}  ${was.n > 1 ? `${was.n} samples to ${new Date(was.b).toISOString().slice(11)}` : "1 sample"}  ${was.what}`); };
    for (let i = 0; i < O.t.length; i++) {
      const ms = T0 + O.t[i] * 1000; if (ms < A || ms > B) continue;
      const o = drawn(O, i), r = drawn(R, at.has(Math.round(O.t[i] * 1000)) ? at.get(Math.round(O.t[i] * 1000)) : -1);
      const off = o && r && o.e.length === r.e.length ? Math.max(...o.e.map((x, c) => Math.abs(Math.log(x / r.e[c])))) : NaN;
      const how = !o ? "not drawn" : o.sweep !== "own" ? (O.ownIs === "came" ? "not in the file" : O.ownIs === "lost" ? "the file did not come" : "no file") : !r ? "drawn only with the file" : off < 0.005 ? "the same within 0.5 %" : off >= 0.005 ? `other energies, by up to ${Math.exp(off).toFixed(off < 0.1 ? 3 : 1)} times` : "other channels";
      const what = `${how}: rule ${span(r)}; file ${o && o.sweep === "own" ? span(o) : "–"}`; sum[how] = (sum[how] || 0) + 1;
      if (was && was.what === what && !all) { was.n++; was.b = ms; } else { put(); was = { a: ms, b: ms, n: 1, what }; }
    }
    put(); console.log(`${Who}: ${Object.entries(sum).sort((x, y) => y[1] - x[1]).map(([h, n]) => `${n} ${h}`).join("; ") || "no samples"}`);
  }
  console.log(`\n${sent} requests were sent. ${own.banner || ""}`);
  process.exit(0);
})().catch((e) => { console.log(e.stack); process.exit(1); });

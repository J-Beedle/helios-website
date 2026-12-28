/* Every data window of js/hso-live.js with an archive that refuses, or has nothing. A failed request is not an answer with nothing in it: the window draws what
 * came, its note says what did not (shortNote), and asked for again (HSO_SOURCE.forget) it asks for what is missing. An archive that has nothing is no failure,
 * and the window says that there are no data. No network: every answer is made up here, on a clock of this file's own.
 *
 *   node tools/refused_check.js [a window: 1, thd, c1, ace … ]      about a minute
 *
 * tools/cut_answers_check.js has the answers that break off, and the words of single windows; this one goes over all of them, set by set.
 * Until 2026-12-24 a refused request read as an empty one: "CDAWeb has no THEMIS-D plasma data in this window" with every request refused, and MMS and
 * Cluster opened on an empty figure without a word.
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const TOP = path.join(__dirname, "..");
let passes = 0, fails = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
const eq = (v, ref, what) => ok(JSON.stringify(v) === JSON.stringify(ref), `${what}: ${JSON.stringify(v)} for ${JSON.stringify(ref)}`);
const SRC = ["omni", "now-rules", "igrf14", "hso-live"].map(n => new vm.Script(fs.readFileSync(path.join(TOP, `js/${n}.js`), "utf8"), { filename: `js/${n}.js` }));

/** Each craft with a window from a server, at a moment within its mission. */
const WHEN = { 1: "2017-07-11T22:34:00Z", thd: "2024-05-11T03:00:00Z", tha: "2008-02-26T04:50:00Z", c1: "2005-01-20T12:00:00Z", c2: "2005-01-20T12:00:00Z", c3: "2005-01-20T12:00:00Z", c4: "2023-04-24T03:00:00Z", ace: "2024-05-11T03:00:00Z", wind: "2024-05-11T03:00:00Z",
  dscovr: "2018-05-11T03:00:00Z", solar1: "2026-06-10T12:00:00Z", imap: "2026-06-10T12:00:00Z", maven: "2024-05-13T03:00:00Z", sta: "2024-05-11T03:00:00Z", rbspa: "2015-03-17T06:00:00Z", arase: "2018-08-26T06:00:00Z", geotail: "2015-03-17T06:00:00Z", ts1: "2025-10-11T12:00:00Z",
  ts2: "2025-10-11T12:00:00Z", psp: "2021-04-28T09:00:00Z", solo: "2022-03-26T06:00:00Z", messenger: "2012-04-23T06:00:00Z", g16: "2022-01-15T06:00:00Z", g18: "2024-05-11T03:00:00Z" };
const HAPI_SAYS = (code, status) => () => new Response(JSON.stringify({ HAPI: "2.0", status: { code, message: code === 1201 ? "OK - no data for time range" : code === 1405 ? "Bad request - time outside valid range" : "Bad request" } }), { status });
const NONE = { "1201": HAPI_SAYS(1201, 200), "1201 with a 404": HAPI_SAYS(1201, 404), "1405 with a 400": HAPI_SAYS(1405, 400), "1405": HAPI_SAYS(1405, 200), "a 404 without a word": () => new Response("", { status: 404 }) };
/** How an archive refuses: with an error of its own, with none (the connection fails), or by saying nothing at all. */
const REFUSED = { "a 503": () => new Response("busy", { status: 503 }), "no connection": () => { throw new TypeError("Failed to fetch"); }, silence: () => new Promise(() => {}), "HAPI's 1500": HAPI_SAYS(1500, 500) };

/** The page's archive side at `at`. empty: how HAPI says that it has nothing. rows: whether the archives have data (every column 1.5, a record a minute).
 *  refuse(url, its name) → a refusal, or null; wind: whether the view's own wind may be refused too. */
function page(at, { empty = NONE["1201"], rows = false, refuse = () => null, wind = false } = {}) {
  const AT = Date.parse(at), P = { sent: [], refuse, rows };
  let now = Date.UTC(2026, 11, 24, 12), n = 0;
  const due = new Map(), add = (f, ms) => { due.set(++n, { at: now + Math.max(0, +ms || 0), f }); return n; }, settle = async () => { for (let k = 0; k < 6; k++) await new Promise(r => setImmediate(r)); };
  const csv = (cells, zero = () => false) => Array.from({ length: 20 }, (_, i) => `${new Date(AT - 600e3 + i * 60e3).toISOString()},${Array.from({ length: cells }, (_, k) => (zero(k) ? 0 : 1.5)).join()}`).join("\n") + "\n";
  /** The same rows in HAPI's binary format: the bytes of a record's values, for the products read that way. */
  const WIDTH = { Mag: 24, Magnitude: 8, magInvalid: 4, density: 8, psp_fld_l2_mag_RTN_1min: 24, l2_aci_tscs_def: 8 * 47 * 16, l2_ace_def: 8 * 49 * 21, l3_ace_pitch_def: 8 * 49 * 18, l2_mag_16sps_fac_deltab: 24, l2_mag_16sps_fvc_deltab: 24 };
  const binary = (params) => {
    const w = params.split(",").reduce((q, x) => q + WIDTH[x.replace(/^ts\d_/, "")], 0), u8 = new Uint8Array(20 * (24 + w)), dv = new DataView(u8.buffer);
    for (let i = 0; i < 20; i++) { const o = i * (24 + w); u8.set(new TextEncoder().encode(new Date(AT - 600e3 + i * 60e3).toISOString()), o); for (let k = 0; k + 8 <= w; k += 8) dv.setFloat64(o + 24 + k, 1.5, true); }
    return u8;
  };
  const MEC = /^MMS\d_MEC/, position = `${new Date(AT).toISOString()},0,2,0,0,0,1,0,0,0,1,63712,0,0,0,0,0,1\n`;
  const answer = async (url) => {
    const u = new URL(url), id = u.searchParams.get("id") || "", name = nameOf(url), no = P.refuse(url, name);
    if (/^OMNI/.test(id)) return wind && no ? no() : empty();   // (the view's own wind, asked for as the page opens)
    if (!MEC.test(id)) P.sent.push(url);
    if (no) return no();
    if (/sscweb/.test(url)) {
      const m = /locations\/([^/]+)\//.exec(url), T = Array.from({ length: 60 }, (_, k) => ["d", new Date(AT - 3600e3 * 4 + k * 480e3).toISOString()]), col = (f) => ["l", T.map((_, k) => 6371.2 * f(k))];
      return Response.json(["r", { Result: ["d", { Data: ["l", m[1].split(",").map((s, i) => ["s", { Id: s, Coordinates: ["l", [["c", { X: col(() => 10 + i), Y: col(k => k / 9), Z: col(() => 1) }]]], Time: ["l", T] }])] }] }]);
    }
    if (/\/info$/.test(u.pathname)) return Response.json({ startDate: "2000-01-01T00:00:00Z", stopDate: "2027-01-01T00:00:00Z", parameters: [{ name: "Time" }, ...(u.searchParams.get("parameters") || "X").split(",").map(p => ({ name: p, size: [30], bins: [{ centers: Array.from({ length: 30 }, (_, i) => 10 * 1.3 ** i) }] }))] });
    if (MEC.test(id)) return new Response(position);
    if (/\/TH[A-E]_L2_ESA\//.test(url)) return new Response("", { status: 404 });   // (no L2 file with ESA's energies: the flags' rule stands)
    if (/cdasr/.test(url)) return P.rows && /\/data\//.test(url) ? new Response("", { status: 400 }) : Response.json({});   // (no CDF subsets here: HAPI has the rows)
    if (/csa-sl-tap|\/pub\/data\//.test(url)) return new Response("", { status: 404 });
    if (/swpc/.test(url)) return Response.json([]);
    if (/lasp/.test(url)) return P.rows ? new Response(`time,x\n${csv(12)}`) : new Response("DatasetNotFoundException", { status: 404 });
    if (u.searchParams.get("format") === "binary") return P.rows ? new Response(binary(u.searchParams.get("parameters"))) : empty();
    return P.rows ? new Response(csv(90, /HOPE-MOM/.test(id) ? (k) => k > 2 : undefined)) : empty();   // (HOPE's quality flags: 0 is good)
  };
  const heard = [], env = { document: { body: null }, location: { search: `?t=${at}`, hash: "" }, console: { warn() {}, log() {}, info() {} }, setTimeout: add, clearTimeout: (k) => due.delete(k), setInterval: () => 0, clearInterval() {}, requestAnimationFrame: (f) => add(f, 16),
    fetch: (url, init) => new Promise((res, rej) => { if (init && init.signal) init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))); if (/^assets\//.test(url)) return res(Response.json({})); answer(String(url)).then(res, rej); }),
    Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } },
    addEventListener() {}, dispatchEvent: (e) => { heard.push(e.type); return true; },
    ...Object.fromEntries(["Event", "CustomEvent", "URL", "URLSearchParams", "Response", "Blob", "AbortController", "AbortSignal", "DOMException", "TextDecoder", "TextEncoder"].map(k => [k, globalThis[k]])) };
  env.window = env; vm.createContext(env); for (const s of SRC) s.runInContext(env);
  const pass = async (ms) => {
    const end = now + ms; await settle();
    for (;;) { let next = null; for (const [k, x] of due) if (x.at <= end && (!next || x.at < next[1].at)) next = [k, x]; if (!next) break; now = Math.max(now, next[1].at); due.delete(next[0]); next[1].f(); await settle(); }
    now = end;
  };
  const api = env.HSO_SOURCE;
  return Object.assign(P, { api, pass, marks: (s = /error|short/) => api.tasks().filter(x => s.test(x[1])).map(x => `${x[0]}: ${x[1]}`),
    /** { v } or { e }, and after how many seconds of the page's clock. */
    async run(p) { let out = null; const t0 = now; Promise.resolve(p).then((v) => { out = { v }; }, (e) => { out = { e }; }); for (let k = 0; k < 9000 && !out; k++) await pass(k ? 250 : 0); return Object.assign(out || { hangs: true }, { s: (now - t0) / 1000 }); },
    load: (key) => P.run(isNaN(key) ? api.mission(key).then(joined) : api.craft(+key)) });
}
/** THEMIS's window with its spectra once more, when the energies of the L2 file have come or have not (hso.js joins them on). */
async function joined(v) {
  if (v.kind !== "tha") return v;
  v = { ...v, sv: { ...v.sv } };
  for (let p = v.later; p;) { const { later, says, ...sets } = (await p) || {}; Object.assign(v, says); Object.assign(v.sv, sets); p = later; }
  return v;
}
/** What a request asks for: its archive, its set and its parameters. The CDF subset and HAPI are two ways to one product of MMS's or TRACERS's. */
function nameOf(url) {
  const u = new URL(url), id = u.searchParams.get("id") || u.searchParams.get("DATASET_ID"), sub = /datasets\/([^/]+)\/(orig_data|data)/.exec(url), dir = /\/pub\/data\/(mms\d.*?)\/\d{4}\//.exec(url);
  if (sub) return `CDAWeb ${sub[1]}${sub[2] === "orig_data" ? " files" : ""}`;
  if (dir) return `CDAWeb ${dir[1]}`;
  if (/\/info$/.test(u.pathname)) return `info ${id}`;
  if (id) return `${/amda/.test(url) ? "AMDA" : /ncei/.test(url) ? "NCEI" : /csa/.test(url) ? "CSA" : "CDAWeb"} ${id.replace(/^((MMS|TS\d).*)@\d+$/, "$1")}${/^(MMS|TS\d)/.test(id) && u.searchParams.get("parameters") !== "Time" ? "" : ` ${(u.searchParams.get("parameters") || "").slice(0, 40)}`}`.trim();
  return u.hostname + u.pathname.replace(/\d{8}T\d{6}Z?/g, "…");
}
/** Asked for beside the figure: the dates a set runs to, for a sentence; the file lists; which stretches have burst data; IMAP's motion; TRACERS' position; MMS's energy tables; and the
 *  flag of THEMIS's energy sweeps and the energies of ESA's L2 file, whose loss the banner has words of its own for (tools/centertags_check.js). */
const SPARE = /^info |sp_phys\/datasets$|sscweb|_BRST_| files$|\/pub\/data\/|_eesa_solarwind_flag$|^CDAWeb TH[A-E]_L2_ESA$/;
const setOf = (name) => (name.split(" ")[1] || name.replace(/^.*\/|\.csv$/g, "")).replace(/@\d+$/, "");
const CLAIM = /\bno\b[^.]*\bdata\b|\bno (MAG|HOPE|field|plasma)\b|recorded nothing/i;
const fine = (sv) => Object.keys(sv).filter(k => sv[k] && sv[k].t && sv[k].t.length).sort();
/** Record sets as plain values, to compare. */
const plain = (sv) => JSON.stringify(Object.fromEntries(Object.entries(sv).map(([k, S]) => [k, Object.fromEntries(Object.entries(S).filter(([, a]) => ArrayBuffer.isView(a)).map(([q, a]) => [q, Array.from(a, x => (Number.isFinite(x) ? +x.toPrecision(7) : String(x)))]))])));

/** What a window says when an archive did not send its data: "No … data came for this window", or shortNote's sentence alone. */
const CAME = /data came for this (window|interval)\./, said = (P, key) => P.api.short(isNaN(key) ? key : +key), forget = (P, key) => P.api.forget(isNaN(key) ? key : +key);
const claims = (v) => CLAIM.test((v.banner || "").replace(/No [^.]* data came for this window\./, "").replace(/Cluster-2 carries no working CIS[^.]*\./, ""));

(async () => {
  const only = process.argv[2], KEYS = Object.keys(WHEN).filter(k => !only || k === only), wholes = {};
  for (const key of KEYS) { const p = page(WHEN[key], { rows: true }), r = await p.load(key); await p.pass(60e3); wholes[key] = { v: r.v, asked: [...new Set(p.sent.map(nameOf))] };
    ok(r.v && fine(r.v.sv).length && said(p, key) === "" && !claims(r.v) && !p.marks().length, `${key} with data: ${r.hangs ? "hangs" : r.e ? r.e.stack : `${fine(r.v.sv)} | ${said(p, key)} | ${r.v.banner} | ${p.marks()}`}`); }

  console.log("every request refused: the window opens, says that its data did not come, and has them when it is asked for again");
  for (const key of KEYS) for (const [how, no] of Object.entries(REFUSED)) {
    const p = page(WHEN[key], { refuse: (url) => (/MEC|sscweb/.test(url) ? null : no) }), r = await p.load(key); await p.pass(600e3);
    ok(r.v && !fine(r.v.sv).length && /did not (load|deliver)/.test(said(p, key)) && !claims(r.v) && p.marks().length, `${key}, ${how}: ${r.hangs ? "hangs" : r.e ? r.e.stack : `${fine(r.v.sv)} | ${r.v.banner} | ${said(p, key)} | ${p.marks()}`}`);
    p.refuse = () => null; p.rows = true; forget(p, key); const a = await p.load(key); await p.pass(60e3);
    ok(a.v && plain(a.v.sv) === plain(wholes[key].v.sv) && a.v.banner === wholes[key].v.banner && said(p, key) === "" && !p.marks().length, `${key}, ${how}, asked again: ${a.hangs ? "hangs" : a.e ? a.e.stack : `${fine(a.v.sv)} | ${a.v.banner} | ${said(p, key)} | ${p.marks()}`}`);
  }

  // An archive that takes every request and answers none has 45 s for each of a request's four tries. The first requests find that out for those that follow:
  // THEMIS asks for up to six data sets one after another, each in place of the last, and its window stood empty for 19 minutes.
  console.log("a silent archive is waited for once, not once for each data set");
  for (const key of KEYS) { const p = page(WHEN[key], { refuse: (url) => (/MEC|sscweb/.test(url) ? null : REFUSED.silence) }), r = await p.load(key), most = key === "1" ? 720 : key === "dscovr" ? 400 : 280;   // (MMS's burst field has 120 s a try, and the orbit is answered by the same archive; DSCOVR's data are at two archives)
    ok(r.v && r.s <= most, `${key}: ${r.s} s, at most ${most}`); }
  if (!only || only === "thd") {
    const p = page(WHEN.thd, { rows: true, wind: true, refuse: () => REFUSED.silence }); await p.load("thd"); let k0 = p.sent.length; const b = await p.load("ace");
    ok(p.sent.length - k0 <= 6 && b.s <= 45, `another window then: ${p.sent.length - k0} requests, ${b.s} s`);
    let n = 0; p.refuse = (url, name) => (/FGM/.test(name) && ++n < 3 ? REFUSED.silence : null); forget(p, "thd"); const c = await p.load("thd");
    ok(c.v && c.v.sv.fgm.t.length && said(p, "thd") === "" && n >= 3, `asked again: a request has its four tries, and the third has the answer: ${n} tries, ${c.v ? said(p, "thd") : c.e}`);
    p.refuse = () => REFUSED.silence; await p.load("wind"); p.refuse = (url, name) => (/WI_|TH/.test(name) ? null : REFUSED.silence); forget(p, "wind"); await p.load("wind"); n = 0; p.refuse = (url, name) => (/AC_H0_MFI/.test(name) && ++n < 3 ? REFUSED.silence : null); forget(p, "ace"); const d = await p.load("ace");
    ok(d.v && said(p, "ace") === "" && n >= 3, `an archive that has said something again is no longer taken for silent: ${n} tries, ${said(p, "ace")}`);
  }

  console.log("every request answered with nothing: no data, and no failure");
  const asked = {};
  for (const key of KEYS) for (const [how, empty] of Object.entries(NONE)) {
    const p = page(WHEN[key], { empty }), r = await p.load(key); await p.pass(60e3);
    ok(r.v && said(p, key) === "" && CLAIM.test(r.v.banner || "") && !CAME.test(r.v.banner) && !fine(r.v.sv).length, `${key}, ${how}: ${r.hangs ? "hangs" : r.e ? r.e.stack : `${r.v.banner} | ${said(p, key)} | ${fine(r.v.sv)}`}`);
    if (!/without a word/.test(how)) ok(!p.marks().length, `${key}, ${how}: nothing in the list of requests failed: ${p.marks()}`);
    asked[key] = [...new Set(p.sent.map(nameOf))];
  }

  console.log("one data set refused, the others empty: never \"no data\", and it is named");
  let single = 0;
  for (const key of KEYS) for (const name of asked[key].filter(x => !SPARE.test(x))) {
    const p = page(WHEN[key], { refuse: (url, x) => (x === name ? REFUSED["a 503"] : null) }), r = await p.load(key); await p.pass(120e3); single++;
    const own = /^CSA /.test(name);                          // (Cluster's banner speaks of CDAWeb alone, and ESA's archive has the spectrogram)
    ok(r.v && said(p, key).includes(setOf(name)) && (own || !claims(r.v)), `${key} without ${name}: ${r.hangs ? "hangs" : r.e ? r.e.stack : `${r.v.banner} | ${said(p, key)}`}`);
  }

  console.log("one data set refused, the others with data: the rest is drawn, the window says what is missing, and it is filled in when it is asked for again");
  let filled = 0;
  for (const key of KEYS) for (const name of wholes[key].asked.filter(x => !SPARE.test(x))) {
    const w = wholes[key].v, p = page(WHEN[key], { rows: true, refuse: (url, x) => (x === name ? REFUSED["no connection"] : null) }), r = await p.load(key); await p.pass(120e3); if (!r.v) { ok(false, `${key} without ${name}: ${r.hangs ? "hangs" : r.e.stack}`); continue; }
    const say = `${said(p, key)} ${r.v.banner || ""}`;       // (Geotail's banner has CPI's two files)
    ok(say.includes(setOf(name)) && !claims(r.v) && fine(r.v.sv).length >= Math.max(1, fine(w.sv).length - 4), `${key} without ${name}: ${fine(r.v.sv)} of ${fine(w.sv)} | ${say} | ${p.marks()}`);
    forget(p, key); const b = await p.load(key); await p.pass(120e3); eq(`${said(p, key)} ${b.v.banner || ""}`, say, `${key} without ${name}: refused again, and said again`);
    p.refuse = () => null; forget(p, key); const a = await p.load(key); await p.pass(120e3); filled++;
    ok(a.v && plain(a.v.sv) === plain(w.sv) && said(p, key) === "" && a.v.banner === w.banner && !p.marks().length, `${key} without ${name}, asked again: the window has what it would have had: ${fine(a.v.sv)} for ${fine(w.sv)} | ${said(p, key)} | ${a.v.banner} | ${p.marks()}`);
  }
  ok(only || (single > 60 && filled > 60), `(${single} windows with one refused, ${filled} filled in)`);

  if (!only || only === "1") {
    console.log("MMS's rows on demand");
    for (const [g, ds] of [["hpH", /HPCA_SRVY_L2_ION/], ["hpcaMom", /HPCA_SRVY_L2_MOMENTS/], ["edp", /EDP_FAST/], ["edp", /EDP_FAST_L2_SCPOT/], ["dsp", /DSP_FAST/]]) {
      const p = page(WHEN[1], { refuse: (url) => (ds.test(url) ? REFUSED["a 503"] : null) }); await p.load(1); await p.pass(60e3); eq(said(p, 1), "", `${g}: not asked for, and not missed`);
      const r = (await p.run(p.api.lazy(1, g))).v; ok(r && ds.test(said(p, 1).replace(/ /g, "_")) && p.marks().length === 1, `${g} refused: ${said(p, 1)} | ${p.marks()}`);
      p.refuse = () => null; forget(p, 1); await p.load(1); const b = (await p.run(p.api.lazy(1, g))).v; eq([said(p, 1), p.marks()], ["", []], `${g} asked for again`);
      eq(Object.keys(b.sets).filter(k => b.sets[k] && b.sets[k].spec && b.sets[k].t.length), [], `${g}: a spectrogram of no records is none`);
    }
  }

  console.log("the figure's averaged sets follow the record sets that take the place of others");
  { const hso = fs.readFileSync(path.join(TOP, "js/hso.js"), "utf8"), line = (a) => hso.slice(hso.indexOf(a), hso.indexOf("\n", hso.indexOf(a))), at = hso.indexOf("  function tierView("), fn = hso.slice(at, hso.indexOf("\n  }\n", at) + 5);
    const tierView = vm.runInNewContext(`(() => { ${line("const memo =")}\n${line("const setIds =")}\nconst regularSet = (S) => ({ mean: S.v }), onIonGrid = (E) => E;\n${fn}\nreturn tierView; })()`), S = (v) => ({ v }), D = { sv: { fgm: S(1), dis: S(2), des: S(3) }, bu: { fgm: S(4), dis: S(5), des: S(6) } }, saw = (t) => { const V = tierView(D, t); return [V.sv.fgm.mean, V.sv.dis.v, V.bu && V.bu.fgm.mean]; };
    eq([saw("survey"), saw("reduced")], [[1, 2, null], [1, 2, 4]], "as they came"); ok(tierView(D, "reduced") === tierView(D, "reduced"), "made once");
    D.sv.dis = S(7); D.bu = { ...D.bu, fgm: S(8) }; eq([saw("survey"), saw("reduced")], [[1, 7, null], [1, 7, 8]], "the ions of the survey and the field of the burst asked for again"); }
  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();

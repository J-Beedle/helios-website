/* The page's own code of the present (app.html?t=now) in node, on the answers of one of the sets of conditions_sets.js: for tools/conditions_check.js and tools/now_views_check.js.
 * No requests: what it asks for is answered from the set. Never loaded by a page.
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const SOURCES = ["now-rules", "aurora-now", "cme", "hso-now", "now-state", "now-words", "now-views", "now-events", "now-strip"].filter(f => fs.existsSync(path.join(ROOT, "js", `${f}.js`))).map(f => [f, fs.readFileSync(path.join(ROOT, "js", `${f}.js`), "utf8")]);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
/** The page's own code at the moment `t` on the answers of a set: { m, view, W, kpAt, hp }. `change`: an answer, by its address, as it is to be. open_: the view that is open, where it has feeds of its own (js/hso-now.js, look). own: the reader's clock for what is coming, UTC unless another is given, whatever the clock of this machine is. */
async function page(set, t, change = (url, a) => a, open_ = null, own = { zone: "UTC" }) {
  Date.now = () => t;
  const answer = require("./conditions_sets.js").open(set), quiet = () => {}, none = { matches: false, addEventListener() {} };
  let open = 0;
  const w = { Date, URLSearchParams, Headers, Response, AbortController, performance, AbortSignal: { timeout: () => null }, Event: class {}, CustomEvent: class {}, console: { log: quiet, info: quiet, warn: quiet, error: quiet },
    setTimeout: (f, ms) => (ms > 100 ? 0 : setTimeout(f, ms)), clearTimeout, setInterval: () => 0,                  // (nothing is asked for a second time)
    location: { search: "?t=now", hash: "" }, localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => none, addEventListener() {}, dispatchEvent() {},
    document: { visibilityState: "visible", readyState: "complete", body: { dataset: {} }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null },
    async fetch(url) {
      const a = change(String(url), answer(String(url)));
      if (a === "stall") return new Promise(() => {});
      open++; await null; open--;
      if (a === undefined || a === "fail") throw new TypeError("Failed to fetch");
      const text = typeof a === "string" ? a : JSON.stringify(a);
      return { ok: true, status: 200, headers: new Headers(), text: async () => text, json: async () => JSON.parse(text) };
    } };
  w.window = w; vm.createContext(w);
  for (const [name, code] of SOURCES) vm.runInContext(code, w, { filename: `js/${name}.js` });
  const sun = w.CME.model(quiet), N = w.HSO_NOW;
  sun.want(t); if (open_) N.look(open_);
  for (let i = 0; i < 200 && (open || sun.status === "loading" || Object.values(N.state).some(s => s.loading)); i++) { await sleep(5); if (/silent|untimedlate/.test(set) && i > 40) break; }
  const m = w.NowState.read({ N, sun, CME: w.CME, t, own }), f = N.data.aurora ? w.AURORA_NOW.forecast(N.data.aurora) : null;
  if (f) f.reach = w.AURORA_NOW.reach(f, t);
  return { m, view: { south: false, forecast: f, had: false }, W: w.NowWords, V: w.NowViews, N, kpAt: N.kpAt, hp: N.data.hp };
}
module.exports = { page };

/* The site's own page in headless Chrome, for the checks that look at it (tools/omni_page_check.js, tools/windows_page_check.js): a small server of this
 * folder, a browser with a profile of its own, and tabs whose requests to other hosts are answered by the check. None of them leaves this computer.
 * $CHROME names another browser. Beside the page, never loaded by it.
 */
"use strict";
const { spawn } = require("child_process"), fs = require("fs"), http = require("http"), path = require("path"), os = require("os");
const TOP = path.join(__dirname, ".."), CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", wait = (ms) => new Promise(r => setTimeout(r, ms));
const TYPE = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2" };
const site = http.createServer((req, res) => {
  const f = path.join(TOP, path.normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)));
  if (!f.startsWith(TOP + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPE[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
});
async function chrome() {
  // its home is a folder of its own too: Chrome writes a file that it saves to the home's Downloads first, wherever the file is to go
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "helios-page-check-")), home = path.join(dir, "home"); fs.mkdirSync(path.join(home, "Downloads"), { recursive: true });
  const p = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--mute-audio", "--use-mock-keychain", "--use-angle=metal", "--enable-gpu", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "about:blank"], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, HOME: home, CFFIXED_USER_HOME: home } });
  const at = await new Promise((res, rej) => { let s = ""; p.stderr.on("data", (d) => { s += d; const m = /DevTools listening on (ws:\S+)/.exec(s); if (m) res(m[1]); }); p.on("exit", () => rej(new Error("Chrome did not start"))); setTimeout(() => rej(new Error("Chrome did not start")), 30e3); });
  const ws = new WebSocket(at); await new Promise((r, f) => { ws.onopen = r; ws.onerror = f; });
  let id = 0; const wants = new Map(), on = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const q = wants.get(m.id); wants.delete(m.id); if (q) (m.error ? q.no(new Error(m.error.message)) : q.ok(m.result)); } else { const h = on.get(m.sessionId); if (h) h(m.method, m.params); } };
  return { on, home, send: (method, params = {}, sessionId) => new Promise((ok, no) => { const i = ++id; wants.set(i, { ok, no }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); }), 
    close: (signal) => new Promise((r) => { p.removeAllListeners("exit"); p.on("exit", () => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); } catch (e) { /* its helpers still write: left to the system */ } r(); }); p.kill(signal); }) };
}
/** A tab on `address` (from the site's top folder on). o: { answer(url, type: Chrome's Document, Image, Script …, request: Chrome's, with its method and priority) → { status, body, type, headers, after: ms } or null, which refuses, or a promise of
 *  one; hook: a script that runs before the page's own; w, h; zone: the reader's time zone, else this computer's; frames: the sandboxed frames' requests come to `answer` too; saves: a folder for what the page
 *  downloads (nothing is saved without it); asks: a small window asks before it opens data windows, as it does for a reader }. → { errors: the page's; js(code): run in it; until(code, ms): until it gives something true; mouse(x, y, button);
 *  click(selector); home: the browser's home folder; close() } */
async function tab(C, port, address, o) {
  const { w = 1280, h = 800 } = o, { browserContextId } = await C.send("Target.createBrowserContext"), { targetId } = await C.send("Target.createTarget", { url: "about:blank", browserContextId, width: w, height: h, newWindow: true });
  await C.send("Browser.setDownloadBehavior", o.saves ? { behavior: "allow", downloadPath: o.saves, browserContextId } : { behavior: "deny", browserContextId });
  const { sessionId } = await C.send("Target.attachToTarget", { targetId, flatten: true }), send = (m, p) => C.send(m, p, sessionId), P = { errors: [] }, frames = [];
  const hear = (id) => async (method, p) => {
    if (method === "Runtime.exceptionThrown") P.errors.push((p.exceptionDetails.exception && p.exceptionDetails.exception.description || p.exceptionDetails.text).slice(0, 300));
    if (method === "Target.attachedToTarget") {             // a frame with a process of its own (or a worker): its requests are answered here too
      const f = p.sessionId; frames.push(f); C.on.set(f, hear(f));
      if (p.targetInfo.type === "iframe") await C.send("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] }, f).catch(() => {});
      C.send("Runtime.runIfWaitingForDebugger", {}, f).catch(() => {});
    }
    if (method !== "Fetch.requestPaused") return;
    const a = await o.answer(p.request.url, p.resourceType, p.request), requestId = p.requestId;
    if (a && a.after) await wait(a.after);
    (a ? C.send("Fetch.fulfillRequest", { requestId, responseCode: a.status || 200, body: Buffer.from(a.body).toString("base64"), responseHeaders: [{ name: "access-control-allow-origin", value: "*" }, { name: "content-type", value: a.type || "text/csv" }, ...Object.entries(a.headers || {}).map(([name, value]) => ({ name, value }))] }, id) : C.send("Fetch.failRequest", { requestId, errorReason: "ConnectionRefused" }, id)).catch(() => {});
  };
  C.on.set(sessionId, hear(sessionId)); if (o.frames) await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  await send("Page.enable"); await send("Runtime.enable"); await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false, screenWidth: w, screenHeight: h });
  await send("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] }); if (o.hook) await send("Page.addScriptToEvaluateOnNewDocument", { source: o.hook });
  if (o.zone) await send("Emulation.setTimezoneOverride", { timezoneId: o.zone });
  if (!o.asks) await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { sessionStorage.setItem("helios-live-small", "1"); } catch (e) { /* (not kept) */ }` });   // (a small window's question is answered beforehand, js/app-page.js)
  await send("Page.navigate", { url: `http://127.0.0.1:${port}/${address}` });
  P.js = async (code) => { const r = await send("Runtime.evaluate", { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text).slice(0, 400)); return r.result.value; };
  P.until = async (code, ms = 40e3) => { let v = null; for (const end = Date.now() + ms; Date.now() < end;) { v = await P.js(code).catch(() => null); if (v) return v; await wait(200); } return v; };
  P.mouse = async (x, y, button = "left") => { for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : button, clickCount: 1 }); };
  P.click = async (sel) => { const at = await P.js(`const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find(x => (x.offsetParent || getComputedStyle(x).position === "fixed" && x.getClientRects().length) && !x.hidden); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];`); if (at) await P.mouse(at[0], at[1]); return !!at; };
  P.send = send; P.home = C.home;
  P.close = async () => { C.on.delete(sessionId); for (const f of frames) C.on.delete(f); await C.send("Target.closeTarget", { targetId }).catch(() => {}); };
  await P.until("return document.readyState === 'complete'");
  return P;
}
/** Runs a check's parts side by side: checks: { name: async (open) => … }, where open(address, o) gives a tab; failed(name, e) hears of one that broke.
 *  Without Chrome it says so and returns false. */
async function run(checks, failed, most = 180e3) {
  if (!fs.existsSync(CHROME)) { console.log("no Chrome here: nothing was looked at"); return false; }
  await new Promise(r => site.listen(0, "127.0.0.1", r)); const C = await chrome(), giveUp = setTimeout(async () => { console.log(`  FAIL gave up after ${Math.round(most / 6e4)} minutes`); await C.close("SIGKILL"); process.exit(1); }, most);
  await Promise.all(Object.entries(checks).map(([name, f]) => f((address, o) => tab(C, site.address().port, address, o)).catch((e) => failed(name, e))));
  clearTimeout(giveUp); await C.close(); site.close(); site.closeAllConnections();
  return true;
}
module.exports = { run, wait, TOP };

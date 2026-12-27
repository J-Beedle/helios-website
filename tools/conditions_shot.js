/* Pictures of app.html?t=now in headless Chrome, with the feeds as they are or with one of the sets of
 * conditions_sets.js in their place. Beside the page, never loaded by it.
 *
 *   node tools/conditions_shot.js '<json>'
 *   { "url": "http://localhost:8787/…/app.html?t=now", "out": "/dir/prefix", "w": 1440, "h": 900, "dpr": 2,
 *     "set": "storm", "hold": "text of an address", "touch": false, "reduced": false, "slow": { "latency": 150, "kbps": 1600, "cpu": 4 },
 *     "steps": [{ "at": 6, "js": "…; return x", "shot": "name" , "click": [x, y], "key": "Escape" }] }
 *
 * A step's `at` is seconds after the page began to load; `clip` [x, y, w, h] cuts the picture. Chrome runs with a
 * profile of its own under $CONDITIONS_PROFILE. The user agent says what this is.
 */
"use strict";
const { spawn } = require("child_process"), fs = require("fs"), path = require("path"), os = require("os");
const job = JSON.parse(process.argv[2]);
const PORT = +(process.env.CONDITIONS_PORT || 9471), CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const profile = process.env.CONDITIONS_PROFILE || path.join(os.tmpdir(), "conditions-profile");
const wait = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const { w = 1440, h = 900, dpr = 2 } = job;
  const dir = `${profile}-${PORT}`;
  fs.rmSync(dir, { recursive: true, force: true });
  const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check",
    "--hide-scrollbars", "--mute-audio", "--use-angle=metal", "--enable-gpu", `--window-size=${w},${h}`, "about:blank"], { stdio: "ignore" });
  const bye = (code) => { try { chrome.kill(); } catch (e) { /* gone */ } process.exit(code); };
  process.on("SIGTERM", () => bye(1));
  const last = Math.max(0, ...(job.steps || []).map(x => x.at || 0));
  setTimeout(() => { console.error("gave up: Chrome stopped answering"); bye(2); }, (last * 2 + 45) * 1000);
  let tab = null;
  for (let i = 0; i < 60 && !tab; i++) { await wait(150); tab = await fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()).then(l => l.find(t => t.type === "page")).catch(() => null); }
  if (!tab) { console.error("Chrome did not start"); bye(1); }
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r, f) => { ws.onopen = r; ws.onerror = f; });
  let id = 0; const wants = new Map(), on = {};
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const p = wants.get(m.id); wants.delete(m.id); if (p) (m.error ? p.no(new Error(m.error.message)) : p.ok(m.result)); } else if (on[m.method]) on[m.method](m.params); };
  const send = (method, params = {}) => new Promise((ok, no) => { const i = ++id; wants.set(i, { ok, no }); ws.send(JSON.stringify({ id: i, method, params })); });
  const reqs = [];
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  on["Runtime.exceptionThrown"] = (p) => console.log("EXCEPTION", (p.exceptionDetails.exception && p.exceptionDetails.exception.description || p.exceptionDetails.text).slice(0, 600));
  on["Runtime.consoleAPICalled"] = (p) => { if (job.console) console.log(p.type, p.args.map(a => a.value ?? a.description ?? "").join(" ").slice(0, 300)); };
  on["Network.requestWillBeSent"] = (p) => { if (/^https/.test(p.request.url)) reqs.push(p.request.url); };
  await send("Network.setUserAgentOverride", { userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36 Helios-dev-check` });
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: dpr, mobile: !!job.touch, screenWidth: job.sw || w, screenHeight: job.sh || h });
  if (job.touch) await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  // "slow": { "latency": 150, "kbps": 1600, "cpu": 4 }: a phone on a slow line
  if (job.slow) {
    await send("Network.emulateNetworkConditions", { offline: false, latency: job.slow.latency || 0, downloadThroughput: (job.slow.kbps || 1e5) * 125, uploadThroughput: (job.slow.kbps || 1e5) * 125 });
    if (job.slow.cpu) await send("Emulation.setCPUThrottlingRate", { rate: job.slow.cpu });
  }
  if (job.reduced) await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  if (job.set) {
    const answer = require("./conditions_sets.js").open(job.set);
    on["Fetch.requestPaused"] = async (p) => {
      const a = await answer(p.request.url);
      try {
        if (a === undefined) return void await send("Fetch.continueRequest", { requestId: p.requestId });
        if (a === "stall") return;                            // never answered
        if (a === "fail") return void await send("Fetch.failRequest", { requestId: p.requestId, errorReason: "ConnectionRefused" });
        const body = typeof a === "string" ? a : JSON.stringify(a);
        await send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 200, body: Buffer.from(body).toString("base64"),
          responseHeaders: [{ name: "access-control-allow-origin", value: "*" }, { name: "content-type", value: a[0] === "<" || typeof a === "string" ? "text/plain" : "application/json" }] });
      } catch (e) { /* the page went on */ }
    };
    await send("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
  }
  // "hold": the first request whose address contains this text is never answered ("hold": "earth-equirect.jpg")
  if (job.hold) {
    const was = on["Fetch.requestPaused"]; let held = false;
    on["Fetch.requestPaused"] = async (p) => {
      if (p.request.url.includes(job.hold) && !held) { held = true; console.log("held", p.request.url.slice(0, 120)); return; }
      if (was && /^https/.test(p.request.url)) return void await was(p);
      try { await send("Fetch.continueRequest", { requestId: p.requestId }); } catch (e) { /* the page went on */ }
    };
    await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  }
  // a picture made from test data says so in the picture
  if (job.set) await send("Page.addScriptToEvaluateOnNewDocument", { source: `addEventListener("DOMContentLoaded", () => { const b = document.createElement("b"), k = innerWidth < 900; b.textContent = "Test data: ${job.label || job.set}"; b.style.cssText = "position:fixed;z-index:99;" + (k ? "right:8px;bottom:8px" : "left:212px;top:82px") + ";padding:3px 9px;border-radius:5px;background:#f2f2fa;color:#111114;font:600 11.5px/1.4 -apple-system,Helvetica,Arial,sans-serif;pointer-events:none"; document.body.appendChild(b); });` });
  if (job.before) await send("Page.addScriptToEvaluateOnNewDocument", { source: job.before });
  const t0 = Date.now();
  await send("Page.navigate", { url: job.url });
  for (const s of job.steps) {
    const left = t0 + s.at * 1000 - Date.now(); if (left > 0) await wait(left);
    if (s.move) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: s.move[0], y: s.move[1] });
    if (s.click) for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: s.click[0], y: s.click[1], button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
    if (s.drag) { const [x0, y0, x1, y1] = s.drag; await send("Input.dispatchMouseEvent", { type: "mousePressed", x: x0, y: y0, button: "left", clickCount: 1 }); for (let k = 1; k <= 12; k++) { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x0 + (x1 - x0) * k / 12, y: y0 + (y1 - y0) * k / 12, button: "left", buttons: 1 }); await wait(16); } await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x1, y: y1, button: "left", clickCount: 1 }); }
    if (s.key) for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: s.key, code: s.key, windowsVirtualKeyCode: { Tab: 9, Enter: 13, Escape: 27, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[s.key] || 0, ...(s.key === "Enter" ? { text: "\r" } : {}) });
    if (s.type) await send("Input.insertText", { text: s.type });
    if (s.js) { const r = await send("Runtime.evaluate", { expression: `(async () => { ${s.js} })()`, awaitPromise: true, returnByValue: true, userGesture: true }); console.log(`${s.at}s`, r.exceptionDetails ? "ERROR " + (r.exceptionDetails.exception.description || "").slice(0, 400) : JSON.stringify(r.result.value)); }
    if (s.wait) await wait(s.wait * 1000);
    if (s.shot) {
      const r = await send("Page.captureScreenshot", { format: s.shot.endsWith(".jpg") ? "jpeg" : "png", ...(s.shot.endsWith(".jpg") ? { quality: 88 } : {}), ...(s.clip ? { clip: { x: s.clip[0], y: s.clip[1], width: s.clip[2], height: s.clip[3], scale: 1 } } : {}) });
      const f = `${job.out}${s.shot}${/\.(jpg|png)$/.test(s.shot) ? "" : ".png"}`;
      fs.writeFileSync(f, Buffer.from(r.data, "base64")); console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s`, f);
    }
  }
  if (job.requests) { const n = {}; for (const u of reqs) { const k = u.replace(/\?.*/, "").split("/").slice(0, 7).join("/"); n[k] = (n[k] || 0) + 1; } console.log(JSON.stringify(n, null, 1)); }
  ws.close(); bye(0);
})().catch(e => { console.error(e); process.exit(1); });

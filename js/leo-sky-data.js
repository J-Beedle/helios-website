/* The LEO view's all-sky-camera data, as Helios fetches it (MMSTrackerCore: UCalgaryGate, UCalgaryRawFrameClient,
 * KeogramClient's hourly montages, UCalgarySkymapClient, AuroraXCloudClient; docs/AURORA.md "Mosaic, round 5" to the
 * review of 2026-12-12). Every request goes through one gate, so the page is as gentle with UCalgary as the app:
 *
 *   - at most 3 requests in flight and 3 started in any second, shared by UCalgary's servers and AuroraX; a request
 *     holds its place until its body is read;
 *   - a 429, or a 503 with Retry-After, rests that service alone (UCalgary's images, or AuroraX) for the time asked,
 *     30 s to 10 min; a timeout or a 5xx is asked once more after 2 s;
 *   - a full frame is one ranged GET of the start of its .pgm.gz (THEMIS 160 KB, REGO 448 KB; then 1.15 × what the
 *     site's last frame took, in 16 KB steps, 64 KB at least), inflated only until the first PGM image is complete;
 *   - the files of a network-hour come from ONE listing request (an hour less than 3 h old is asked again after
 *     5 min, as files are posted late); the hourly montages of a network-day from one listing, and its daily
 *     keograms (the keogram window) from another;
 *   - a failure says whether it was the network's (worth asking again within a minute or so) or an answer (no file:
 *     held 30 min): miss(key) → "transient" | "notFound".
 *
 * Geometry and REGO calibration are not fetched from UCalgary: helios_website_tools/prepare_asi_mosaic.py reduced
 * them once to assets/data/live/skymaps2/ (each camera installation's corner grid at a stride, and each REGO camera
 * serial's flat field), which SkyMosaic.decodeSkymap / SkyMosaic.lookup turn into the app's per-camera lookups.
 *
 * Settled minutes (more than 45 days old) are kept in this browser's Cache Storage for a week, as hso-live.js keeps
 * CDAWeb's answers. Nothing here touches the DOM except decoding montage JPEGs through an <img>.
 */
(function (root) {
  "use strict";
  const UC_API = "https://api.phys.ucalgary.ca/api/v1/data_distribution/urls";
  const AX = "https://api.aurorax.space/api/v1/ephemeris";
  const ASSETS = "assets/data/live/skymaps2";
  const RAW_DATASET = { themis: "THEMIS_ASI_RAW", rego: "REGO_RAW" };
  const MONTAGE_DATASET = { themis: "THEMIS_ASI_HOURLY_MONTAGE_JPG", rego: "REGO_HOURLY_MONTAGE_JPG",
                            trexRGB: "TREX_RGB_HOURLY_MONTAGE", smile: "SMILE_ASI_HOURLY_MONTAGE" };
  const PREFIX = { themis: 160 << 10, rego: 448 << 10 };             // UCalgaryRawFrameClient.prefixBytes
  const HOUR = 3600e3, MIN = 60e3;
  const FINAL_AFTER = 3 * HOUR, RECENT_TTL = 5 * MIN, MISSING_HOLD = 30 * MIN;
  const CLOUD_RETRY = 5 * MIN, CLOUD_POLLS = [0.5, 1, 1, 1.5, 2, 2, 3, 3, 4, 4, 5, 5];

  let onBytes = () => {}, onChange = () => {};
  const stats = { requests: 0, bytes: 0, byKind: {}, refused: 0, retried: 0 };
  function count(kind, n) { stats.bytes += n; stats.byKind[kind] = (stats.byKind[kind] || 0) + n; onBytes(n); }

  // ───────────────────────── the gate (UCalgaryGate) ─────────────────────────
  const MAX_INFLIGHT = 3, MAX_PER_SECOND = 3;
  let inflight = 0;
  // Three lanes. `second` takes every other turn with the first (color montages while full frames are asked for too); `third` goes
  // when nothing else waits (the next hour's montages while playing: a camera just come into view waited four seconds behind them).
  const starts = [], waiting = [], second = [], third = [], rest = { ucalgary: 0, aurorax: 0 };
  let turn = 0;
  const service = (url) => (/^https:\/\/api\.aurorax\.space\//.test(url) ? "aurorax" : "ucalgary");
  const allowed = (url) => /^https:\/\/(api|data)\.phys\.ucalgary\.ca\//.test(url) || /^https:\/\/api\.aurorax\.space\//.test(url);
  function pump() {
    const now = Date.now();
    while (starts.length && now - starts[0] >= 1000) starts.shift();
    while ((waiting.length || second.length || third.length) && inflight < MAX_INFLIGHT && starts.length < MAX_PER_SECOND) {
      const go = (waiting.length && !(second.length && turn++ % 2) ? waiting : second.length ? second : third).shift().go;
      inflight++; starts.push(now);
      go();
    }
    if ((waiting.length || second.length || third.length) && inflight < MAX_INFLIGHT) setTimeout(pump, Math.max(5, 1000 - (now - starts[0])));
  }
  /** kind: "transient" | "notFound" | "cancelled"; `retry`: worth the gate's one more try (a timeout, a network
   *  failure, a 5xx other than a 503 naming a Retry-After). */
  class Miss extends Error { constructor(kind, why, retry = false) { super(why); this.kind = kind; this.retry = retry; } }
  const REST_FLOOR_S = 30, REST_CEILING_S = 600, RETRY_DELAY = 2000;
  /** Seconds from a Retry-After header, delta-seconds or an HTTP date (UCalgaryGate.retryAfter), or null. */
  function retryAfterS(h) {
    if (h == null) return null;
    const s = String(h).trim();
    if (/^\d+$/.test(s)) return +s;
    const t = Date.parse(s);
    return isFinite(t) ? (t - Date.now()) / 1000 : null;
  }
  /** The body of `r`, at most `limit` bytes (a 200 to a ranged request: the server ignored Range and sends the whole
   *  file; only its start is read, then the transfer is dropped, as UCalgaryGate.body does). */
  async function readBody(r, limit) {
    if (!(limit > 0) || !r.body) return r.arrayBuffer();
    const rd = r.body.getReader(), parts = [];
    let n = 0;
    while (n < limit) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; }
    rd.cancel().catch(() => {});
    const out = new Uint8Array(Math.min(n, limit));
    let o = 0;
    for (const p of parts) { if (o >= out.length) break; const q = p.subarray(0, out.length - o); out.set(q, o); o += q.length; }
    return out.buffer;
  }
  /**
   * One request through the gate (UCalgaryGate): resolves to a Response (ok, or an answer the caller reads) whose body
   * has already been read, or throws a Miss.
   *   - The body is read while the request holds its slot, so a slow download counts against the three in flight
   *     (it used to free the slot once the headers came in).
   *   - A request that waited for its turn is dropped, not sent, if it is no longer wanted or its service began a
   *     rest meanwhile.
   *   - A rest lasts the Retry-After named, 30 s at least and 10 min at most, and is never shortened.
   *   - A timeout, a network failure or a 5xx is asked once more after 2 s, through the queue again. This does not
   *     apply to a 429 or a rest, a 404, a request no longer wanted, or a POST (a search sent twice is two searches).
   */
  function gated(url, init = {}, wait = 30000) {
    if (!allowed(url)) return Promise.reject(new Miss("notFound", "not a UCalgary URL"));
    const svc = service(url), canRetry = !init.method || init.method === "GET";
    const range = /^bytes=(\d+)-(\d+)$/.exec((init.headers && init.headers.Range) || "");
    const refusal = () => (init.signal && init.signal.aborted ? new Miss("cancelled", "no longer wanted")
      : Date.now() < rest[svc] ? new Miss("transient", `${svc} resting`) : null);
    const once = () => {
      const no = refusal();
      if (no) return Promise.reject(no);
      return new Promise((res, rej) => {
        (init.lane === 2 ? second : init.lane === 3 ? third : waiting).push({ url, go: async () => {
          // what changed while it waited for its turn (AuroraOverlayModel.cancelMontages; UCalgaryGate: "a cooldown
          // that started while this request waited for its slot")
          const late = refusal();
          if (late) { inflight--; starts.pop(); pump(); rej(late); return; }
          let timedOut = false;
          const ac = new AbortController(), timer = setTimeout(() => { timedOut = true; ac.abort(); }, wait);
          const drop = () => ac.abort();
          if (init.signal) init.signal.addEventListener("abort", drop, { once: true });
          stats.requests++;
          try {
            const { lane, ...asked } = init, r = await fetch(url, Object.assign(asked, { signal: ac.signal }));
            if (r.status === 429 || (r.status === 503 && r.headers.get("retry-after"))) {
              const s = retryAfterS(r.headers.get("retry-after"));
              const wait_s = Math.min(Math.max(s != null && isFinite(s) ? s : REST_FLOOR_S, REST_FLOOR_S), REST_CEILING_S);
              rest[svc] = Math.max(rest[svc], Date.now() + 1000 * wait_s);
              stats.refused++;
              if (r.body) r.body.cancel().catch(() => {});
              throw new Miss("transient", `HTTP ${r.status}`);
            }
            if (r.status === 404) { if (r.body) r.body.cancel().catch(() => {}); throw new Miss("notFound", "HTTP 404"); }
            if (!r.ok && r.status !== 206 && r.status !== 202) {
              if (r.body) r.body.cancel().catch(() => {});
              throw new Miss("transient", `HTTP ${r.status}`, r.status >= 500);
            }
            const empty = r.status === 204 || r.status === 205;
            const body = empty ? null : await readBody(r, range && r.status === 200 ? +range[2] + 1 : 0);
            res(new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers }));
          } catch (e) {
            if (e instanceof Miss) rej(e);
            else if (init.signal && init.signal.aborted) rej(new Miss("cancelled", "no longer wanted"));
            else rej(new Miss("transient", timedOut ? `timed out after ${wait / 1000} s` : (e && e.message) || "network", true));
          } finally {
            clearTimeout(timer);
            if (init.signal) init.signal.removeEventListener("abort", drop);
            inflight--; pump();
          }
        } });
        pump();
      });
    };
    return once().catch((e) => {
      if (!(e instanceof Miss && e.retry && canRetry)) throw e;
      stats.retried++;
      return new Promise((r) => setTimeout(r, RETRY_DELAY)).then(once);
    });
  }

  // ───────────────────────── this browser's copy of settled minutes ─────────────────────────
  const KEEP_MS = 7 * 864e5, KEEP_MAX = 250e6, SETTLED_AFTER = 45 * 864e5;
  const store = (async () => { try { return root.caches ? await caches.open("helios-live-sky-v1") : null; } catch (e) { return null; } })();
  async function keptBytes(key, settled, make) {
    const c = settled ? await store : null;
    if (c) try {
      const hit = await c.match(key);
      if (hit && Date.now() - +hit.headers.get("x-kept") < KEEP_MS) return new Uint8Array(await hit.arrayBuffer());
    } catch (e) { /* fetched instead */ }
    const b = await make();
    if (c && b && b.length) c.put(key, new Response(b, { headers: { "x-kept": String(Date.now()), "x-len": String(b.length) } })).catch(() => {});
    return b;
  }
  store.then((c) => {                                       // housekeeping once idle: a week, 250 MB, oldest out first
    if (!c) return;
    (root.requestIdleCallback || setTimeout)(async () => {
      try {
        const rows = [];
        for (const req of await c.keys()) { const r = await c.match(req); if (r) rows.push([req, +r.headers.get("x-kept") || 0, +r.headers.get("x-len") || 0]); }
        rows.sort((p, q) => q[1] - p[1]);
        let total = 0;
        for (const [req, at, len] of rows) { total += len; if (Date.now() - at > KEEP_MS || total > KEEP_MAX) await c.delete(req); }
      } catch (e) { /* next visit */ }
    }, { timeout: 30000 });
  });

  // ───────────────────────── names and stamps ─────────────────────────
  const pad = (n, k = 2) => String(n).padStart(k, "0");
  function minuteStamp(ms) { const d = new Date(ms); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}_${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`; }
  function iso(ms) { return new Date(ms).toISOString().slice(0, 19); }
  const hourStart = (ms) => Math.floor(ms / HOUR) * HOUR, dayStart = (ms) => Math.floor(ms / 864e5) * 864e5;
  /** The trailing number of a camera id: themis21 → 21, rego-652 → 652 (KeogramClient.cameraRank). */
  function cameraRank(cam) { const m = /(\d+)$/.exec(cam); return m ? +m[1] : -1; }
  /** The file for `site` and minute `stamp` in an hour's listing (UCalgaryRawFrameClient.pick): the higher-numbered
   *  camera at a site, then the first name in sort order — never the listing's order. */
  function pick(urls, net, site, stamp) {
    const suffix = net === "rego" ? "_6300.pgm.gz" : "_full.pgm.gz";
    let best = null;
    for (const u of urls) {
      const name = u.slice(u.lastIndexOf("/") + 1);
      if (!name.endsWith(suffix)) continue;
      const p = name.split("_");
      if (p.length < 5 || p[2].toLowerCase() !== site || p[0].length !== 8 || p[1].length !== 4) continue;
      if (stamp && !name.startsWith(stamp + "_")) continue;
      const r = cameraRank(p[3]);
      if (best && (best.rank > r || (best.rank === r && best.name <= name))) continue;
      best = { rank: r, name, url: u };
    }
    return best ? best.url : null;
  }
  async function urlList(dataset, a, b, site, lane = 1) {
    const r = await gated(`${UC_API}?name=${dataset}&start=${iso(a)}&end=${iso(b)}` + (site ? `&site_uid=${site}` : ""),
                          { headers: { Accept: "application/json" }, lane }, 20000);
    const body = new Uint8Array(await r.arrayBuffer());
    count("listings", body.length);
    const urls = (JSON.parse(new TextDecoder().decode(body)).urls || []).filter(u => /^https:\/\/data\.phys\.ucalgary\.ca\//.test(u));
    return urls;
  }

  // ───────────────────────── full frames (UCalgaryRawFrameClient) ─────────────────────────
  const listings = new Map();          // "<dataset>|<hour ms>" → { fetched, final, urls } | Promise
  const KEPT_LISTINGS = 8;
  /** A listing in hand whose newer one did not come: used as it is for LIST_HOLD, then asked for again. (Until 2026-12-22 the page asked at
   *  every redraw of an outage, or offline: 24 times a minute.) */
  const LIST_HOLD = 60e3;
  const held = (old) => { old.hold = Date.now() + LIST_HOLD; return old; }, onHold = (old) => Date.now() < (old.hold || 0);
  /** Every site's files for the hour holding `ms`: one request per network-hour, the last 8 kept. When UCalgary
   *  answers that hour with HTTP 500 the listing is `perSite` (no urls): one site's files can break the whole hour's
   *  listing while each site's own listing still works (THEMIS 2021-03-01 07 UT, checked 2026-12-15). */
  function rawListing(net, ms, lane = 1) {
    const ds = RAW_DATASET[net];
    if (!ds) return Promise.resolve(null);
    const h = hourStart(ms), key = `${ds}|${h}`, now = Date.now(), old = listings.get(key);
    if (old && !(old instanceof Promise) && (old.final || onHold(old) || now - old.fetched < RECENT_TTL)) return Promise.resolve(old);
    if (old instanceof Promise) return old;
    const p = urlList(ds, h, h + HOUR - 1000, undefined, lane).then((urls) => {
      const fetched = Date.now(), l = { fetched, urls, final: fetched - (h + HOUR) >= FINAL_AFTER };
      listings.set(key, l);
      while (listings.size > KEPT_LISTINGS) listings.delete(listings.keys().next().value);
      return l;
    }, (e) => {
      if (e && e.message === "HTTP 500") {
        const fetched = Date.now(), l = { fetched, urls: [], perSite: true, final: fetched - (h + HOUR) >= FINAL_AFTER };
        listings.set(key, l);
        return l;
      }
      if (old) { listings.set(key, held(old)); return old; } listings.delete(key); return null;
    });
    listings.set(key, p);
    return p;
  }
  const siteListings = new Map();      // "<dataset>|<hour ms>|<site>|<asOf>" → urls | null | Promise, for a `perSite` hour
  const siteKept = new Map();          // the same key without asOf → the last urls that came
  const siteFailed = new Map();        // the same key without asOf → { n: failures in a row, until: not asked for before [ms] }
  /** One site's files for the hour holding `ms` (only after the hour's listing failed with HTTP 500), or null. A site that answers with a
   *  server error too is asked for again after 5 minutes, then 10, 20 and 30; after any other failure, in a minute. `asOf`: when the hour itself was asked
   *  for last, while it may still get files: the site's are then asked for anew with it. (Until 2026-12-25 the first answer stood for the visit.)
   *  Where that fails, the last answer is given: `frame` takes a file it names, and says nothing of one it does not. */
  function siteListing(net, site, ms, asOf = "") {
    const ds = RAW_DATASET[net], h = hourStart(ms), of = `${ds}|${h}|${site}`, key = `${of}|${asOf}`, bad = siteFailed.get(of);
    if (siteListings.has(key)) return Promise.resolve(siteListings.get(key));
    const former = () => siteKept.has(of) ? { former: siteKept.get(of) } : null;
    if (bad && Date.now() < bad.until) return Promise.resolve(former());
    const p = urlList(ds, h, h + HOUR - 1000, site).then((urls) => {
      siteFailed.delete(of); siteKept.delete(of); siteKept.set(of, urls);
      while (siteKept.size > 96) siteKept.delete(siteKept.keys().next().value);
      return urls;
    }, (e) => {
      const n = ((bad && bad.n) || 0) + 1, server = /^HTTP 5/.test((e && e.message) || "");
      siteFailed.set(of, { n, until: Date.now() + (server ? Math.min(30, 5 * 2 ** (n - 1)) : 1) * MIN });
      while (siteFailed.size > 200) siteFailed.delete(siteFailed.keys().next().value);
      siteListings.delete(key); return former();
    });
    siteListings.set(key, p);
    while (siteListings.size > 96) siteListings.delete(siteListings.keys().next().value);
    return p;
  }

  /** One turn of the event loop (a message, so a browser does not stretch it to 4 ms as it does nested timers). */
  const nextTask = (typeof MessageChannel === "function" && typeof document !== "undefined")
    ? () => new Promise((res) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); res(); }; c.port2.postMessage(0); })
    : () => new Promise((res) => setTimeout(res, 0));
  /** Just after the next frame, so that what follows holds up only the one after it. (A page in the background draws none: 0.1 s.) */
  const afterFrame = () => (root.requestAnimationFrame ? new Promise((r) => { setTimeout(r, 100); root.requestAnimationFrame(r); }).then(nextTask) : Promise.resolve());
  /** Montages in hand are worked through one at a time, two frames apart. (Three come in every second: all at once they held one frame up for 0.1 s.) */
  let lastTurn = Promise.resolve();
  const myTurn = () => (lastTurn = lastTurn.then(afterFrame).then(afterFrame));
  /** Inflates the start of a .pgm.gz only until the first PGM image is complete. → { bytes, consumed } where
   *  `consumed` estimates the compressed bytes the first image took (within the 8 KB step, rarely below it): a step
   *  is fed only once the inflater has handed over all it made of the steps before, and the bytes fed when the image
   *  completes are scaled by (the image's bytes ÷ the bytes inflated by then). Feeding ahead of the reader overstated
   *  it: every THEMIS site of 2023-03-24 06 UT read 128 KB where 98–114 KB were needed, so the adaptive prefix never
   *  shrank from 160 KB (review of 2026-12-16). */
  async function inflateFirstImage(gz) {
    const SM = root.SkyMosaic;
    const ds = new DecompressionStream("gzip"), w = ds.writable.getWriter(), r = ds.readable.getReader();
    const STEP = 8192, parts = [];
    let fed = 0, n = 0, need = null, stop = false, at = 0, reading = false;
    (async () => {
      while (fed < gz.length && !stop) {
        // the reader waiting and nothing more coming out after a turn of the event loop: the steps fed are all inflated
        for (let k = 0; k < 64 && !stop; k++) { const had = n; await nextTask(); if (reading && n === had) break; }
        if (stop) break;
        const k = Math.min(STEP, gz.length - fed);
        fed += k;
        await w.write(gz.subarray(fed - k, fed));
      }
      if (!stop) await w.close();
    })().catch(() => {});
    const joined = () => { const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
    try {
      for (;;) {
        reading = true;
        const { done, value } = await r.read();
        reading = false;
        if (done) break;
        parts.push(value); n += value.length;
        if (need == null && n >= 64) need = SM.pgmLength(joined());
        if (need != null && n >= need) { at = Math.max(1, Math.min(fed, Math.ceil(fed * need / n))); break; }
        if (n > (2 << 20) + 16384) break;                    // a frame is at most 1024² 16-bit pixels and its header
      }
    } catch (e) { /* a truncated stream: what came before it */ }
    stop = true;
    r.cancel().catch(() => {}); w.abort().catch(() => {});
    return { bytes: joined(), consumed: at || fed };
  }

  const PREFIX_KEY = "helios-live-sky-prefix";
  let prefixUsed = null;
  /** The bytes to ask for after a frame of `net` took `used` (UCalgaryRawFrameClient.adaptivePrefixBytes): 1.15 ×,
   *  in 16 KB steps, 64 KB at least, the network's first prefix at most. */
  function adaptivePrefix(net, used) {
    if (!used) return PREFIX[net];
    const q = 16 << 10, want = Math.ceil(used * 1.15);
    return Math.min(Math.max(Math.ceil(want / q) * q, 64 << 10), PREFIX[net]);
  }
  function prefixFor(net, site) {
    if (!prefixUsed) try { prefixUsed = JSON.parse(localStorage.getItem(PREFIX_KEY) || "{}"); } catch (e) { prefixUsed = {}; }
    return adaptivePrefix(net, prefixUsed[`${net}_${site}`]);
  }
  function notePrefix(net, site, consumed) {
    prefixFor(net, site);
    prefixUsed[`${net}_${site}`] = consumed;
    try { localStorage.setItem(PREFIX_KEY, JSON.stringify(prefixUsed)); } catch (e) { /* private mode */ }
  }

  const frames = new Map(), misses = new Map(), missUntil = new Map();
  /** At most 240 frames and 96 MB of their counts (a REGO frame is 0.5 MB, THEMIS 128 KB), the oldest out first; on a phone and an iPad 24 MB. (js/leo-sky.js holds
   *  the ones that it draws itself, these and the montages: what goes here is read again from the browser's own copy.) */
  const HAND = !!(root.HsoDevice && root.HsoDevice.hand), MAX_FRAMES = 240, MAX_FRAME_BYTES = (HAND ? 24 : 96) << 20;
  const frameSize = new Map();
  let frameBytes = 0;
  function dropFrame(key) { frames.delete(key); frameBytes -= frameSize.get(key) || 0; frameSize.delete(key); }
  function trimFrames() {
    for (const key of frames.keys()) { if (frames.size <= MAX_FRAMES && frameBytes <= MAX_FRAME_BYTES) break; dropFrame(key); }
  }
  const frameKey = (net, site, ms) => `${net}_${site}_${minuteStamp(ms)}`;
  /** `site`'s first frame of the UT minute holding `ms`: SkyMosaic.parseFirstPGM's answer plus { site, file, net },
   *  or null (frameMiss(net, site, ms) says why). `opts.signal` drops the request while it still waits for the gate. */
  function frame(net, site, ms, opts = {}) {
    site = String(site).toLowerCase();
    if (!RAW_DATASET[net] || !/^[a-z]{4}$/.test(site)) return Promise.resolve(null);
    const m0 = Math.floor(ms / MIN) * MIN, key = frameKey(net, site, m0);
    if (frames.has(key)) return frames.get(key);
    const until = missUntil.get(key);
    if (until && Date.now() < until) return Promise.resolve(null);
    const p = (async () => {
      const hour = await rawListing(net, m0);
      if (!hour) { misses.set(key, "transient"); return null; }
      const urls = hour.perSite ? await siteListing(net, site, m0, hour.final ? "" : hour.fetched) : hour.urls;
      if (!urls) { misses.set(key, "transient"); return null; }
      const url = pick(urls.former || urls, net, site, minuteStamp(m0));
      if (!url && urls.former) { misses.set(key, "transient"); return null; }
      if (!url) {                                           // a final hour's "no file" is held 30 min; a recent one until it is listed again
        missUntil.set(key, hour.final ? Date.now() + MISSING_HOLD : hour.fetched + RECENT_TTL);
        misses.set(key, hour.final ? "notFound" : "transient");
        return null;
      }
      const file = url.slice(url.lastIndexOf("/") + 1), settled = Date.now() - m0 > SETTLED_AFTER;
      let want = prefixFor(net, site);
      for (let k = 0; k < 2; k++) {
        let gz;
        try {
          // the prefix length goes in the query: the Cache API ignores a "#…" part when matching, so a short prefix
          // kept earlier came back for the longer retry and the frame was "not found" (storm nights, 2026-12-15)
          gz = await keptBytes(`${url}?prefix=${want}`, settled, async () => {
            const r = await gated(url, { headers: { Range: `bytes=0-${want - 1}` }, signal: opts.signal, lane: opts.lane }, 30000);
            const b = new Uint8Array(await r.arrayBuffer());
            count("frames", b.length);
            return b.length > want + 1024 ? b.subarray(0, want) : b;   // a server that ignored the range: only the start
          });
        } catch (e) {
          misses.set(key, e.kind || "transient");
          if (e.kind === "notFound") missUntil.set(key, Date.now() + MISSING_HOLD);
          return null;
        }
        const { bytes, consumed } = await inflateFirstImage(gz);
        const f = root.SkyMosaic.parseFirstPGM(bytes);
        if (f) {
          misses.delete(key); missUntil.delete(key);
          notePrefix(net, site, consumed);
          return Object.assign(f, { net, site, file, minute: m0 });
        }
        if (gz.length < want) break;                          // the whole file came back and still no frame
        want *= 2;
      }
      missUntil.set(key, Date.now() + MISSING_HOLD);
      misses.set(key, "notFound");
      return null;
    })().then((f) => {
      if (frames.get(key) !== p) { if (f) onChange(); return f; }      // pushed out while it loaded: handed over, not kept
      if (!f) { dropFrame(key); return null; }
      const n = f.counts ? f.counts.byteLength : 0;
      frameSize.set(key, n); frameBytes += n;
      trimFrames();
      onChange();
      return f;
    }, () => { if (frames.get(key) === p) dropFrame(key); misses.set(key, "transient"); return null; });
    frames.set(key, p);
    trimFrames();
    return p;
  }
  /** After frame(...) answered null for the same camera-minute: "transient" (worth asking again within a minute),
   *  "notFound" (an answer: held 30 min) or "cancelled" (dropped before it was sent). */
  const frameMiss = (net, site, ms) => misses.get(frameKey(net, String(site).toLowerCase(), Math.floor(ms / MIN) * MIN));

  // ───────────────────────── hourly montages (KeogramClient) ─────────────────────────
  const montageDays = new Map();       // "<dataset>|<day ms>" → { fetched, recent, bySite } | Promise
  /** How long a listing of the UT day `d` that may still grow stands [ms]: 5 minutes until an hour after the day (a camera that starts in its last ten
   *  minutes is posted after 00 UT, and its list was asked for at 00:18), then 21; REGO's 5 until 3 hours after the day, as its files come 1 to 2 hours
   *  late. It is one request for all of a network's cameras. (For some hours of 2026-12-22 it was 21 from :40 to the full hour, as if no new file came
   *  then. A file is on the web minutes after it is written: RESU's of 22:10:05 came between 22:17:35 and 22:21:06. With a night simulated so, an
   *  evening's first picture came at 01:40 and was found at 01:57.) */
  const listTTL = (net, d, now) => ((net === "rego" ? now < d + 864e5 + FINAL_AFTER : now < d + 864e5 + HOUR) ? 5 : 21) * MIN;
  /** In how many ms the listing in hand of the UT day holding `ms` is due again (`montageList` asks for it then), or Infinity: it is settled, on its
   *  way, or not in hand. One that could not be had anew is due when its hold ends. */
  const listingDue = (net, ms) => dueIn(montageDays.get(`${MONTAGE_DATASET[net]}|${dayStart(ms)}`), listTTL(net, dayStart(ms), Date.now()));
  const dueIn = (o, ttl, now = Date.now()) => (!o || o instanceof Promise || !o.recent ? Infinity : Math.max(0, (onHold(o) ? o.hold : o.fetched + ttl) - now));
  /** Every site's hourly montages of the UT day holding `ms`, from one listing: { site: { hour: url } }, or null. A listing in hand from before
   *  `told` [ms], when another network's file told of a new hour, is asked for again. */
  function montageList(net, ms, told = 0, lane = 1) {
    const ds = MONTAGE_DATASET[net];
    if (!ds) return Promise.resolve(null);
    const d = dayStart(ms), key = `${ds}|${d}`, old = montageDays.get(key), now = Date.now();
    if (old && !(old instanceof Promise) && (!old.recent || onHold(old) || (now - old.fetched < listTTL(net, d, now) && old.fetched >= told))) return Promise.resolve(old.bySite);
    if (old instanceof Promise) return old.then(o => o && o.bySite);
    const p = urlList(ds, d, d + 864e5 - 1000, undefined, lane).then((urls) => {
      const bySite = {};
      for (const u of urls) {
        const name = u.slice(u.lastIndexOf("/") + 1), p2 = name.split("_");
        if (p2.length < 5 || !/^\d{8}$/.test(p2[0]) || !/^\d\d$/.test(p2[1]) || !/montage/.test(name)) continue;
        const site = p2[2].toLowerCase(), hour = +p2[1];
        if (!/^[a-z]{4}$/.test(site) || hour > 23) continue;
        const slot = (bySite[site] = bySite[site] || {});
        const had = slot[hour];                               // two cameras: the higher-numbered unit, then the first name
        if (had) {
          const hn = had.slice(had.lastIndexOf("/") + 1), hr = cameraRank(hn.split("_")[3]), r = cameraRank(p2[3]);
          if (hr > r || (hr === r && hn <= name)) continue;
        }
        slot[hour] = u;
      }
      const o = { fetched: Date.now(), recent: Date.now() - (d + 864e5) < 36 * HOUR, bySite };
      montageDays.set(key, o);
      if (montageDays.size > 16) montageDays.delete(montageDays.keys().next().value);
      return o;
    }, () => { if (old) { montageDays.set(key, held(old)); return old; } montageDays.delete(key); return null; });
    montageDays.set(key, p);
    return p.then(o => o && o.bySite);
  }
  // ───────────────────────── daily keograms (KeogramClient.dailyKeograms, the keogram window) ─────────────────────────
  const KEOGRAM_DATASET = { themis: "THEMIS_ASI_DAILY_KEOGRAM_JPG", rego: "REGO_DAILY_KEOGRAM_JPG",
                            trexRGB: "TREX_RGB_DAILY_KEOGRAM", smile: "SMILE_ASI_DAILY_KEOGRAM" };
  const keogramDays = new Map(), KEOGRAM_TTL = 21 * MIN;       // "<dataset>|<day ms>" → { fetched, recent, bySite } | Promise
  /** `listingDue`, of the day's keograms. (js/hso-live.js took one that could not be had anew for an answer, and asked again 21 minutes later.) */
  const keogramsDue = (net, ms) => dueIn(keogramDays.get(`${KEOGRAM_DATASET[net]}|${dayStart(ms)}`), KEOGRAM_TTL);
  /** "20240511__atha_themis02_full-keogram.pgm.jpg" → { day, site, rank }, or null. */
  function keogramName(name) {
    const m = /^(\d{8})__([a-z0-9]{4})_([^_]+)_.*keogram/i.exec(name);
    return m ? { day: m[1], site: m[2].toLowerCase(), rank: cameraRank(m[3]) } : null;
  }
  /** A listing's keograms for the day `ymd` ("20240511"), one per site: the higher-numbered camera unit, then the first
   *  name (KeogramClient.bySite). The page's own listing (hso-live.js) uses it too, so the two never disagree. */
  function keogramBySite(urls, ymd) {
    const bySite = {}, rank = {};
    for (const u of urls) {
      const name = u.slice(u.lastIndexOf("/") + 1), k = keogramName(name);
      if (!k || k.day !== ymd) continue;
      const had = bySite[k.site];
      if (had && (rank[k.site] > k.rank || (rank[k.site] === k.rank && had.slice(had.lastIndexOf("/") + 1) <= name))) continue;
      bySite[k.site] = u; rank[k.site] = k.rank;
    }
    return bySite;
  }
  /** Every site's daily keogram for the UT day holding `ms`, from one listing: { site: url }, or null when UCalgary did
   *  not answer. Two cameras at a site: the higher-numbered unit, then the first name (as the montages). A day less than
   *  36 h past its end is asked again after 21 min: a day's files are posted while it goes on, and some hours after it. */
  function keogramList(net, ms, lane = 1) {
    const ds = KEOGRAM_DATASET[net];
    if (!ds) return Promise.resolve(null);
    const d = dayStart(ms), key = `${ds}|${d}`, old = keogramDays.get(key), now = Date.now();
    if (old && !(old instanceof Promise) && (!old.recent || onHold(old) || now - old.fetched < KEOGRAM_TTL)) return Promise.resolve(old.bySite);
    if (old instanceof Promise) return old.then(o => o && o.bySite);
    const ymd = new Date(d).toISOString().slice(0, 10).replace(/-/g, "");
    const p = urlList(ds, d, d + 864e5 - 1000, undefined, lane).then((urls) => {
      const bySite = keogramBySite(urls, ymd);
      const o = { fetched: Date.now(), recent: Date.now() - (d + 864e5) < 36 * HOUR, bySite };
      keogramDays.set(key, o);
      if (keogramDays.size > 32) keogramDays.delete(keogramDays.keys().next().value);
      return o;
    }, () => { if (old) { keogramDays.set(key, held(old)); return old; } keogramDays.delete(key); return null; });
    keogramDays.set(key, p);
    return p.then(o => o && o.bySite);
  }
  /** A listing the page already holds (hso-live.js reads the four for the moment's day), kept as if asked here so the
   *  keogram window does not ask again. */
  function seedKeogramList(net, ms, bySite) {
    const ds = KEOGRAM_DATASET[net];
    if (!ds || !bySite) return;
    const d = dayStart(ms), key = `${ds}|${d}`;
    if (!keogramDays.has(key)) keogramDays.set(key, { fetched: Date.now(), recent: Date.now() - (d + 864e5) < 36 * HOUR, bySite: Object.assign({}, bySite) });
  }
  /** One daily keogram image through the gate → Blob. Throws a Miss (kind "cancelled" when `signal` dropped it). */
  async function keogramImage(url, signal) {
    if (!/^https:\/\/data\.phys\.ucalgary\.ca\//.test(url)) throw new Miss("notFound", "not a UCalgary file");
    const r = await gated(url, mayChange(url) ? { signal, cache: "no-cache" } : { signal }, 30000);
    const blob = await r.blob();
    count("keograms", blob.size);
    return blob;
  }

  const montages = new Map(), montageMisses = new Map(), unreadable = new Set();
  /** At most 160 montages and 64 MB of their pixels (THEMIS ~1 MB, TREx RGB ~1.4 MB each), the oldest hours out first; on a phone and an iPad 6 MB. */
  const MAX_MONTAGES = 160, MAX_MONTAGE_BYTES = (HAND ? 6 : 64) << 20;
  const montageSize = new Map();
  let montageBytes = 0;
  /** A request waiting in a later lane goes to the first: its montage is wanted now. */
  function hurry(url) {
    for (const lane of [second, third]) { const k = lane.findIndex(x => x.url === url); if (k >= 0) waiting.push(...lane.splice(k, 1)); }
  }
  function dropMontage(url) { montages.delete(url); montageBytes -= montageSize.get(url) || 0; montageSize.delete(url); }
  function trimMontages() {
    for (const url of montages.keys()) { if (montages.size <= MAX_MONTAGES && montageBytes <= MAX_MONTAGE_BYTES) break; dropMontage(url); }
  }
  /** Whether a montage or a daily keogram may still be written anew: its hour (…/2026/12/22/<camera>/ut06/…) or its day (…/2026/12/22/<camera>/…)
   *  ended less than three hours ago, REGO's less than 48. The browser then asks whether its own copy is the newest. (Left to itself it reuses
   *  a copy for a tenth of the file's age: at 06:42 UT on 2026-12-22 it gave minutes 0–9 of ten cameras that had been posted to minute 29.
   *  RESU's REGO files were written anew 6 h 12 min to 35 h 48 min after their hour, its keograms 10 h 15 min and 35 h 47 min after their day. A file
   *  that has not changed is answered with a 304, without its bytes.) */
  function mayChange(url) {
    const d = /\/(\d{4})\/(\d\d)\/(\d\d)\/([^/]+)\/(?:ut(\d\d)\/)?[^/]*$/.exec(url);
    return !!d && Date.now() - Date.UTC(+d[1], +d[2] - 1, +d[3], +(d[5] || 0)) - (d[5] ? HOUR : 864e5) < (/_rego/i.test(d[4]) ? 48 * HOUR : FINAL_AFTER);
  }
  /** One montage's file: { blob, tag: what tells two versions of it apart, at: when it came [ms] }. */
  async function montageFile(url, init) {
    const r = await gated(url, mayChange(url) ? { ...init, cache: "no-cache" } : init, 30000), blob = await r.blob();
    count("montages", blob.size);
    return { blob, tag: `${r.headers.get("last-modified") || ""}|${blob.size}`, at: Date.now() };
  }
  async function decoded({ blob, tag, at }) {
    await myTurn();
    const bmp = await createImageBitmap(blob);
    const c = (typeof OffscreenCanvas !== "undefined") ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement("canvas"), { width: bmp.width, height: bmp.height });
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    const rgba = g.getImageData(0, 0, bmp.width, bmp.height).data;
    const out = { w: bmp.width, h: bmp.height, rgba, tileW: bmp.width / 10, tileH: bmp.height / 6, tag, at };
    if (bmp.close) bmp.close();
    await afterFrame();                                     // what the caller works out of it takes as long again, and then the camera is drawn
    return out;
  }
  /** An hour's montage asked for again: UCalgary writes the running hour's anew as it fills. The browser asks whether the file has
   *  changed. The new one, the one in hand when it has not, or null when it did not come (the one in hand stays). `tag`: of the version that the caller
   *  has. Where it is still that one and is not in hand here, the answer has no pixels: { tag, at }. */
  async function montageAgain(url, signal, lane = 2, tag = null) {
    if (!/^https:\/\/data\.phys\.ucalgary\.ca\//.test(url)) return null;
    const had = await (montages.get(url) || null);
    let m = null;
    try { const got = await montageFile(url, { signal, lane, cache: "no-cache" }); if (!had && tag && tag === got.tag) return { tag, at: got.at }; m = had && had.tag === got.tag ? had : await decoded(got); m.at = got.at; } catch (e) { return null; }
    if (m !== had) {
      dropMontage(url);
      montages.set(url, Promise.resolve(m)); montageSize.set(url, m.rgba.byteLength); montageBytes += m.rgba.byteLength;
      trimMontages();
      onChange();
    }
    return m;
  }
  /** A montage decoded once: { w, h, rgba (Uint8ClampedArray), tileW, tileH } — 10 × 6 one-minute tiles — or null
   *  (montageMiss(url) says why). `signal` drops the request while it waits for the gate or downloads. A failure
   *  anywhere (the request, the body, the decoding) answers null and is not kept, so the montage is asked again. `lane`: the
   *  gate's (1, 2 or 3). */
  function montage(url, signal, lane = 1) {
    if (!/^https:\/\/data\.phys\.ucalgary\.ca\//.test(url)) return Promise.resolve(null);
    if (montages.has(url)) return montages.get(url);
    const p = (async () => {
      let got;
      try { got = await montageFile(url, { signal, lane }); } catch (e) {
        montageMisses.set(url, (e && e.kind) || (signal && signal.aborted ? "cancelled" : "transient"));
        return null;
      }
      montageMisses.delete(url);
      try { return await decoded(got); } catch (e) {
        // a body that does not decode was cut short, or is not a JPEG: asked once more, then held as a file that is not there (it was
        // downloaded again at every retry)
        montageMisses.set(url, unreadable.has(url) ? "notFound" : "transient"); unreadable.add(url);
        return null;
      }
    })().catch(() => null).then((m) => {
      if (montages.get(url) !== p) { if (m) onChange(); return m; }   // pushed out while it loaded: handed over, not kept
      if (!m) { dropMontage(url); return null; }
      montageSize.set(url, m.rgba.byteLength); montageBytes += m.rgba.byteLength;
      trimMontages();
      onChange();
      return m;
    });
    montages.set(url, p);
    trimMontages();
    return p;
  }

  // ───────────────────────── geometry and calibration (the site's own prepared files) ─────────────────────────
  // A file of the site's own: a 404 is an answer (null, kept for the session); anything else that fails (the network,
  // another status) throws a transient Miss and is not kept, so it is asked again.
  const skymapFiles = new Map(), lookups = new Map();
  const ymdOf = (ms) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, "");
  async function asset(path, json) {
    let r;
    try { r = await fetch(path); } catch (e) { throw new Miss("transient", (e && e.message) || "network"); }
    if (r.status === 404) return null;
    if (!r.ok) throw new Miss("transient", `HTTP ${r.status}`);
    try { return json ? await r.json() : await r.arrayBuffer(); } catch (e) { throw new Miss("transient", "body cut short"); }
  }
  /** Keeps `make()`'s promise in `map` under `key` unless it fails. */
  function keepUnlessFailed(map, key, make) {
    if (!map.has(key)) {
      const p = make();
      map.set(key, p);
      p.catch(() => { if (map.get(key) === p) map.delete(key); });
    }
    return map.get(key);
  }
  const indexMap = new Map();
  function index(net) { return keepUnlessFailed(indexMap, net, () => asset(`${ASSETS}/${net}.json`, true).then(j => j || {})); }
  /** The installation row in force for `site` at `ms` (the row whose [start, end] holds the day, latest start first;
   *  else the latest that started before it) → [start, end, file, meta] or null. */
  async function installation(net, site, ms) {
    const list = (await index(net))[site] || [], ymd = ymdOf(ms);
    let pickRow = null;
    for (const row of list) if (row[0] <= ymd && (row[1] === "+" || row[1] >= ymd) && (!pickRow || row[0] >= pickRow[0])) pickRow = row;
    if (!pickRow) for (const row of list) if (row[0] <= ymd && (!pickRow || row[0] >= pickRow[0])) pickRow = row;
    return pickRow;
  }
  /** A skymap file → its lookup, or null when it does not decode. It takes 75 ms: a worker does it (js/skymosaic.js again, by the address the page has
   *  it from), and this thread where there is none, or it broke. (Three files in at once stopped the page for 0.15 s; Safari for longer.) */
  let maker = null, jobs = 0;
  const making = new Map();                                 // job → { res, here: does it on this thread }
  function table(buf, meta, opts) {
    const here = () => { try { const SM = root.SkyMosaic; return SM.lookup(SM.decodeSkymap(buf, meta), opts); } catch (e) { return null; } };
    if (maker === null) {
      const from = typeof Worker === "function" && typeof document !== "undefined" && document.querySelector('script[src*="js/skymosaic.js"]');
      try { maker = !!from && new Worker(from.src); } catch (e) { maker = false; }
      if (maker) {
        maker.onmessage = ({ data: { id, l } }) => { const j = making.get(id); making.delete(id); if (j) j.res(l); };
        maker.onerror = async () => { maker = false; for (const [id, j] of [...making]) { making.delete(id); await myTurn(); j.res(j.here()); } };
      }
    }
    return maker ? new Promise((res) => { making.set(++jobs, { res, here }); maker.postMessage({ id: jobs, buf, meta, opts }); }) : here();
  }
  /** The camera's lookup (SkyMosaic.lookup) at `ms`: built once per installation and minimum elevation. → the lookup,
   *  or null (an answer: no installation, no skymap file, or one that does not decode); throws a transient Miss when
   *  the index or the skymap could not be read (asked again). */
  async function lookupFor(net, site, ms, opts = {}) {
    const row = await installation(net, site, ms);
    if (!row) return null;
    const [, , file, meta] = row, SM = root.SkyMosaic;
    const minEl = opts.minElevationDeg ?? SM.minElevationDeg(net);
    // by network and file: the same name is in two networks (atha_20230115 is THEMIS and TREx RGB)
    const fk = `${net}/${file}`;
    return keepUnlessFailed(lookups, `${fk}|${minEl}`, () => keepUnlessFailed(skymapFiles, fk, () => asset(`${ASSETS}/${fk}`)).then(async (buf) => {
      if (!buf) return null;
      count("skymaps", buf.byteLength);
      const l = await table(buf, meta, Object.assign({ site, file }, opts, { minElevationDeg: minEl }));
      if (l) {
        // the id names the network too: THEMIS ATHA and TREx RGB ATHA share a skymap file name, and the GPU keeps
        // lookups by id, so after White light → Color TREx RGB ATHA was drawn through THEMIS's lookup (review of
        // 2026-12-16)
        l.id = `${net}/${l.id}`;
        l.network = net; l.installation = { start: row[0], end: row[1], lat: meta.lat, lon: meta.lon };
      }
      return l;
    }));
  }
  const regoIndex = new Map(), regoFlats = new Map();
  /** A flat field as stored by prepare_asi_mosaic.py: float32, or "u16log" — uint16 little-endian codes in the raw
   *  frame's pixel order, 0 for zero, else exp(lo + (q − 1)(hi − lo)/65534) (2.6e-5 relative at worst). */
  function decodeFlat(buf, enc) {
    if (enc === "f32") return new Float32Array(buf);
    if (!enc || enc.name !== "u16log" || !isFinite(enc.lo) || !isFinite(enc.hi)) return null;
    const dv = new DataView(buf), n = buf.byteLength >> 1, out = new Float32Array(n), k = (enc.hi - enc.lo) / 65534;
    for (let i = 0; i < n; i++) { const q = dv.getUint16(2 * i, true); out[i] = q ? Math.exp(enc.lo + (q - 1) * k) : 0; }
    return out;
  }
  /** REGO camera `serial`'s calibration at `ms`: { flat (Float32Array 512²), rayleighsPerDNPerSecond, file, from,
   *  early } or null. A date before the camera's first published calibration takes that first one (`early`): RANK's
   *  camera 15651 has files only from 2021-09-08, yet UCalgary's own 2020 REGO grid mosaics show it in rayleighs
   *  at that file's values (checked 2026-12-15 on three 2020 nights). Throws a transient Miss when the index or the
   *  flat field could not be read (not kept: asked again). */
  async function regoCal(serial, ms) {
    const idx = await keepUnlessFailed(regoIndex, "", () => asset(`${ASSETS}/rego-cal.json`, true).then(j => j || {}));
    const rows = idx[String(serial)] || (idx.serials && idx.serials[String(serial)]) || [], ymd = ymdOf(ms);
    let row = null, early = false;
    for (const r of rows) if (r[0] <= ymd && (r[1] === "+" || r[1] >= ymd) && (!row || r[0] >= row[0])) row = r;
    if (!row && Array.isArray(rows) && rows.length) {
      const first = rows.reduce((a, b) => (b[0] < a[0] ? b : a));
      if (ymd < first[0]) { row = first; early = true; }
    }
    if (!row) return null;
    const [, , file, rper] = row, enc = idx.enc || "f32";
    const flat = await keepUnlessFailed(regoFlats, file, () => asset(`${ASSETS}/rego-cal/${file}`).then((buf) => {
      if (!buf) return null;
      count("calibration", buf.byteLength);
      try { return decodeFlat(buf, enc); } catch (e) { return null; }
    }));
    return flat ? { flat, rayleighsPerDNPerSecond: rper, file, from: row[0], early } : null;
  }

  // ───────────────────────── cloud verdicts (AuroraXCloudClient) ─────────────────────────
  const CLOUDY = "classified as cloudy", CLEAR = "classified as not cloudy";
  const THEMIS_KEYS = ["ucalgary_themis_cloud_ml_v2", "ucalgary_themis_cloud_ml_v1"], TREX_KEYS = ["ucalgary_trexrgb_cloud_ml_v1"];
  const clouds = new Map(), cloudFailed = new Map();
  const sleep = (s) => new Promise(r => setTimeout(r, s * 1000));
  /** The hour's records → { start, verdicts: { "themis:gill": { minute: { cloudy, confidence } } } }. */
  function parseClouds(json, start) {
    const out = {};
    for (const r of json.result || []) {
      const ds = r.data_source || {}, name = ds.display_name, meta = r.metadata;
      if (typeof name !== "string" || !meta || typeof r.epoch !== "string") continue;
      const program = ds.program || (name.startsWith("THEMIS-ASI ") ? "themis-asi" : name.startsWith("TREx RGB ") ? "trex" : "");
      let net, keys;
      if (program === "themis-asi") { net = "themis"; keys = THEMIS_KEYS; } else if (program === "trex" && name.startsWith("TREx RGB ")) { net = "trexRGB"; keys = TREX_KEYS; } else continue;
      const code = name.split(" ").pop().toLowerCase();
      if (!/^[a-z]{4}$/.test(code)) continue;
      const t = Date.parse(r.epoch.slice(0, 19) + "Z"), minute = Math.floor((t - start) / MIN);
      if (!(minute >= 0 && minute < 60)) continue;
      const k = keys.find(k2 => meta[k2] === CLOUDY || meta[k2] === CLEAR);
      if (!k) continue;
      const conf = meta[k + "_confidence"];
      ((out[`${net}:${code}`] = out[`${net}:${code}`] || {}))[minute] = { cloudy: meta[k] === CLOUDY, confidence: typeof conf === "number" ? conf : null };
    }
    return { start, verdicts: out };
  }
  /** The cloud verdicts of the UT hour holding `ms` (three requests: search, a status read or more, data), or null
   *  (asked again after 5 min). The caller keeps to one search in flight. */
  function cloudHour(ms) {
    const start = hourStart(ms);
    if (clouds.has(start)) return clouds.get(start);
    const f = cloudFailed.get(start);
    if (f && Date.now() - f < CLOUD_RETRY) return Promise.resolve(null);
    const p = (async () => {
      const body = JSON.stringify({ data_sources: { ephemeris_metadata_filters: {}, instrument_types: ["panchromatic ASI", "RGB ASI"], platforms: [], programs: ["themis-asi", "trex"] },
                                    end: iso(start + HOUR - MIN), start: iso(start) });
      const posted = await gated(`${AX}/search`, { method: "POST", headers: { "Content-Type": "application/json" }, body }, 30000);
      const loc = posted.headers.get("location");
      if (posted.status !== 202 || !loc) throw new Error("no search");
      const req = new URL(loc, `${AX}/search`).href;
      if (!allowed(req)) throw new Error("search moved off AuroraX");
      let ready = false;
      for (const wait of CLOUD_POLLS) {
        await sleep(wait);
        const s = await (await gated(req, { headers: { Accept: "application/json" } }, 20000)).json();
        const sr = s && s.search_result;
        if (!sr || sr.error_condition === true) throw new Error("search failed");
        if (sr.data_uri) { ready = true; break; }
      }
      if (!ready) throw new Error("search not ready");
      const d = await gated(`${req}/data`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: '{"data_source": {"display_name": true, "program": true}, "epoch": true, "metadata": true}' }, 60000);
      const buf = new Uint8Array(await d.arrayBuffer());
      count("clouds", buf.length);
      return parseClouds(JSON.parse(new TextDecoder().decode(buf)), start);
    })().then((b) => { cloudFailed.delete(start); onChange(); return b; }, () => { clouds.delete(start); cloudFailed.set(start, Date.now()); return null; });
    clouds.set(start, p);
    while (clouds.size > 96) clouds.delete(clouds.keys().next().value);
    return p;
  }
  const api = {
    NETWORKS: ["themis", "rego", "trexRGB", "smile"],
    configure(o) { if (o.onBytes) onBytes = o.onBytes; if (o.onChange) onChange = o.onChange; },
    rawListing, frame, frameMiss, montageList, listingDue, montage, montageAgain, montageMiss: (url) => montageMisses.get(url),
    keogramList, keogramsDue, seedKeogramList, keogramImage, keogramBySite,
    installation, lookupFor, regoCal, cloudHour,
    hurry,
    resting: () => ({ ucalgary: Math.max(0, rest.ucalgary - Date.now()), aurorax: Math.max(0, rest.aurorax - Date.now()) }),
    stats: () => JSON.parse(JSON.stringify(stats)),
    _test: { pick, cameraRank, keogramName, minuteStamp, parseClouds, inflateFirstImage, decodeFlat, adaptivePrefix, gated, retryAfterS,
             sizes: () => ({ frames: frames.size, frameBytes, montages: montages.size, montageBytes }) },
  };
  root.LeoSkyData = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

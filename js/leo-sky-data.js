/* The LEO view's all-sky-camera data, as Helios fetches it (MMSTrackerCore: UCalgaryGate, UCalgaryRawFrameClient,
 * KeogramClient's hourly montages, UCalgarySkymapClient, AuroraXCloudClient; docs/AURORA.md "Mosaic, round 5" to the
 * review of 2026-12-12). Every request goes through one gate, so the page is as gentle with UCalgary as the app:
 *
 *   - at most 3 requests in flight and 3 started in any second, shared by UCalgary's servers and AuroraX;
 *   - a 429, or a 503 with Retry-After, rests that service alone (UCalgary's images, or AuroraX) for the time asked;
 *   - a full frame is one ranged GET of the start of its .pgm.gz (THEMIS 160 KB, REGO 448 KB; then 1.15 × what the
 *     site's last frame took, in 16 KB steps, 64 KB at least), inflated only until the first PGM image is complete;
 *   - the files of a network-hour come from ONE listing request (an hour less than 3 h old is asked again after
 *     5 min, as files are posted late); the hourly montages of a network-day from one listing;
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
  const starts = [], waiting = [], rest = { ucalgary: 0, aurorax: 0 };
  const service = (url) => (/^https:\/\/api\.aurorax\.space\//.test(url) ? "aurorax" : "ucalgary");
  const allowed = (url) => /^https:\/\/(api|data)\.phys\.ucalgary\.ca\//.test(url) || /^https:\/\/api\.aurorax\.space\//.test(url);
  function pump() {
    const now = Date.now();
    while (starts.length && now - starts[0] >= 1000) starts.shift();
    while (waiting.length && inflight < MAX_INFLIGHT && starts.length < MAX_PER_SECOND) {
      const go = waiting.shift();
      inflight++; starts.push(now);
      go();
    }
    if (waiting.length && inflight < MAX_INFLIGHT) setTimeout(pump, Math.max(5, 1000 - (now - starts[0])));
  }
  class Miss extends Error { constructor(kind, why) { super(why); this.kind = kind; } }   // kind: "transient" | "notFound"
  /** One request through the gate: resolves to the Response (ok, or an answer the caller reads), or throws a Miss. */
  function gated(url, init = {}, wait = 30000) {
    if (!allowed(url)) return Promise.reject(new Miss("notFound", "not a UCalgary URL"));
    const svc = service(url);
    if (Date.now() < rest[svc]) return Promise.reject(new Miss("transient", `${svc} resting`));
    if (init.signal && init.signal.aborted) return Promise.reject(new Miss("cancelled", "no longer wanted"));
    return new Promise((res, rej) => {
      waiting.push(async () => {
        // a request no longer wanted while it waited for its turn is dropped, not sent (AuroraOverlayModel.cancelMontages)
        if (init.signal && init.signal.aborted) { inflight--; starts.pop(); pump(); rej(new Miss("cancelled", "no longer wanted")); return; }
        const ac = new AbortController(), timer = setTimeout(() => ac.abort(), wait);
        if (init.signal) init.signal.addEventListener("abort", () => ac.abort(), { once: true });
        stats.requests++;
        try {
          const r = await fetch(url, Object.assign({}, init, { signal: ac.signal }));
          if (r.status === 429 || (r.status === 503 && r.headers.get("retry-after"))) {
            const s = +r.headers.get("retry-after");
            rest[svc] = Date.now() + 1000 * (isFinite(s) && s > 0 ? Math.min(s, 600) : 30);
            stats.refused++;
            throw new Miss("transient", `HTTP ${r.status}`);
          }
          if (r.status === 404) throw new Miss("notFound", "HTTP 404");
          if (!r.ok && r.status !== 206 && r.status !== 202) throw new Miss("transient", `HTTP ${r.status}`);
          res(r);
        } catch (e) {
          rej(e instanceof Miss ? e : new Miss(init.signal && init.signal.aborted ? "cancelled" : "transient", e && e.message || "network"));
        } finally {
          clearTimeout(timer); inflight--; pump();
        }
      });
      pump();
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
  async function urlList(dataset, a, b, site) {
    const r = await gated(`${UC_API}?name=${dataset}&start=${iso(a)}&end=${iso(b)}` + (site ? `&site_uid=${site}` : ""),
                          { headers: { Accept: "application/json" } }, 20000);
    const body = new Uint8Array(await r.arrayBuffer());
    count("listings", body.length);
    const urls = (JSON.parse(new TextDecoder().decode(body)).urls || []).filter(u => /^https:\/\/data\.phys\.ucalgary\.ca\//.test(u));
    return urls;
  }

  // ───────────────────────── full frames (UCalgaryRawFrameClient) ─────────────────────────
  const listings = new Map();          // "<dataset>|<hour ms>" → { fetched, final, urls } | Promise
  const KEPT_LISTINGS = 8;
  /** Every site's files for the hour holding `ms`: one request per network-hour, the last 8 kept. When UCalgary
   *  answers that hour with HTTP 500 the listing is `perSite` (no urls): one site's files can break the whole hour's
   *  listing while each site's own listing still works (THEMIS 2021-03-01 07 UT, checked 2026-12-15). */
  function rawListing(net, ms) {
    const ds = RAW_DATASET[net];
    if (!ds) return Promise.resolve(null);
    const h = hourStart(ms), key = `${ds}|${h}`, now = Date.now(), old = listings.get(key);
    if (old && !(old instanceof Promise) && (old.final || now - old.fetched < RECENT_TTL)) return Promise.resolve(old);
    if (old instanceof Promise) return old;
    const p = urlList(ds, h, h + HOUR - 1000).then((urls) => {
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
      if (old) { listings.set(key, old); return old; } listings.delete(key); return null;
    });
    listings.set(key, p);
    return p;
  }
  const siteListings = new Map();      // "<dataset>|<hour ms>|<site>" → urls | null | Promise, for a `perSite` hour
  /** One site's files for the hour holding `ms` (only after the hour's listing failed with HTTP 500). */
  function siteListing(net, site, ms) {
    const ds = RAW_DATASET[net], h = hourStart(ms), key = `${ds}|${h}|${site}`;
    if (siteListings.has(key)) return Promise.resolve(siteListings.get(key));
    const p = urlList(ds, h, h + HOUR - 1000, site).catch(() => { siteListings.delete(key); return null; });
    siteListings.set(key, p);
    while (siteListings.size > 96) siteListings.delete(siteListings.keys().next().value);
    return p;
  }

  /** Inflates the start of a .pgm.gz only until the first PGM image is complete. → { bytes, consumed } where
   *  `consumed` is the compressed bytes offered by then (8 KB steps: an upper bound within a step). */
  async function inflateFirstImage(gz) {
    const SM = root.SkyMosaic;
    const ds = new DecompressionStream("gzip"), w = ds.writable.getWriter(), r = ds.readable.getReader();
    const STEP = 8192, parts = [];
    let fed = 0, n = 0, need = null, stop = false, at = 0;
    (async () => {
      while (fed < gz.length && !stop) { const k = Math.min(STEP, gz.length - fed); fed += k; await w.write(gz.subarray(fed - k, fed)); }
      if (!stop) await w.close();
    })().catch(() => {});
    const joined = () => { const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
    try {
      for (;;) {
        const { done, value } = await r.read();
        if (done) break;
        parts.push(value); n += value.length;
        if (need == null && n >= 64) need = SM.pgmLength(joined());
        if (need != null && n >= need) { at = fed; break; }
        if (n > (2 << 20) + 16384) break;                    // a frame is at most 1024² 16-bit pixels and its header
      }
    } catch (e) { /* a truncated stream: what came before it */ }
    stop = true;
    r.cancel().catch(() => {}); w.abort().catch(() => {});
    return { bytes: joined(), consumed: at || fed };
  }

  const PREFIX_KEY = "helios-live-sky-prefix";
  let prefixUsed = null;
  function prefixFor(net, site) {
    if (!prefixUsed) try { prefixUsed = JSON.parse(localStorage.getItem(PREFIX_KEY) || "{}"); } catch (e) { prefixUsed = {}; }
    const used = prefixUsed[`${net}_${site}`];
    if (!used) return PREFIX[net];
    const q = 16 << 10, want = Math.ceil(used * 1.15);       // UCalgaryRawFrameClient.adaptivePrefixBytes
    return Math.min(Math.max(Math.ceil(want / q) * q, 64 << 10), PREFIX[net]);
  }
  function notePrefix(net, site, consumed) {
    prefixFor(net, site);
    prefixUsed[`${net}_${site}`] = consumed;
    try { localStorage.setItem(PREFIX_KEY, JSON.stringify(prefixUsed)); } catch (e) { /* private mode */ }
  }

  const frames = new Map(), misses = new Map(), missUntil = new Map();
  const MAX_FRAMES = 240;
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
      const urls = hour.perSite ? await siteListing(net, site, m0) : hour.urls;
      if (!urls) { misses.set(key, "transient"); return null; }
      const url = pick(urls, net, site, minuteStamp(m0));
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
            const r = await gated(url, { headers: { Range: `bytes=0-${want - 1}` }, signal: opts.signal }, 30000);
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
    })().then((f) => { if (!f) frames.delete(key); else onChange(); return f; }, () => { frames.delete(key); misses.set(key, "transient"); return null; });
    frames.set(key, p);
    while (frames.size > MAX_FRAMES) frames.delete(frames.keys().next().value);
    return p;
  }
  /** After frame(...) answered null for the same camera-minute: "transient" (worth asking again within a minute),
   *  "notFound" (an answer: held 30 min) or "cancelled" (dropped before it was sent). */
  const frameMiss = (net, site, ms) => misses.get(frameKey(net, String(site).toLowerCase(), Math.floor(ms / MIN) * MIN));

  // ───────────────────────── hourly montages (KeogramClient) ─────────────────────────
  const montageDays = new Map();       // "<dataset>|<day ms>" → { fetched, recent, bySite } | Promise
  /** Every site's hourly montages of the UT day holding `ms`, from one listing: { site: { hour: url } }, or null. */
  function montageList(net, ms) {
    const ds = MONTAGE_DATASET[net];
    if (!ds) return Promise.resolve(null);
    const d = dayStart(ms), key = `${ds}|${d}`, old = montageDays.get(key), now = Date.now();
    if (old && !(old instanceof Promise) && (!old.recent || now - old.fetched < 21 * MIN)) return Promise.resolve(old.bySite);
    if (old instanceof Promise) return old.then(o => o && o.bySite);
    const p = urlList(ds, d, d + 864e5 - 1000).then((urls) => {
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
    }, () => { if (old) { montageDays.set(key, old); return old; } montageDays.delete(key); return null; });
    montageDays.set(key, p);
    return p.then(o => o && o.bySite);
  }
  const montages = new Map(), montageMisses = new Map();
  /** A montage decoded once: { w, h, rgba (Uint8ClampedArray), tileW, tileH } — 10 × 6 one-minute tiles — or null
   *  (montageMiss(url) says why). `signal` drops the request while it still waits for the gate. */
  function montage(url, signal) {
    if (!/^https:\/\/data\.phys\.ucalgary\.ca\//.test(url)) return Promise.resolve(null);
    if (montages.has(url)) return montages.get(url);
    const p = (async () => {
      const r = await gated(url, { signal }, 30000).catch((e) => { montageMisses.set(url, e.kind || "transient"); return null; });
      if (!r) return null;
      montageMisses.delete(url);
      const blob = await r.blob();
      count("montages", blob.size);
      const bmp = await createImageBitmap(blob).catch(() => null);
      if (!bmp) return null;
      const c = (typeof OffscreenCanvas !== "undefined") ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement("canvas"), { width: bmp.width, height: bmp.height });
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(bmp, 0, 0);
      const rgba = g.getImageData(0, 0, bmp.width, bmp.height).data;
      const out = { w: bmp.width, h: bmp.height, rgba, tileW: bmp.width / 10, tileH: bmp.height / 6 };
      bmp.close && bmp.close();
      onChange();
      return out;
    })().then(m => { if (!m) montages.delete(url); return m; });
    montages.set(url, p);
    while (montages.size > 160) montages.delete(montages.keys().next().value);   // the oldest hours go
    return p;
  }

  // ───────────────────────── geometry and calibration (the site's own prepared files) ─────────────────────────
  const indexes = {}, skymapFiles = new Map(), lookups = new Map();
  const ymdOf = (ms) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, "");
  function index(net) {
    return (indexes[net] = indexes[net] || fetch(`${ASSETS}/${net}.json`).then(r => (r.ok ? r.json() : {})).catch(() => ({})));
  }
  /** The installation row in force for `site` at `ms` (the row whose [start, end] holds the day, latest start first;
   *  else the latest that started before it) → [start, end, file, meta] or null. */
  async function installation(net, site, ms) {
    const list = (await index(net))[site] || [], ymd = ymdOf(ms);
    let pickRow = null;
    for (const row of list) if (row[0] <= ymd && (row[1] === "+" || row[1] >= ymd) && (!pickRow || row[0] >= pickRow[0])) pickRow = row;
    if (!pickRow) for (const row of list) if (row[0] <= ymd && (!pickRow || row[0] >= pickRow[0])) pickRow = row;
    return pickRow;
  }
  /** The camera's lookup (SkyMosaic.lookup) at `ms`: built once per installation and minimum elevation. */
  async function lookupFor(net, site, ms, opts = {}) {
    const row = await installation(net, site, ms);
    if (!row) return null;
    const [, , file, meta] = row, SM = root.SkyMosaic;
    const minEl = opts.minElevationDeg ?? SM.minElevationDeg(net);
    const key = `${net}/${file}|${minEl}`;
    if (!lookups.has(key)) {
      // by network and file: the same name is in two networks (atha_20230115 is THEMIS and TREx RGB)
      const fk = `${net}/${file}`;
      if (!skymapFiles.has(fk)) skymapFiles.set(fk, fetch(`${ASSETS}/${fk}`).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null));
      lookups.set(key, skymapFiles.get(fk).then((buf) => {
        if (!buf) return null;
        count("skymaps", buf.byteLength);
        const sk = SM.decodeSkymap(buf, meta);
        const l = SM.lookup(sk, Object.assign({ site, file }, opts, { minElevationDeg: minEl }));
        if (l) { l.network = net; l.installation = { start: row[0], end: row[1], lat: meta.lat, lon: meta.lon }; }
        return l;
      }).catch(() => null));
    }
    return lookups.get(key);
  }
  let regoIndex = null;
  const regoFlats = new Map();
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
   *  at that file's values (checked 2026-12-15 on three 2020 nights). */
  async function regoCal(serial, ms) {
    regoIndex = regoIndex || fetch(`${ASSETS}/rego-cal.json`).then(r => (r.ok ? r.json() : {})).catch(() => ({}));
    const idx = await regoIndex, rows = idx[String(serial)] || (idx.serials && idx.serials[String(serial)]) || [], ymd = ymdOf(ms);
    let row = null, early = false;
    for (const r of rows) if (r[0] <= ymd && (r[1] === "+" || r[1] >= ymd) && (!row || r[0] >= row[0])) row = r;
    if (!row && Array.isArray(rows) && rows.length) {
      const first = rows.reduce((a, b) => (b[0] < a[0] ? b : a));
      if (ymd < first[0]) { row = first; early = true; }
    }
    if (!row) return null;
    const [, , file, rper] = row, enc = idx.enc || "f32";
    if (!regoFlats.has(file)) regoFlats.set(file, fetch(`${ASSETS}/rego-cal/${file}`).then(r => (r.ok ? r.arrayBuffer() : null)).then((buf) => {
      if (!buf) return null;
      count("calibration", buf.byteLength);
      return decodeFlat(buf, enc);
    }).catch(() => null));
    const flat = await regoFlats.get(file);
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
    rawListing, frame, frameMiss, montageList, montage, montageMiss: (url) => montageMisses.get(url),
    installation, lookupFor, regoCal, cloudHour,
    resting: () => ({ ucalgary: Math.max(0, rest.ucalgary - Date.now()), aurorax: Math.max(0, rest.aurorax - Date.now()) }),
    stats: () => JSON.parse(JSON.stringify(stats)),
    _test: { pick, cameraRank, minuteStamp, parseClouds, inflateFirstImage, decodeFlat },
  };
  root.LeoSkyData = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

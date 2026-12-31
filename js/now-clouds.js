/* The weather forecast for the place the reader asks about: how much cloud there is, and what falls, at the present's globe (app.html?t=now, js/now-globe.js).
 *
 * The forecast is Open-Meteo's (api.open-meteo.com/v1/forecast), which puts together those of national weather services: total cloud and
 * low (up to 3 km), middle (3 to 8 km) and high cloud (from 8 km up), percent of the sky, for each full hour (open-meteo.com/en/docs, read 2026-12-30). With them,
 * in the same request, come the weather's WMO code (snow, rain, fog), the air's temperature at 2 m and the hour's precipitation. Cloud, fog and temperature are
 * those at the full hour; what falls, and how much, is that of the hour before it.
 * Free for sites that are not commercial and have no advertisements, fewer than 10,000 requests a day, 5,000 an hour and 600 a minute from one address,
 * CC BY 4.0 with a link beside the data (open-meteo.com/en/terms and /en/licence, read 2026-12-30). Its server keeps its log, with coordinates, for 90 days.
 *
 * What is sent, and when. This is the one request of the page that depends on a place the reader chose:
 *   - Only once a place was chosen (clicked or typed) and its card stands on a page that is in front. The browser's own location is never asked for.
 *   - Latitude and longitude rounded to a quarter of a degree: up to 14 km from north to south and as much from east to west. Without cookies, with no more
 *     of the page's address than the site's own, and the answer is not written to the browser's store.
 *   - An answer is kept for an hour, in this page alone, and serves every place that rounds to the same one.
 *   - One request at a time, after the place has stood for a moment. Of places clicked while one runs only the last is asked for.
 *   - After a failure it waits 30 s, then 2, 5 and 15 minutes. A server that names its own time (Retry-After, or its limit by the minute, the hour or
 *     the day) is not asked before that. A place that it cannot answer for is not asked for again for an hour.
 *
 * How cloud is weighed. For the aurora, low and middle cloud hide what is above them. High cloud is often thin, and bright aurora can show through it, so it
 * counts half: hidden = 1 − (1 − low)(1 − middle)(1 − high / 2). Clear is up to a quarter hidden, cloudy from 70 % on, partly cloudy what lies between.
 * Where little is hidden by low and middle cloud and more than half of the sky has high cloud, that is said by its name, and so is fog.
 *
 * Pure parts are exported for tools/now_clouds_check.js.
 */
(function (root) {
  "use strict";
  const MIN = 60e3, H = 3600e3, STEP = 0.25, KEEP = H, SECOND = 12e3, STILL = 500, WAITS = [30e3, 2 * MIN, 5 * MIN, 15 * MIN], MOST = 24;
  const URL_ = "https://api.open-meteo.com/v1/forecast";
  /** A place as it is sent: rounded to a quarter of a degree, and never "−0" or 180° W. */
  const round = (x) => Math.round(x / STEP) * STEP + 0;
  const rounded = (lat, lon) => { const lo = round(((lon % 360) + 540) % 360 - 180); return { lat: round(lat), lon: lo === -180 ? 180 : lo }; };
  const address = (p) => `${URL_}?latitude=${p.lat}&longitude=${p.lon}&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,weather_code,temperature_2m,precipitation&past_days=1&forecast_days=4&timeformat=unixtime`;

  /** The kind of sky by the share that low and middle cloud cover and that of high cloud. */
  const kindOf = (near, high, hid = 1 - (1 - near) * (1 - high / 2)) => (near <= 0.25 && high > 0.5 ? "high" : hid <= 0.25 ? "clear" : hid >= 0.7 ? "cloudy" : "partly");
  /** What falls by a WMO code (drizzle and freezing rain are rain, a thunderstorm too), or null. */
  const fallsBy = (code) => ((code >= 71 && code <= 77) || code === 85 || code === 86 ? "snow" : (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99) ? "rain" : null);
  /** Open-Meteo's answer → [{ t: ms, near: the share of the sky with low and middle cloud, high, hid: the share that is hidden (above), kind: "clear", "partly", "cloudy", "high" or "fog",
   *  fog, temp: °C or NaN, falls: "snow", "rain" or null and mm of water, both in the hour before t, thunder }], a full hour each, oldest first. Hours without a number for the cloud are left
   *  out; an answer that is not one is refused. The weather beside the cloud may be missing: then nothing is said of it. */
  function read(j) {
    const h = j && j.hourly, u = j && j.hourly_units, T = h && h.time, keys = ["cloud_cover", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high"];
    if (!Array.isArray(T) || !T.length || !u || u.time !== "unixtime" || u.cloud_cover !== "%" || keys.some(k => !Array.isArray(h[k]) || h[k].length !== T.length)) throw new Error("not a cloud forecast");
    const more = (k, unit) => (Array.isArray(h[k]) && h[k].length === T.length && u[k] === unit ? (i) => (typeof h[k][i] === "number" ? h[k][i] : NaN) : () => NaN), code = more("weather_code", "wmo code"), temp = more("temperature_2m", "°C"), rain = more("precipitation", "mm");
    const out = [], share = (v) => (typeof v === "number" && v >= 0 && v <= 100 ? v / 100 : NaN);
    for (let i = 0; i < T.length; i++) {
      const [all, low, mid, high] = keys.map(k => share(h[k][i])), t = T[i] * 1000;
      if (!Number.isInteger(T[i]) || (out.length && t <= out[out.length - 1].t)) continue;
      const parts = isFinite(low) && isFinite(mid) && isFinite(high);
      if (!parts && !isFinite(all)) continue;                // (only the total: it counts in full)
      const near = parts ? 1 - (1 - low) * (1 - mid) : all, hid = parts ? 1 - (1 - near) * (1 - high / 2) : all;
      const c = code(i), fog = c === 45 || c === 48, mm = rain(i), falls = mm >= 0.1 || !isFinite(mm) ? fallsBy(c) : null;   // (a trace is not drawn as snow or rain)
      out.push({ t, near, high: parts ? high : 0, hid: fog ? Math.max(hid, 0.9) : hid, kind: fog ? "fog" : kindOf(near, parts ? high : 0, hid), fog, temp: Math.abs(temp(i)) < 95 ? temp(i) : NaN, falls, mm: falls ? mm : 0, thunder: !!falls && c >= 95 });
    }
    if (!out.length) throw new Error("a cloud forecast without a number");
    return out;
  }
  /** The hour nearest a time, half an hour away at most, or null. */
  function at(F, ms) { let best = null; for (const q of F) if (Math.abs(q.t - ms) <= H / 2 && (!best || Math.abs(q.t - ms) < Math.abs(best.t - ms))) best = q; return best; }
  /** The hours from one time to another, each that stands for a part of it (from half an hour before it to half an hour after). */
  const between = (F, a, b) => F.filter(q => q.t + H / 2 > a && q.t - H / 2 < b);
  /** What falls at a time: that of the hour it lies in, { falls, mm, thunder, near: the cloud at that hour's end }. */
  const falling = (F, ms) => { const q = F.find(r => r.t >= ms && r.t - H < ms); return q ? { falls: q.falls, mm: q.mm || 0, thunder: q.thunder, near: q.near } : { falls: null, mm: 0, thunder: false, near: NaN }; };
  /** The time from one moment to another in at most `most` equal steps of whole hours: [{ from, to, near, high, kind, falls, thunder, temp: [lowest, highest] or null, hours: how many stand for it }].
   *  A step's sky is that of most of its hours, else their mean; it has fog, snow or rain where at least half of them have it. */
  function steps(F, from, to, most = 8) {
    const a0 = Math.floor(from / H) * H, n = Math.max(1, Math.round((to - a0) / H)), step = [1, 2, 3, 4, 6].find(s => Math.ceil(n / s) <= most) || Math.ceil(n / most), out = [];
    for (let a = a0; a < a0 + n * H; a += step * H) {
      const b = Math.min(a + step * H, a0 + Math.ceil(n / step) * step * H), start = Math.max(a, from), Q = F.filter(q => q.t >= a && q.t < b && q.t > from - H / 2), A = Q.length ? Q : [at(F, start)].filter(Boolean), wet = F.filter(q => q.t > start && q.t <= b), some = wet.filter(q => q.falls);
      if (!A.length) continue;
      const mean = (k) => A.reduce((v, q) => v + q[k], 0) / A.length, T = A.map(q => q.temp).filter(isFinite), snow = some.filter(q => q.falls === "snow").length, falls = some.length && some.length * 2 >= wet.length ? (snow * 2 >= some.length ? "snow" : "rain") : null;
      out.push({ from: start, to: b, near: mean("near"), high: mean("high"), kind: A.filter(q => q.fog).length * 2 >= A.length ? "fog" : (A.find(q => A.filter(r => r.kind === q.kind).length * 2 > A.length) || { kind: kindOf(mean("near"), mean("high")) }).kind, falls, thunder: !!falls && some.some(q => q.thunder), temp: T.length ? [Math.min(...T), Math.max(...T)] : null, hours: A.length });
    }
    return out;
  }
  /** Those hours as stretches of one kind: [{ kind, from: its first hour, n, hid: the mean }]. A single hour after another stretch joins the one before it, for a forecast is not
   *  that sharp; where more than three are left, stretches of two hours between two others do so too. */
  function stretches(Q) {
    const join = (R) => { const out = []; for (const r of R) { const last = out[out.length - 1]; if (last && last.kind === r.kind) { last.hid = (last.hid * last.n + r.hid * r.n) / (last.n + r.n); last.n += r.n; } else out.push({ ...r }); } return out; };
    let R = join(Q.map(q => ({ kind: q.kind, from: q.t, n: 1, hid: q.hid })));
    for (const short of [1, 2]) {
      if (short === 2 && R.length <= 3) break;
      for (let i = 1; i < R.length - (short - 1);) { if (R[i].n <= short) { R[i].kind = R[i - 1].kind; R = join(R); } else i++; }
    }
    return R;
  }
  /** How long a server that says no wants to be left alone [ms from now], or 0 where it does not say: its Retry-After (seconds or a date), else the limit it names. */
  function told(status, after, reset, reason, now) {
    const s = after === null || after === undefined || after === "" ? NaN : /^\s*\d+\s*$/.test(after) ? +after * 1000 : Date.parse(after) - now;
    if (s >= 0) return s;
    if (status !== 429) return 0;
    const next = (n) => (Math.floor(now / n) + 1) * n - now;
    if (/dai?ly/i.test(reason)) return next(24 * H);
    if (/hour/i.test(reason)) return next(H);
    return +reset * 1000 > now && +reset * 1000 < now + H ? +reset * 1000 - now : MIN;
  }

  /** o: { now(), changed(): draw again }. → { want(lat, lon): the place whose card stands; of(lat, lon) → { state: "asked" | "ready" | "failed", hours, read (ms), sent } } */
  function create({ now, changed }) {
    const kept = new Map();                                    // "lat|lon" → { state, hours, read, until }
    let wanted = null, busy = false, timer = 0, notBefore = 0, fails = 0;
    const key = (p) => `${p.lat}|${p.lon}`, fresh = (e) => !!e && now() < e.until && e.read <= now() + MIN;
    function later(ms) { clearTimeout(timer); timer = setTimeout(go, Math.min(Math.max(ms, 0), 2 ** 31 - 1)); }
    async function go() {
      clearTimeout(timer); timer = 0;
      const p = wanted;
      if (!p || busy || document.hidden || fresh(kept.get(key(p)))) return;
      if (now() < notBefore) { later(notBefore - now()); return; }
      busy = true;
      const had = kept.get(key(p)), put = (e) => { kept.delete(key(p)); kept.set(key(p), { sent: p, ...e }); if (kept.size > MOST) kept.delete(kept.keys().next().value); };
      try {
        const r = await fetch(address(p), { credentials: "omit", referrerPolicy: "strict-origin", cache: "no-store", signal: AbortSignal.timeout(SECOND) }), h = (k) => (r.headers ? r.headers.get(k) : null);
        if (!r.ok) {
          const reason = await r.text().then(s => { try { return String(JSON.parse(s).reason || ""); } catch (e) { return ""; } }, () => "");
          throw Object.assign(new Error(`HTTP ${r.status}`), { wait: told(r.status, h("retry-after"), h("x-ratelimit-reset"), reason, now()), never: r.status === 400 || r.status === 404 });
        }
        put({ state: "ready", hours: read(await r.json()), read: now(), until: now() + KEEP });
        fails = 0; notBefore = 0;
      } catch (e) {
        const wait = e.wait || WAITS[Math.min(fails, WAITS.length - 1)];
        if (!e.never) { fails++; notBefore = now() + wait; }
        // (an hour of an older answer still stands, for three hours, with its time)
        put(had && had.hours && now() - had.read < 3 * H ? { ...had, until: notBefore } : { state: "failed", hours: null, read: now(), until: e.never ? now() + KEEP : notBefore });
      }
      busy = false;
      changed();
      if (wanted && !fresh(kept.get(key(wanted)))) later(Math.max(STILL, notBefore - now()));
    }
    return {
      want(lat, lon) {
        const p = rounded(lat, lon), was = wanted;
        if (document.hidden) return;
        wanted = p;
        if (busy || fresh(kept.get(key(p)))) return;
        if (!was || key(was) !== key(p) || !timer) later(Math.max(STILL, notBefore - now()));
      },
      /** No card stands any more: nothing is asked. */
      rest() { wanted = null; clearTimeout(timer); timer = 0; },
      of(lat, lon) { const p = rounded(lat, lon), e = kept.get(key(p)); return e || { state: now() < notBefore ? "failed" : "asked", hours: null, read: NaN, sent: p }; },
    };
  }
  const api = { create, rounded, address, read, kindOf, fallsBy, at, between, falling, steps, stretches, told, KEEP, STILL, WAITS };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.NowClouds = api;
})(typeof window !== "undefined" ? window : globalThis);

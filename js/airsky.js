/* The sky at each all-sky camera of the LEO view, as the nearest airport reports it (2026-12-22): a ring round the camera's mark, a line on its hover card,
 * and words for a screen reader.
 *
 * What a ring says
 *   - It is closed as far as the largest cloud layer of the report covers the sky: a thin circle alone for a clear sky, with a quarter of it thick for
 *     few clouds (1 to 2 eighths), a half for scattered (3 to 4), three quarters for broken (5 to 7), all of it for overcast. The parts are the ones weather
 *     maps fill in their circles (NOAA JetStream, Surface Weather Plot Symbols). As there, a cross is a sky that is hidden by fog, falling or
 *     blowing snow: it stands behind the mark. A small star left of the ring: snow is falling. A dot: rain.
 *   - Without a report there is no ring, so that "no report" cannot be read as "clear".
 *   - The ring is white on a dark band, and is read by its shape. The mark inside it keeps its own two meanings: its color is the camera's network, and it is
 *     filled where a picture is on show. No camera is dimmed, hidden or skipped for a report.
 *   - Two other designs were drawn on the globe and turned down (2026-12-22). The weather map's own circle beside the mark: without color an overcast circle
 *     looks like a second camera with a picture, and it doubles the marks where they crowd. Small pictures of a moon and a cloud: at 10 px a few
 *     clouds and scattered clouds look the same.
 *
 * Which report
 *   - The airport is within 35 km of the camera (AIRPORTS). The report is the last one at or before the moment on screen, 70 minutes old
 *     at most. Nothing is made up between two reports.
 *   - From the Iowa Environmental Mesonet: one request for all airports and the UT day (about 100 kB), with the 70 minutes before
 *     it. It is kept: for this visit, and a whole day that is over for a month in this browser. Asked for only while the timeline rests. The
 *     server refuses requests that follow each other within a second or two (HTTP 429), so they are 8 s apart (one that has no
 *     answer after 5 s goes out once more), and after a refusal nothing is asked for a minute, then two, and so on, nor before the
 *     time that the server names (Retry-After, js/now-rules.js). The present is
 *     asked for again every ten minutes, only what is new of it.
 *   - The Mesonet gives no length, and an answer that breaks off comes without an error (2026-12-25). Its lines are in the order of time, and one of the 27
 *     airports reports every few minutes: the last report of four whole days was of 23:55 to 23:57 UT. So an answer whose last line has no end, or whose last
 *     report is more than 70 minutes before the end that was asked for, is taken for cut. What came is used, and the rest is asked for after 15 s,
 *     then after 1, 2, 4 and 8 minutes. Two answers that end with the same report are believed: the archive ends there. Half a line and an answer without
 *     any report show no end, so they are never believed. One cut is not noticed: at the end of a line in the last 70 minutes that were asked for (36 of the
 *     76,589 places in the answer for 2024-05-11). The longest silence of all airports together was 42 minutes, on 17 days.
 *   - The page of the present also says of a place how much cloud there is (js/now-globe.js). It asks first for the last two hours of these airports and of
 *     those near the towns it names (TOWNS; about 40 kB), then for the cameras' airports alone for the hours of the day before that.
 *
 * What the codes mean (read 2026-12-22)
 *   - FEW 1/8 to 2/8, SCT 3/8 to 4/8, BKN 5/8 to 7/8, OVC 8/8; VV: the sky is hidden and the number is how far one sees straight up.
 *     U.S. Federal Meteorological Handbook No. 1 (FCM-H1-2019), Table 9-5; WMO-No. 782, Aerodrome Reports and Forecasts, 2025.
 *   - SKC: an observer saw no cloud. CLR: an automatic station found none, in the U.S. "at or below 12,000 feet" (Handbook No. 1, 12.6.9
 *     and Table 12-3), which is 3,700 m. In Canada NCD or CLR say that no cloud was found up to the limit of the automatic system
 *     (MANOBS, 8th edition, amendment 3, September 2026, 12.2.4.1), and elsewhere NCD says the same (WMO-No. 782, note 4 on cloud groups).
 *   - NSC and CAVOK do not say that the sky is clear. They say that there is no cloud below 1,500 m (5,000 ft), or below the highest
 *     minimum sector altitude where that is higher, and no storm cloud (WMO-No. 782, note 2 and "CAVOK"; WMO-No. 306, 15.9.1.1 and
 *     15.10). Higher cloud is left out of such a report. So they have a sign of their own, the thin circle in dashes.
 *   - "///" for a height at a mountain station: the layer lies below the station (Handbook No. 1, 9.5.2), so it does not cover the sky. For an
 *     amount: not known. RE and the forecast after TEMPO, BECMG or NOSIG are not the weather of the moment.
 *
 * Pure parts are exported for tools/ground_check.js.
 */
(function (root) {
  "use strict";
  const MIN = 60e3, HOUR = 3600e3, DAY = 864e5, TAU = 2 * Math.PI;
  const REPORT_AGE = 70 * MIN;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const dayStart = (ms) => Math.floor(ms / DAY) * DAY;
  const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16);
  const stamp = (ms) => new Date(ms).toISOString().slice(0, 16) + "Z";

  // ───────────────────────── the airports ─────────────────────────
  /** Each camera site's airport within 35 km: its code in the Mesonet's archive and the Mesonet's position for it (2026-12-22). Without one: Athabasca,
   *  Kluane Lake, Lucky Lake, Pinawa, Poker Flat (Fairbanks is 41 km away), Rabbit Lake, Snap Lake and Toolik. Some cameras have moved, so the
   *  distance is told from where the camera stood. `at`: the station is not at an airport; `peak`: it stands on a mountain. */
  const AIRPORTS = {
    chbg: { id: "CYMT", lat: 49.77, lon: -74.53 }, ekat: { id: "CYOA", lat: 64.70, lon: -110.62 }, fsim: { id: "CYFS", lat: 61.76, lon: -121.24 },
    fsmi: { id: "CYSM", lat: 60.03, lon: -111.93 }, fykn: { id: "PFYU", lat: 66.57, lon: -145.27 }, gako: { id: "PAGK", lat: 62.16, lon: -145.46 },
    gbay: { id: "CYYR", lat: 53.32, lon: -60.43 }, gill: { id: "CYGX", lat: 56.36, lon: -94.71 }, inuv: { id: "CYEV", lat: 68.30, lon: -133.48 },
    iowa: { id: "IOW", lat: 41.64, lon: -91.54 }, kakt: { id: "PABA", lat: 70.13, lon: -143.58 }, kapu: { id: "CYYU", lat: 49.42, lon: -82.47 },
    kian: { id: "PAIK", lat: 66.98, lon: -160.44 }, kuuj: { id: "CYVP", lat: 58.10, lon: -68.43 }, lyrn: { id: "ENSB", lat: 78.25, lon: 15.47 },
    mcgr: { id: "PAMC", lat: 62.95, lon: -155.61 }, nrsq: { id: "BGBW", lat: 61.16, lon: -45.43 }, pgeo: { id: "CYXS", lat: 53.88, lon: -122.68 },
    rank: { id: "CYRT", lat: 62.81, lon: -92.12 }, resu: { id: "CYRB", lat: 74.72, lon: -94.97 }, sach: { id: "CYSY", lat: 72.00, lon: -125.27 },
    snkq: { id: "CYSK", lat: 56.54, lon: -79.25 }, talo: { id: "CYYH", lat: 69.55, lon: -93.58 }, tpas: { id: "CYQD", lat: 53.97, lon: -101.09 },
    whit: { id: "CYXY", lat: 60.71, lon: -135.07 }, yknf: { id: "CYZF", lat: 62.46, lon: -114.44 },
    wash: { id: "MWN", lat: 44.27, lon: -71.30, at: "Mount Washington Observatory", peak: true },
  };
  const IDS = [...new Set(Object.values(AIRPORTS).map(a => a.id))].sort();
  /** For the present's place card: the airport next to each town of js/aurora-now.js from 45° of magnetic latitude on that has one within 35 km which sent a
   *  report of the sky for every hour of 24 December 2026 (for two towns the only one, with an hour or two missing). Code, latitude, longitude, by the Mesonet. */
  const TOWNS = `
    AGC 40.35 -79.92, BDU 40.04 -105.23, BFI 47.53 -122.3, BGGH 64.19 -51.68, BGR 44.81 -68.83, BGSF 67.02 -50.72, BIAR 65.69 -18.1, BIL 45.81 -108.54,
    BIRK 64.13 -21.94, BIS 46.77 -100.75, BKF 39.7 -104.75, BKL 41.52 -81.68, BLV 38.55 -89.85, BOI 43.57 -116.24, BOS 42.36 -71.01, BTV 44.47 -73.15,
    CYFB 63.76 -68.56, CYHU 45.52 -73.42, CYHZ 44.88 -63.51, CYMM 56.65 -111.22, CYOW 45.32 -75.67, CYQB 46.79 -71.39, CYQR 50.43 -104.67,
    CYQT 48.37 -89.32, CYTZ 43.63 -79.39, CYVR 49.18 -123.17, CYWG 49.92 -97.23, CYXE 52.17 -106.69, CYYC 51.11 -114.02, CYYQ 58.74 -94.06,
    CYYT 47.62 -52.74, CZVL 53.67 -113.85, DCA 38.85 -77.03, DET 42.41 -83.01, DLH 46.84 -92.19, EBBR 50.9 4.53, EDDB 52.38 13.53, EDDH 53.63 9.99,
    EDMO 48.08 11.28, EETN 59.41 24.83, EFHK 60.32 24.96, EFIV 68.61 27.41, EFOU 64.93 25.35, EFRO 66.56 25.83, EGAA 54.66 -6.23, EGCC 53.35 -2.27,
    EGFF 51.4 -3.34, EGLC 51.51 0.06, EGPB 59.88 -1.3, EGPD 57.2 -2.21, EGPE 57.54 -4.05, EGPF 55.87 -4.43, EGPH 55.95 -3.35, EHAM 52.32 4.79,
    EIDW 53.42 -6.3, EKCH 55.61 12.65, EKVG 62.07 -7.28, ENAT 69.98 23.36, ENBO 67.27 14.37, ENBR 60.29 5.23, ENTC 69.68 18.91, ENVA 63.46 10.94,
    EPGD 54.38 18.47, EPKK 50.08 19.8, EPWA 52.16 20.96, ESGP 57.77 11.87, ESNQ 67.82 20.34, ESNU 63.79 20.28, ESPA 65.54 22.13, ESSA 59.63 17.95,
    EVRA 56.92 23.97, EYVI 54.63 25.28, FAR 46.93 -96.81, JRB 40.7 -74.01, LKKB 50.12 14.54, MDW 41.79 -87.75, MKE 42.95 -87.9, MSO 46.92 -114.09,
    MSP 44.89 -93.23, NZCH -43.48 172.55, NZCM -77.85 166.67, NZDN -45.93 170.2, NZQN -45.02 168.74, OMA 41.31 -95.9, PABR 71.28 -156.79,
    PAFA 64.8 -147.88, PAJN 58.35 -134.58, PAMR 61.22 -149.86, PAOM 64.51 -165.45, PDX 45.59 -122.6, PHL 39.87 -75.23, SAW 46.35 -87.4, SAWH -54.8 -68.32,
    SFF 47.68 -117.32, SLC 40.78 -111.97, UEEE 62.02 129.72, UHPP 53.17 158.45, ULAA 64.5 40.73, ULLI 59.97 30.3, ULMM 68.78 32.75, UMMS 53.88 28.03,
    UNKL 56.03 92.75, UNNT 55.01 82.65, UNOO 54.97 73.31, UOOO 69.31 87.33, USSS 56.83 60.63, UUEE 55.97 37.41, UWKD 55.78 49.2, YMHB -42.83 147.5,
    YMLT -41.55 147.21`.trim().split(/,\s+/).map(s => { const [id, lat, lon] = s.split(" "); return { id, lat: +lat, lon: +lon }; });
  const ALL = [...new Set(IDS.concat(TOWNS.map(a => a.id)))].sort();
  /** Kilometers between two places. */
  function apart(la1, lo1, la2, lo2) { const d = Math.PI / 180, h = Math.sin((la2 - la1) * d / 2) ** 2 + Math.cos(la1 * d) * Math.cos(la2 * d) * Math.sin((lo2 - lo1) * d / 2) ** 2; return 2 * 6371.2 * Math.asin(Math.min(1, Math.sqrt(h))); }
  const PEAKS = new Set(Object.values(AIRPORTS).filter(a => a.peak).map(a => a.id));
  /** The Mesonet names the airports of the lower 48 states by three letters. Those and Alaska's (PA…, PF…) report as the U.S. handbook says. */
  const isUS = (id) => id.length === 3 || /^(K|PA|PF)/.test(id);

  // ───────────────────────── reading a report ─────────────────────────
  /** The states of the sky, in the order of the key. `part`: the share of the ring that is thick. */
  const STATES = {
    clear: { part: 0, word: "clear" },                     // SKC, CLR, NCD
    low: { part: 0, dashed: true, word: "no cloud below 1,500 m" },              // NSC, CAVOK
    few: { part: 0.25, word: "few clouds" },
    sct: { part: 0.5, word: "scattered clouds" },
    bkn: { part: 0.75, word: "broken clouds" },
    ovc: { part: 1, word: "overcast" },
    hidden: { part: 0, cross: true, word: "sky hidden" },   // VV
  };
  const LAYERS = { FEW: "few", SCT: "sct", BKN: "bkn", OVC: "ovc" }, MORE = ["few", "sct", "bkn", "ovc"];
  const WX = { DZ: "drizzle", RA: "rain", SN: "snow", SG: "snow grains", IC: "ice crystals", PL: "ice pellets", GR: "hail", GS: "small hail", UP: "precipitation",
               BR: "mist", FG: "fog", FU: "smoke", HZ: "haze", DU: "dust", SA: "sand", VA: "volcanic ash", SQ: "squalls", FC: "funnel cloud", PO: "dust whirls", SS: "sandstorm", DS: "dust storm" };
  const WX_KIND = { BL: "blowing", DR: "drifting", FZ: "freezing", MI: "shallow", BC: "patches of", PR: "partial" };
  /** What of the weather falls, and as what it is drawn. Ice crystals can fall from a clear sky, and "UP" is a kind the station could not tell: they
   *  are named on the card and have no sign. Nor has what is blown up from the ground (BLSN, DRSN) or seen nearby (VC). */
  const FALLS = { SN: "snow", SG: "snow", PL: "snow", GR: "snow", GS: "snow", RA: "rain", DZ: "rain" };
  const WEATHER = /^([-+]|VC)?((?:MI|BC|PR|DR|BL|SH|TS|FZ)*)((?:DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|HZ|DU|SA|VA|SQ|FC|PO|SS|DS)*)$/;
  /** A report as sent → { id, us, auto: no observer wrote it, state: one of STATES, or null when the report does not say; code: the code word that
   *  said so (SKC, CLR, NCD, NSC, CAVOK) or ""; layers: [{ state, ft, below: it lies below a mountain station }]; top: the one that covers most, the lowest of them;
   *  vv: ft seen straight up, or null; wx: the weather in words; falls: "snow", "rain" or null; temp: °C or null }. */
  function read(raw) {
    const text = String(raw).replace(/^\s*"|"\s*$/g, "").replace(/^\s*(?:(?:METAR|SPECI|COR)\s+)*/, "");
    const now = text.split(/\s(?:RMK|TEMPO|BECMG|NOSIG|FCST)\b/)[0].replace(/=\s*$/, "").split(/\s+/), id = now[0] || "", us = isUS(id), peak = PEAKS.has(id) || PEAKS.has(id.slice(1));
    const out = { id, us, auto: now.includes("AUTO"), state: null, code: "", layers: [], top: null, vv: null, wx: [], falls: null, temp: null };
    let unknown = false, hidden = false;
    for (const g of now.slice(1)) {
      let m;
      if ((m = /^(FEW|SCT|BKN|OVC)(\d{3}|\/\/\/)/.exec(g))) out.layers.push({ state: LAYERS[m[1]], ft: m[2] === "///" ? null : +m[2] * 100, below: peak && m[2] === "///" });
      else if (/^\/\/\/(\d{3}|\/\/\/)/.test(g)) unknown = true;                     // a layer whose amount is not known
      else if ((m = /^VV(\d{3}|\/\/\/)(?:\/\/\/)?$/.exec(g))) { hidden = true; out.vv = m[1] === "///" ? null : +m[1] * 100; }
      else if (/^(SKC|CLR|NCD|NSC|CAVOK)$/.test(g)) out.code = g;
      else if ((m = /^(M?\d{2})\/(?:M?\d{2})?$/.exec(g))) out.temp = +m[1].replace("M", "-");
      else if (g.length > 1 && g !== "AUTO" && (m = WEATHER.exec(g)) && (m[2] || m[3])) {
        const kinds = m[2].match(/../g) || [], what = m[3].match(/../g) || [], near = m[1] === "VC";
        const words = [m[1] === "-" ? "light" : m[1] === "+" ? "heavy" : "", ...kinds.map(k => WX_KIND[k] || ""), what.map(w => WX[w]).join(" and "), kinds.includes("SH") ? "showers" : "", near ? "nearby" : ""].filter(Boolean).join(" ");
        out.wx.push(kinds.includes("TS") ? (words ? `${words} with thunder` : "thunder") : words);
        if (!near && !out.falls && !kinds.includes("BL") && !kinds.includes("DR")) out.falls = FALLS[what.find(w => FALLS[w])] || null;   // (the main kind comes first)
      }
    }
    if (us && out.code === "CLR") out.auto = true;          // (only automatic stations say CLR)
    const above = out.layers.filter(l => !l.below);
    for (const l of above) if (!out.top || MORE.indexOf(l.state) > MORE.indexOf(out.top.state)) out.top = l;
    if (hidden) out.state = "hidden";
    else if (unknown && !(out.top && out.top.state === "ovc")) out.state = null;
    else if (out.top) out.state = out.top.state;
    else if (out.code) out.state = out.code === "NSC" || out.code === "CAVOK" ? "low" : "clear";
    else if (out.layers.length) out.state = "clear";        // (nothing but cloud below a mountain station)
    return out;
  }
  const height = (ft) => { const m = ft * 0.3048; return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`; };
  /** The sky of a report in words. */
  function skyWords(r) {
    if (r.state === "hidden") return `sky hidden${r.vv ? ` above ${height(r.vv)}` : ""}`;
    if (r.state === "low") return "no cloud below 1,500 m";
    if (r.state === "clear") return r.code === "SKC" ? "clear" : r.code === "CLR" && r.us ? "no cloud up to about 3,700 m, as far as the automatic station sees" : r.code ? "no cloud found" : "cloud only below the station";
    if (r.state) return `${STATES[r.state].word}${r.top.ft == null ? "" : ` at ${height(r.top.ft)}`}`;
    return "the report does not say how much cloud there is";
  }
  /** What the report could not see, or "". */
  function limitWords(r) {
    if (r.state === "low") return "Higher cloud is left out of such a report.";
    if (!r.auto || r.state === "hidden" || r.state === "ovc" || !r.state || (r.us && r.code === "CLR")) return "";
    return r.us ? "The station is automatic and sees cloud up to about 3,700 m." : "The station is automatic. Cloud above its reach is not reported.";
  }
  /** Where the station is, for the card: "Airport CYGX, 5 km away". km: from the camera. */
  const placeWords = (a, km) => `${a.at || `Airport ${a.id}`}, ${km < 0.95 ? "beside the camera" : `${Math.round(km)} km away`}`;
  /** The line on a camera's card. rep: { at, r }. */
  function cardLine(a, km, rep) {
    const { r } = rep, t = r.temp == null ? "" : `, ${r.temp < 0 ? "−" : ""}${Math.abs(r.temp)} °C`, more = limitWords(r);
    return `${placeWords(a, km)}, ${hhmm(rep.at)} UT: ${skyWords(r)}${r.wx.length ? `, ${r.wx.join(", ")}` : ""}${t}.${more ? ` ${more}` : ""}`;
  }
  /** The same for a screen reader, short: "overcast, snow falling, by the airport at 06:00 UT". */
  const spoken = (rep) => (rep && rep.r.state ? `${STATES[rep.r.state].word}${rep.r.falls ? `, ${rep.r.falls} falling` : ""}, by the airport at ${hhmm(rep.at)} UT` : "");

  /** The Mesonet's answer (data=metar, format=onlycomma: station, time, report) → Map airport → [{ at: ms, raw }], oldest first. */
  function parseAnswer(text) {
    const out = new Map();
    for (const line of String(text).split("\n")) {
      const m = /^([A-Z0-9]{3,4}),(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}),(.+)$/.exec(line.trim());
      if (!m || m[4] === "M") continue;
      if (!out.has(m[1])) out.set(m[1], []);
      out.get(m[1]).push({ at: Date.parse(`${m[2]}T${m[3]}Z`), raw: m[4].replace(/^"|"$/g, "") });
    }
    for (const a of out.values()) a.sort((p, q) => p.at - q.at);
    return out;
  }
  /** Later reports put in with the ones at hand, each once. */
  function merge(into, more) {
    for (const [id, list] of more) {
      const had = into.get(id) || [], key = (x) => `${x.at}|${x.raw}`, seen = new Set(had.map(key));
      into.set(id, had.concat(list.filter(x => !seen.has(key(x)))).sort((p, q) => p.at - q.at));
    }
    return into;
  }
  /** The last report at or before `ms`, 70 minutes old at most, or null. It is read once. */
  function reportAt(list, ms) {
    let best = null;
    for (const x of list || []) { if (x.at > ms) break; if (ms - x.at <= REPORT_AGE) best = x; }
    if (best && !best.r) best.r = read(best.raw);
    return best;
  }

  // ───────────────────────── the ring ─────────────────────────
  const INK = "#f4f6fa", DARK = "rgba(6,6,9,0.86)", THIN = "rgba(244,246,250,0.72)";
  /** How far a ring's middle lies outside a mark's edge, px, and how far it reaches from the mark's middle with its dark band. */
  const OUT = 2.6, reach = (r) => r + OUT + 1.8;
  /** Draws the ring round a mark of radius `r` px at (x, y), and the sign of what falls left of it. */
  function ring(ctx, x, y, r, state, falls) {
    const S = STATES[state], R = r + OUT, arc = (from, share, w, color, dash = []) => { ctx.setLineDash(dash); ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(x, y, R, from, from + share * TAU); ctx.stroke(); };
    ctx.save(); ctx.lineCap = "butt";
    arc(0, 1, 3.6, DARK);                                  // a dark band, so that it reads on a bright aurora and on the day side
    if (S.cross) for (const [w, color] of [[3, DARK], [1.4, INK]]) {
      ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath();
      for (let k = 0; k < 4; k++) { const a = TAU / 8 + k * TAU / 4, c = Math.cos(a), s = Math.sin(a); ctx.moveTo(x + r * c, y + r * s); ctx.lineTo(x + (R + 2.6) * c, y + (R + 2.6) * s); }
      ctx.stroke();
    }
    arc(0, 1, 0.9, THIN, S.dashed ? [R * TAU / 20, R * TAU / 20] : []);
    if (S.part) arc(-TAU / 4, S.part, 2, INK);
    const at = x - reach(r) - 3;
    if (falls === "snow") for (const [w, color] of [[3, DARK], [1, INK]]) {
      ctx.strokeStyle = color; ctx.lineWidth = w; ctx.setLineDash([]); ctx.beginPath();
      for (let k = 0; k < 3; k++) { const a = TAU / 4 + k * TAU / 6, c = 2.6 * Math.cos(a), s = 2.6 * Math.sin(a); ctx.moveTo(at - c, y - s); ctx.lineTo(at + c, y + s); }
      ctx.stroke();
    }
    if (falls === "rain") for (const [q, color] of [[2.8, DARK], [1.6, INK]]) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(at, y, q, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
  /** The same for the card's key, as SVG, round a gray mark. `what`: a state, or "snow" or "rain". */
  function svg(what, size = 13) {
    const S = STATES[what], R = 5, all = R * TAU, X = "M2.5 2.5L5.6 5.6M-2.5 -2.5L-5.6 -5.6M2.5 -2.5L5.6 -5.6M-2.5 2.5L-5.6 5.6";
    const inner = S ? `<circle r="2" fill="#8f8f98"/>${S.cross ? `<path d="${X}" stroke="${INK}" stroke-width="1.3"/>` : ""}<circle r="${R}" fill="none" stroke="${THIN}" stroke-width=".9"${S.dashed ? ` stroke-dasharray="${all / 20} ${all / 20}"` : ""}/>`
      + (S.part ? `<circle r="${R}" fill="none" stroke="${INK}" stroke-width="2" transform="rotate(-90)" stroke-dasharray="${(all * S.part).toFixed(2)} ${all.toFixed(2)}"/>` : "")
      : what === "snow" ? `<path d="M0 -3.2V3.2M-2.8 -1.6L2.8 1.6M-2.8 1.6L2.8 -1.6" stroke="${INK}" stroke-width="1.1"/>` : `<circle r="1.8" fill="${INK}"/>`;
    return `<svg viewBox="-6.5 -6.5 13 13" width="${size}" height="${size}" aria-hidden="true" focusable="false">${inner}</svg>`;
  }
  /** The key of the card: [what svg() draws, its word]. The dashed one is listed only when it is on the globe. */
  const KEY = [["clear", "clear"], ["few", "few clouds"], ["sct", "scattered"], ["bkn", "broken"], ["ovc", "overcast"], ["hidden", "hidden"], ["low", "no low cloud"], ["snow", "snow falling"], ["rain", "rain falling"]];

  // ───────────────────────── the reports of a day ─────────────────────────
  const IEM = "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py";
  const GAP = 8e3, FRESH = 10 * MIN, STILL = 700, WAIT = 20e3, SECOND = 5e3;
  /** Reports for the UT days on screen. o: { fetch, now(), changed(): called when an answer is in, cache: a Cache for days that are over, or null,
   *  towns: the present's, which asks for the towns' airports too }. */
  function Reports(o = {}) {
    const now = o.now || (() => Date.now()), ask = o.fetch || ((u, i) => root.fetch(u, i));
    const { retryAfter, restLeft } = root.NowRules || require("./now-rules.js");
    const days = new Map(), st = { asked: -1e15, rest: 0, named: 0, fails: 0, flying: false, stats: { asked: 0, bytes: 0 } };
    /** A UT day's reports: { by, at: when asked, from, to: the first and the last moment they are known for, cut: whether the last answer seems to have broken
     *  off, end: where that answer ended (as in readAnswer) }. Of the hours before `from`, which the present asks for later: { gap: until when they are known, or
     *  null, gapEnd: where their last answer ended }. A later answer can be shorter than one before it, so what is known and where an answer ended are two things. */
    const of = (day) => days.get(day) || null;
    const url = (a, b, ids) => `${IEM}?${ids.map(i => `station=${i}`).join("&")}&data=metar&sts=${stamp(a)}&ets=${stamp(b)}&tz=Etc/UTC&format=onlycomma&latlon=no&elev=no&missing=M&trace=T&direct=no&report_type=3&report_type=4`;
    const over = (day) => now() - day > 3 * DAY, key = (day) => `airports/v1/${new Date(day).toISOString().slice(0, 10)}`;
    const cache = () => (o.cache !== undefined ? Promise.resolve(o.cache) : root.caches ? root.caches.open("helios-airports-v1").catch(() => null) : Promise.resolve(null));
    /** The server's answer. It comes within half a second, or the connection hangs before anything is sent (2026-12-25: 8 of 20 did): after 5 s
     *  without a word the question goes out once more, on a second connection, and the first answer counts. */
    async function answered(at) {
      const ac = new AbortController(), timer = setTimeout(() => ac.abort(), WAIT);
      const one = async () => {
        const r = await ask(at, { signal: ac.signal, credentials: "omit", referrerPolicy: "no-referrer" });
        if (!r.ok) { st.named = now() + Math.max(named(), retryAfter(r.headers, now())); throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status }); }   // (kept also where the other connection answers)
        return r.text();
      };
      let late = 0;
      try {
        const first = one();
        return await new Promise((ok, no) => {
          let failed = null, second = false;
          first.then(ok, e => { if (!second || failed) no(e); else failed = e; });
          late = setTimeout(() => { second = true; st.asked = now(); st.stats.asked++; one().then(ok, e => { if (failed) no(failed); else failed = e; }); }, SECOND);
          first.catch(() => { if (!second) clearTimeout(late); });
        });
      } finally { clearTimeout(timer); clearTimeout(late); ac.abort(); }
    }
    /** The reports of an answer for `a` to `b`, the time of the last of them (`a` with none), where the answer ended (that time, or null after half a line and
     *  with no report at all), and whether it is whole. A last line without an end is left out. */
    function readAnswer(text, a, b) {
      const ends = text.endsWith("\n"), by = parseAnswer(ends ? text : text.slice(0, text.lastIndexOf("\n") + 1)), last = by.size ? Math.max(...[...by.values()].map(l => l[l.length - 1].at)) : a;
      return { by, last, end: ends && by.size ? last : null, whole: ends && last >= b - REPORT_AGE };
    }
    /** What is left of the time that the server named itself [ms]. */
    const named = () => restLeft(st.named, now());
    /** Refused: a minute, then two, four, eight; longer where the server says so (named). No answer, or half of one: 15 s before that. */
    function failed(refused = false) {
      const n = st.fails++, wait = (k) => Math.min(8, 2 ** k) * MIN;
      st.rest = now() + (refused ? wait(n) : n ? wait(n - 1) : MIN / 4);
    }
    /** early: the hours of the day that the present's first question left out. */
    async function load(day, early = false) {
      const was = of(day), t = now(), full = day - REPORT_AGE, towns = !!o.towns && !early && day === dayStart(t), known = early ? was.gap : was ? was.to : null;
      const a = known != null ? Math.max(full, known - HOUR) : towns ? Math.max(full, t - 2 * HOUR - 10 * MIN) : full, b = early ? was.from + MIN : Math.min(day + DAY, t + MIN);
      st.flying = true;
      try {
        const store = over(day) ? await cache() : null, had = store && await store.match(key(day)).catch(() => null);
        let got = had && t - +had.headers.get("x-kept") < 30 * DAY ? readAnswer(await had.text(), a, b) : null;
        if (!got || !got.whole) {                            // (until 2026-12-25 half a day could be kept)
          st.asked = now(); st.stats.asked++;
          const text = await answered(url(a, b, towns ? ALL : IDS));
          if (!/^station,valid,metar\s*$/m.test(text)) throw new Error("not a list of reports");
          st.stats.bytes += text.length;
          got = readAnswer(text, a, b);
          if (store && !was && got.whole && got.by.size) store.put(key(day), new root.Response(text, { headers: { "x-kept": String(t) } })).catch(() => {});
        }
        const { last, end } = got, D = was || { from: a, to: a, gap: null }, by = was ? merge(was.by, got.by) : got.by;
        const whole = got.whole || (end != null && !!was && end === (early ? was.gapEnd : was.end));
        days.set(day, early ? { ...D, by, from: whole ? full : D.from, gap: whole ? null : Math.max(last, D.gap ?? last), gapEnd: whole ? null : end }
          : { ...D, by, at: now(), to: whole ? b : Math.max(last, D.to), cut: !whole, end: whole ? null : end });
        if (whole) { st.fails = 0; st.rest = 0; } else failed();
      } catch (e) { failed(!!e.status); }
      st.flying = false;
      for (const k of days.keys()) { if (days.size <= 8) break; days.delete(k); }
      if (o.changed) o.changed();
    }
    return {
      of, stats: st.stats,
      /** Whether the server failed or refused the last time, or is left alone until the time that it named; and that time [ms], or 0. */
      get silent() { return st.fails > 0 || named() > 0; },
      get until() { return named() && st.named; },
      get asking() { return st.flying; },
      /** What is missing of `want` (UT days, the most wanted first) for the moment `ms` is asked for, one request at a time. A day that was not
       *  over when it was asked for, or whose answer broke off, is asked for again, what is new of it, once the moment is past what is here.
       *  Returns ms until it is worth calling again, or Infinity. */
      pump(want, ms) {
        if (st.flying) return Infinity;
        const t = now(), live = Math.abs(t - ms) < HOUR;
        const day = want.find(d => { if (d > t) return false; const D = of(d); return !D || (D.to < d + DAY && (D.cut || t - D.at >= FRESH) && (live || (d === dayStart(ms) && ms > D.to))); });
        const early = day == null ? want.find(d => { const D = of(d); return D && D.from > d - REPORT_AGE; }) : null;
        if (day == null && early == null) return live ? FRESH : Infinity;
        const wait = Math.max(restLeft(st.rest, t), named(), st.asked > t ? 0 : st.asked + GAP - t);   // (asked later than now: the clock was set back)
        if (wait > 0) return wait;
        load(day ?? early, day == null);
        return Infinity;
      },
      /** The report of an airport for the moment, { at, raw, r }, or null. The last 70 minutes before 00 UT come with the day. */
      at(id, ms) { const D = ms > now() + 5 * MIN ? null : of(dayStart(ms)); return D ? reportAt(D.by.get(id), ms) : null; },   // (none for a time to come)
      /** Whether the reports until the moment are known. The present runs ahead of its last answer, which is asked for again every ten minutes. */
      ready(ms) { const D = of(dayStart(ms)); return !!D && ((ms - REPORT_AGE >= D.from && Math.min(ms, now()) <= D.to + (D.cut ? 0 : 1.5 * FRESH)) || (D.gap != null && ms <= D.gap)); },
    };
  }

  // ───────────────────────── what the LEO view draws ─────────────────────────
  /** o: { request(): draw again, playing(), span(): [first, last] ms of the time bar, verdict(ms): a promise of
   *  UCalgary's cloud verdicts for that hour (LeoSkyData.cloudHour) }. */
  function layer(o) {
    const reports = Reports({ towns: !!root.NOW_GLOBE, changed: () => { st.version++; o.request(); } });
    const st = { on: true, paused: false, ms: 0, moved: 0, timer: 0, version: 0, codes: new Set(), drawn: new Map(), hours: new Map(), told: "" };
    const playing = () => !!(o.playing && o.playing());
    function wantedDays() {
      const [a, b] = (o.span && o.span()) || [st.ms, st.ms], first = dayStart(st.ms), out = [first];
      for (let d = dayStart(a); d <= b; d += DAY) if (d !== first && out.length < 3) out.push(d);
      return out;
    }
    function pump() {
      clearTimeout(st.timer); st.timer = 0;
      if (!st.on || st.paused) return;
      const still = STILL - (Date.now() - st.moved);
      let wait = playing() ? 500 : still > 0 ? still : reports.pump(wantedDays(), st.ms);
      if (wait === Infinity && reports.asking) return;       // (its answer draws the view again)
      if (wait !== Infinity) st.timer = setTimeout(pump, clamp(wait, 30, FRESH));
    }
    /** Called at each redraw of the LEO view, with its moment. */
    function begin(ms) {
      if (Math.abs(ms - st.ms) > 3e3) { st.moved = Date.now(); clearTimeout(st.timer); st.timer = 0; }   // (a wait for the present's next reports ends)
      st.ms = ms;
      if (st.on && !st.paused && !st.timer) st.timer = setTimeout(pump, 30);
    }
    /** The report at a camera for the moment, or null. */
    const at = (code, ms = st.ms) => { const a = AIRPORTS[code]; return a ? reports.at(a.id, ms) : null; };
    /** The sky over any place, by the nearest of the airports asked for anyway, within 35 km: { sky, state, falls, limit, station, km, t }, or null (the present's place
     *  card, js/now-globe.js). The Mesonet is asked for nothing because of a place: all these airports are asked for together. */
    const known = root.NOW_GLOBE ? Object.values(AIRPORTS).concat(TOWNS) : Object.values(AIRPORTS);
    const asked = (lat, lon) => known.some(a => apart(lat, lon, a.lat, a.lon) <= 35);
    function near(lat, lon, ms) {
      let best = null;
      for (const a of known) { const km = apart(lat, lon, a.lat, a.lon); if (km <= 35 && (!best || km < best.km)) { const rep = reports.at(a.id, ms); if (rep && rep.r.state) best = { a, km, rep }; } }
      if (!best) return null;
      const { a, km, rep: { at: t, r } } = best, us = r.us && r.code === "CLR";
      return { sky: `${us ? "no cloud below about 3,700 m" : r.state === "clear" ? skyWords(r) : STATES[r.state].word}${r.falls ? `, ${r.falls} falling` : ""}`,
               state: r.state, falls: r.falls, limit: us ? "The station is automatic and sees no higher." : limitWords(r), station: a.at ? `the ${a.at}` : `airport ${a.id}`, km, t };
    }
    /** What is drawn at a camera: { state, falls }, or null for no ring. While the view plays, a ring that has just changed stays for 0.6 s,
     *  so that a sky that is reported anew every few minutes does not flicker at 600×. */
    function shown(code) {
      const rep = at(code), key = rep && rep.r.state ? `${rep.r.state}|${rep.r.falls || ""}` : "", was = st.drawn.get(code), t = Date.now();
      if (was && was.key !== key && playing() && t - was.at < 600) return was.what;
      if (!was || was.key !== key) st.drawn.set(code, { key, at: t, what: key ? { state: rep.r.state, falls: rep.r.falls } : null });
      return st.drawn.get(code).what;
    }
    /** The rings, under the camera marks. marks: [{ code, x, y, r: the radius the mark is drawn with }]; `taken`: the boxes that names keep clear of. Returns how
     *  far a camera's name has to stand off, px, by code, for the cameras with a ring. */
    function draw(ctx, marks, taken) {
      const off = new Map();
      st.codes = new Set(marks.map(m => m.code));
      if (st.on) for (const m of marks) {
        const what = shown(m.code); if (!what) continue;
        const q = reach(m.r), left = what.falls ? 6.5 : 0;
        ring(ctx, m.x, m.y, m.r, what.state, what.falls);
        off.set(m.code, q + 1.6);
        if (taken) taken.push([m.x - q - left, m.y - q, 2 * q + left, 2 * q]);
      }
      return off;
    }
    /** UCalgary's own verdict on the sky at the minute, { cloudy, confidence }, once it is known: of the site's THEMIS camera, else TREx RGB. The
     *  view asks for the hour's verdicts itself when it shows pictures; this waits for the same answer. */
    function verdictAt(code, ms) {
      const h = Math.floor(ms / HOUR) * HOUR, m = Math.floor((ms - h) / MIN);
      if (!st.hours.has(h) && o.verdict && !playing() && Date.now() - st.moved > STILL) {
        st.hours.set(h, null);
        while (st.hours.size > 24) st.hours.delete(st.hours.keys().next().value);
        const p = o.verdict(ms); if (p) p.then(b => { if (b) { st.hours.set(h, b); o.request(); } else st.hours.delete(h); });
      }
      const b = st.hours.get(h);
      for (const net of ["themis", "trexRGB"]) { const v = b && b.verdicts[`${net}:${code}`]; if (v && v[m]) return v[m]; }
      return null;
    }
    /** What a camera's hover card says of its sky: [line, …]. `ofPicture`: the minute of the picture on show, or null: with one, UCalgary's
     *  verdict is set beside the report where the two differ. `told`: the card's own line on the picture (LeoSky's note), whose verdict
     *  and Moon are not said again. */
    function cardLines(code, lat, lon, ofPicture, told = "") {
      if (!st.on) return [];
      const a = AIRPORTS[code];
      if (!a) return ["No airport within 35 km reports the weather."];
      const rep = at(code), km = apart(lat, lon, a.lat, a.lon);
      if (!rep) return !reports.ready(st.ms) ? (reports.silent ? [] : ["Airport report: loading…"]) : [`${placeWords(a, km)}: no report in the 70 minutes before ${hhmm(st.ms)} UT. The sky there is not known.`];
      const out = [cardLine(a, km, rep)], v = ofPicture ? verdictAt(code, ofPicture) : null, says = v && rep.r.state ? differ(v, rep.r.state, /UCalgary's classifier/.test(told)) : "";
      if (says) out.push(`${says}${/Moon/.test(told) ? "" : moonWords(lat, lon, ofPicture)}`);
      return out;
    }
    /** What the Aurora card says: the state of the reports, and which signs are on the globe. */
    function info() {
      const got = [...st.drawn].filter(([c, d]) => d.what && st.codes.has(c)).map(([, d]) => d.what), n = st.codes.size;
      return { on: st.on, low: got.some(w => w.state === "low"), signs: KEY.map(k => k[0]).filter(k => got.some(w => w.state === k || w.falls === k)),
               says: !st.on || !n ? "" : reports.ready(st.ms) ? (got.length === n ? "" : `${got.length} of the ${n} cameras in view ${got.length === 1 ? "has" : "have"} a report. The others have no ring.`)
                 : reports.silent ? `The airport reports did not arrive. They are asked for again ${reports.until ? `after ${hhmm(reports.until)} UT` : "every few minutes"}.` : "Airport reports: loading…" };
    }
    return api.last = {
      begin, draw, cardLines, at, near, asked, info, reports,
      spoken: (code) => (st.on ? spoken(at(code)) : ""),
      set(on) { if (!!on === st.on) return; st.on = !!on; clearTimeout(st.timer); st.timer = 0; st.drawn.clear(); o.request(); },
      get on() { return st.on; },
      pause(on) { st.paused = !!on; clearTimeout(st.timer); st.timer = 0; },
    };
  }
  /** Where the airport and UCalgary's classifier differ on whether the sky is cloudy: the sentence that says both, else "". Few and scattered clouds
   *  count as not cloudy, as in the comparison of 2026-12-22 (tools/ground_check.js). A report that leaves higher cloud out cannot contradict
   *  a verdict of cloudy. `told`: the card gives the verdict in another line. */
  function differ(v, state, told) {
    const sure = v.confidence != null ? `, ${Math.round(v.confidence)} % confidence` : "", clear = state === "clear" || state === "few" || state === "sct", cloud = state === "bkn" || state === "ovc" || state === "hidden";
    if (told) return (v.cloudy && clear) || (!v.cloudy && cloud) ? "The airport and UCalgary's classifier differ." : "";
    return v.cloudy && clear ? `UCalgary's classifier says cloudy${sure}. The two differ.` : !v.cloudy && cloud ? `UCalgary's classifier says not cloudy${sure}. The two differ.` : "";
  }
  /** A bright Moon in that sky, named where the two differ: with one up, the classifier said cloudy in 19 of 33 camera-hours for which the airport had
   *  less than half the sky covered, and without one in 2 of 36 (the comparison of 2026-12-22, airports within 20 km). */
  function moonWords(lat, lon, ms) {
    const L = root.LunarSky; if (!L) return "";
    const lit = L.illuminatedFraction(ms) * (L.eclipse ? L.eclipse(ms) : 1), el = L.elevationDeg(lat, lon, ms);
    return lit >= 0.8 && el > 0 ? ` A bright Moon is up there (${Math.round(lit * 100)} % lit).` : "";
  }
  const api = {
    layer, svg, KEY, STATES, AIRPORTS, TOWNS, IDS, ALL,
    /** Checks: the layer made last (a page has one). */
    last: null,
    _test: { read, skyWords, limitWords, cardLine, spoken, parseAnswer, merge, reportAt, Reports, differ, moonWords, placeWords, apart, ring, reach, REPORT_AGE, GAP, FRESH, SECOND },
  };
  root.AirSky = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

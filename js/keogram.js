/* Helios Live's keogram window, as Helios draws it (MMSTrackerMac/Screens/KeogramPanel.swift, MMSTrackerCore
 * KeogramClient/KeogramLayout/MontageLayout/AllSkySites; docs/KEOGRAMS.md), and the text of the LEO view's station
 * hover card (LEOGlobe.swift LEOStationCard) and legend line.
 *
 * A keogram is a whole night in one picture: from each all-sky frame only the north–south line of pixels through the
 * zenith is kept, and those lines are laid side by side in time — x is UT, y runs from the southern horizon (bottom)
 * to the northern (top). Playback is a cursor sliding across a still image; the moving picture is the all-sky frame
 * under it, cut from the camera's hourly montage.
 *
 *   - UCalgary's daily summaries paint the hours a camera was not running white. A column is blank when ≥ 98 % of its
 *     pixels are near-white (R, G and B ≥ 235); blank columns are made transparent, so the dark plot shows instead,
 *     and recorded: the night's extent and "was it imaging at the cursor" both come from the image itself.
 *   - Night (on by default) crops the keogram to the hours the camera ran, ±20 min, never under 3 h.
 *   - Brighten (on by default; KeogramStretch): UCalgary's summaries use little of the 8-bit range (ATHA THEMIS
 *     2024-05-11: brightest pixel 53 of 255), so each day's keogram is multiplied by one gain that shows its brightest
 *     0.5 % as white, at most 8×. A pixel's brightness is the largest of R, G and B, so color keograms keep their hues.
 *   - Column c is the camera's mean over [120c, 120c + 60) s, drawn centered at 120c + 30 s (KeogramLayout
 *     .columnLeadSeconds).
 *   - A click or drag moves the HSO time machine there (a drag at most 20 times a second); a click released outside the
 *     loaded timeline moves the page's time to that instant.
 *   - The all-sky frame is the cursor minute's tile of the hour's montage (10 × 6 one-minute tiles). The day's montages
 *     are fetched once as a strip, nearest the cursor first, three at a time, 18 kept.
 *   - What UCalgary does not answer (a dropped connection, a 5xx, a cooldown) the window asks for again by itself while it is
 *     open on that day and camera: 30 s after the failure, then after twice as long each time, 5 min at most, never inside a
 *     cooldown. It asks only for what is missing. "No keogram" is an answer. (2026-12-21: it stayed failed until Ask again.)
 *     A file that comes and is not a picture is asked for once more only.
 *   - UCalgary adds to a day's files as the night goes on. Past the end of a keogram that was not finished the window says so, not
 *     that the camera was off. A montage from before the keogram's last addition is asked for again, and a minute that it leaves
 *     blank is not drawn as a frame. The window looks again by itself: every 5 min while the night goes on, then once an hour for
 *     what may still change (REGO's files, for two days; a keogram that is still missing, for one).
 *
 * Every request goes through js/leo-sky-data.js's gate (≤ 3 in flight, ≤ 3 a second, UCalgary's rests honored).
 * Pure parts are exported for tools/keogram_check.js.
 */
(function (root) {
  "use strict";
  const DAY = 864e5, HOUR = 3600e3, DEG = Math.PI / 180;
  const NETS = ["themis", "rego", "trexRGB", "smile"];
  /** AllSkyNetwork.label / .shortLabel; LEOPalette.color. */
  const LABEL = { themis: "THEMIS ASI", rego: "REGO", trexRGB: "TREx RGB", smile: "SMILE ASI" };
  const SHORT = { themis: "THEMIS", rego: "REGO", trexRGB: "TREx", smile: "SMILE" };
  const COLOR = { themis: "#6CF0A8", rego: "#FF6E6E", trexRGB: "#7CC8FF", smile: "#C8A2FF" };
  /** AllSkyNetwork.blurb: one line on what the camera sees (the chips' tooltips). */
  const BLURB = {
    themis: "THEMIS ground-based all-sky imager: an unfiltered (white-light) camera, 256 × 256 px every 3 s — NASA THEMIS with the University of Calgary.",
    rego: "Redline Geospace Observatory: a 630.0 nm imager — the atomic-oxygen red line, emitted from roughly 200 to 300 km and driven mostly by soft electron precipitation; every 3 s. The sky mosaic places it at 230 km.",
    trexRGB: "Transition Region Explorer RGB: a true-color imager with broad red, green and blue channels and no line filters. The green and red oxygen lines and blue N₂⁺ show in its colors. Every 3 s.",
    smile: "SMILE all-sky imager array: color all-sky cameras operated by the University of Calgary, funded by the Canadian Space Agency.",
  };
  /** AllSkyNetwork.acknowledgment: what each data provider asks users to print, as published: the citation and the acknowledgment text
   *  UCalgary's How to Cite page generates for each dataset (data.phys.ucalgary.ca/data/how_to_cite.html, read 2026-12-20). */
  const ACK = {
    themis: "We acknowledge NASA contract NAS5-02099 and V. Angelopoulos for use of data from the THEMIS Mission. Specifically: S. Mende and E. Donovan for use of the ASI data, the CSA for logistical support in fielding and data retrieval from the GBO stations, and NSF for support of GIMNAST through grant AGS-1004736.",
    rego: "Spanswick, E., & Donovan, E. (2014). Redline Geospace Observatory (REGO) dataset [Data set]. University of Calgary. https://doi.org/10.11575/Z7X6-5C42 — Redline Geospace Observatory (REGO) is a University of Calgary project funded primarily via the Canada Foundation for Innovation and Canadian Space Agency. REGO is operated and maintained by Space Environment Canada with the support of the Canadian Space Agency (CSA) [23SUGOSEC].",
    trexRGB: "Spanswick, E., & Donovan, E. (2023). Transition Region Explorer - RGB Dataset [Data set]. University of Calgary. https://doi.org/10.11575/4P8E-1K65 — The Transition Region Explorer RGB (TREx RGB) is a University of Calgary project primarily funded via the Canada Foundation for Innovation and Canadian Space Agency. TREx RGB is operated and maintained by Space Environment Canada with the support of the Canadian Space Agency (CSA) [23SUGOSEC].",
    smile: "Spanswick, E., & Donovan, E. (2025). SMILE All Sky Imager Dataset [Data set]. University of Calgary. https://doi.org/10.11575/QKVX-TH24 — The SMILE All-Sky Imager array is a University of Calgary project, funded primarily by the Canadian Space Agency (CSA) [22SUSMILE].",
  };
  /** AllSkyNetwork.datasetPage: each network's page on UCalgary's Open Science Platform, with its PI, DOI and how to cite
   *  it (read 2026-12-18). Their data policy asks users to name the platform as the source and to send people there. */
  const PAGE = {
    themis: "https://data.phys.ucalgary.ca/data/datasets/themis_asi.html",
    rego: "https://data.phys.ucalgary.ca/data/datasets/rego.html",
    trexRGB: "https://data.phys.ucalgary.ca/data/datasets/trex_rgb.html",
    smile: "https://data.phys.ucalgary.ca/data/datasets/smile.html",
  };
  /** AllSkyNetwork.exploreLine: the line on the station card and in the keogram window, linked to UCalgary's platform. */
  const EXPLORE = "To explore this data further, please visit data.phys.ucalgary.ca";
  const HOME = "https://data.phys.ucalgary.ca/";
  /** AllSkySite.note: a caveat worth a line in the tooltip. */
  const NOTE = {
    atha: "Skymaps before 2019-10-02 place the THEMIS camera at 54.72°N 113.31°W; later ones at the observatory, 54.60°N 113.64°W.",
    kakt: "Kaktovik, Alaska (the UCalgary site list says “AB”).",
  };
  /** AllSkySites.firstLight: the first camera of any network (THEMIS ASI, December 2005). */
  const FIRST_LIGHT = Date.UTC(2005, 11, 1);
  /** GroundStationGeometry: dark (−12°), and dark enough for the cameras to record (−10°; they start at about −11°). */
  const DARK_DEG = -12, IMAGER_DEG = -10;
  const COLUMN_LEAD_S = 30, SHEET_CAP = 18, KEO_HEIGHT = 196;
  const C = { well: "#050506", none: "#1D1D22", hair: "rgba(240,240,250,0.10)", muted: "#6C6C74", sec: "#AEAEB6", sec2: "#919199", gold: "#FFC44D", green: "#34D27B" };
  const MONO = 'ui-monospace, "SF Mono", Menlo, "IBM Plex Mono", monospace';
  const UI = 'Inter, -apple-system, BlinkMacSystemFont, system-ui, sans-serif';

  // ───────────────────────── dates ─────────────────────────
  const pad = (n) => String(n).padStart(2, "0");
  const dayStart = (ms) => Math.floor(ms / DAY) * DAY;
  const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
  const hhmmss = (ms) => new Date(ms).toISOString().slice(11, 19);
  const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16);
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  /** String(format: "%+.0f"), as Helios prints a Sun elevation. */
  const signed0 = (v) => { const r = Math.round(v); return (v < 0 || Object.is(r, -0) ? "-" : "+") + Math.abs(r); };

  // ───────────────────────── the camera table (asi-sites.json cams: [network, first month, last month]) ─────────────────────────
  const monthMs = (ym, next) => Date.UTC(Math.floor(ym / 100), (ym % 100) - 1 + (next ? 1 : 0), 1);
  /** AllSkyCamera.from / .until (the first instant after its last month; null while it still records). */
  const camFrom = (c) => monthMs(c[1]);
  const camUntil = (c) => (c[2] >= 999900 ? null : monthMs(c[2], true));
  /** AllSkyCamera.span: "THEMIS ASI 2005–2019", "SMILE ASI since 2024". */
  function camSpan(c) {
    const y0 = Math.floor(c[1] / 100), u = camUntil(c);
    if (u == null) return `${LABEL[c[0]]} since ${y0}`;
    const y1 = new Date(u - 1000).getUTCFullYear();
    return y1 === y0 ? `${LABEL[c[0]]} ${y0}` : `${LABEL[c[0]]} ${y0}–${y1}`;
  }
  /** AllSkySite.spans: "THEMIS ASI since 2005 · TREx RGB since 2021". */
  const spans = (site) => (site.cams || []).map(camSpan).join(" · ");
  /** The site's cameras in service on the UT day of `ms` (KeogramPanel.inService). */
  function inServiceOnDay(site, ms) {
    const d0 = dayStart(ms);
    return (site.cams || []).filter(c => camFrom(c) < d0 + DAY && (camUntil(c) == null || camUntil(c) > d0)).map(c => c[0]);
  }
  /** The cameras recording at the instant `ms` (AllSkySite.networks(at:)). */
  const networksAt = (site, ms) => (site.cams || []).filter(c => ms >= camFrom(c) && (camUntil(c) == null || ms < camUntil(c))).map(c => c[0]);
  /** Where the site's `net` camera stood at `ms` (AllSkySite.position; null `net`: its first camera recording then). */
  function position(site, ms, net) {
    const n = net || networksAt(site, ms)[0] || (site.cams && site.cams[0] && site.cams[0][0]) || "themis";
    return root.LeoSky && root.LeoSky.position ? root.LeoSky.position(site, n, ms) : { lat: site.lat, lon: site.lon };
  }
  const coordText = (lat, lon) => `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? "N" : "S"} ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? "E" : "W"}`;

  // ───────────────────────── the Sun ─────────────────────────
  /** The Sun's elevation [deg] at a ground point: the Astronomical Almanac's low-precision solar coordinates
   *  (±0.01° from 1950 to 2050) and GMST. */
  function sunElevationDeg(latDeg, lonDeg, ms) {
    const n = ms / DAY + 2440587.5 - 2451545.0;
    const L = 280.460 + 0.9856474 * n, g = (357.528 + 0.9856003 * n) * DEG;
    const lam = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * DEG, eps = (23.439 - 0.0000004 * n) * DEG;
    const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)), dec = Math.asin(Math.sin(eps) * Math.sin(lam));
    const gmst = (18.697374558 + 24.06570982441908 * n) * 15 * DEG;
    const H = gmst + lonDeg * DEG - ra, phi = latDeg * DEG;
    return Math.asin(clamp(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H), -1, 1)) / DEG;
  }
  /** LEOStationCard.sunLine. */
  function sunLine(el) {
    const what = el < DARK_DEG ? "dark" : el < IMAGER_DEG ? "twilight, dark enough to record" : el < 0 ? "twilight" : "daylight";
    return `Sun ${signed0(el)}° · ${what}`;
  }

  // ───────────────────────── the hover card and the legend ─────────────────────────
  /** LEOStationCard.dataLine. status: "loading" | "offline" | "ready"; nets: the cameras in service; have: those with a
   *  keogram that UT day (null: not known). */
  function dataLine(status, day, nets, have) {
    if (status === "offline") return "Keogram listing unavailable (offline?)";
    if (status !== "ready") return "Checking the day's keograms…";
    const got = nets.filter(n => have && have.includes(n));
    return got.length ? `Keogram ${day} UT: ${got.map(n => SHORT[n]).join(" · ")}` : `No keogram on ${day} UT`;
  }
  /** Every line of LEOStationCard, top to bottom: [{ k, text }] (k: "spans", "coords", "sun" (+ dark), "data", "note",
   *  "overlay" (+ color), "explore", "click"). The first line, the code and name, is the caller's. `notes`: what an overlay adds
   *  (the camera's sky, the footpoints it sees), each a string or { text, color }. */
  function cardLines(o) {
    const out = [{ k: "spans", text: spans(o.site) }, { k: "coords", text: coordText(o.lat, o.lon) },
                 { k: "sun", text: sunLine(o.elev), dark: o.elev < IMAGER_DEG }];
    if (o.status) out.push({ k: "data", text: dataLine(o.status, o.day, o.nets, o.have) });
    if (NOTE[o.site.code]) out.push({ k: "note", text: NOTE[o.site.code] });
    for (const n of o.notes || []) out.push(typeof n === "string" ? { k: "overlay", text: n } : { k: "overlay", text: n.text, color: n.color });
    out.push({ k: "explore", text: EXPLORE });
    if (o.clickable) out.push({ k: "click", text: "Click for the keogram" });
    return out;
  }
  /** LEOGlobe.statusLine: the legend's line on the day's keograms. counts: { network: sites with a keogram }. */
  function legendStatus(o) {
    const day = o.day;
    if (!o.nets.length) return o.ms < FIRST_LIGHT ? `${day} UT · THEMIS ASI, the first cameras drawn here, began in Dec 2005` : `${day} UT · no camera in service`;
    if (o.status === "offline") return `${day} UT · UCalgary unreachable`;
    if (o.status !== "ready") return `${day} UT · asking UCalgary…`;
    const parts = NETS.filter(n => (o.counts[n] || 0) > 0).map(n => `${o.counts[n]} ${SHORT[n]}`);
    return parts.length ? `${day} UT keograms: ${parts.join(" · ")}` : `${day} UT · no camera recorded that day`;
  }

  // ───────────────────────── the keogram image ─────────────────────────
  /** KeogramImage.process: blank columns (≥ 98 % near-white) made transparent in `rgba` (w × h, RGBA) → hasData. */
  function maskBlank(rgba, w, h) {
    const has = new Uint8Array(w);
    for (let x = 0; x < w; x++) {
      let bright = 0;
      for (let y = 0; y < h; y++) {
        const i = (y * w + x) * 4;
        if (rgba[i] >= 235 && rgba[i + 1] >= 235 && rgba[i + 2] >= 235) bright++;
      }
      if (bright * 50 >= h * 49) {
        for (let y = 0; y < h; y++) { const i = (y * w + x) * 4; rgba[i] = rgba[i + 1] = rgba[i + 2] = rgba[i + 3] = 0; }
      } else has[x] = 1;
    }
    return has;
  }
  /** KeogramStretch: the share of the camera's pixels at or below the value shown as white; the largest gain; the
   *  smallest gain worth a second picture. */
  const STRETCH = { percentile: 0.995, maxGain: 8, minGain: 1.05 };
  /** KeogramStretch.gain: 255 over the percentile's value of a 256-bin brightness histogram, between 1 and maxGain. */
  function stretchGain(hist) {
    let total = 0;
    for (const n of hist) total += n;
    if (!total) return 1;
    const need = total * STRETCH.percentile;
    let seen = 0;
    for (let v = 0; v < hist.length; v++) {
      seen += hist[v];
      if (seen >= need) return Math.min(STRETCH.maxGain, Math.max(1, 255 / Math.max(v, 1)));
    }
    return 1;
  }
  /** The brightness histogram (largest of R, G, B) of the columns the camera ran. */
  function brightnessHistogram(rgba, w, h, has) {
    const hist = new Array(256).fill(0);
    for (let x = 0; x < w; x++) {
      if (!has[x]) continue;
      for (let y = 0; y < h; y++) { const i = (y * w + x) * 4; hist[Math.max(rgba[i], rgba[i + 1], rgba[i + 2])]++; }
    }
    return hist;
  }
  /** A copy of `rgba` with R, G and B multiplied by `gain` (KeogramStretch.table); alpha kept, so blank columns stay
   *  transparent. */
  function brighten(rgba, gain) {
    const lut = new Uint8ClampedArray(256), out = new Uint8ClampedArray(rgba.length);
    for (let v = 0; v < 256; v++) lut[v] = Math.round(v * gain);
    const clipAbove = Math.floor(255 / Math.max(gain, 1));
    for (let i = 0; i < rgba.length; i += 4) {
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], m = Math.max(r, g, b);
      if (m <= clipAbove) { out[i] = lut[r]; out[i + 1] = lut[g]; out[i + 2] = lut[b]; }
      else {
        // a pixel the gain would clip keeps its hue: its largest channel goes to white, the others keep their ratio
        // to it (KeogramStretch.brightened)
        const k = 255 / m;
        out[i] = Math.round(r * k); out[i + 1] = Math.round(g * k); out[i + 2] = Math.round(b * k);
      }
      out[i + 3] = rgba[i + 3];
    }
    return out;
  }
  /** The share of the camera's pixels at full white (≥ 250) in UCalgary's file. */
  function saturatedShare(hist) {
    let total = 0, top = 0;
    for (let v = 0; v < hist.length; v++) { total += hist[v]; if (v >= 250) top += hist[v]; }
    return total ? top / total : 0;
  }
  /** The runs of columns the camera ran, as [first, one past the last]. */
  function dataRuns(has) {
    const runs = [];
    for (let x = 0, a = -1; x <= has.length; x++) {
      const on = x < has.length && has[x];
      if (on && a < 0) a = x;
      if (!on && a >= 0) { runs.push([a, x]); a = -1; }
    }
    return runs;
  }
  /** The footer's brightness line (KeogramPanel.brightnessNote). A file with a tenth or more of its pixels at full
   *  white says so (a storm's aurora can put it there, and so can the Moon, cloud and twilight). */
  function brightnessNote(gain, hasBright, on, sat = 0) {
    if (!hasBright && gain < STRETCH.minGain && sat >= 0.1) return `As published: ${Math.round(sat * 100)} % of the file is at full white`;
    if (!hasBright) return gain < STRETCH.minGain ? "As published: the file already reaches white" : "As published";
    if (!on) return "As published";
    return gain >= STRETCH.maxGain ? `Brightened ×${STRETCH.maxGain}, the most applied: the day is dim, and its brightest 0.5 % stays below white`
                                   : `Brightened ×${gain.toFixed(1)}: the day's brightest 0.5 % shown as white`;
  }
  const firstCol = (has) => { const i = has.indexOf(1); return i < 0 ? null : i; };
  const lastCol = (has) => { const i = has.lastIndexOf(1); return i < 0 ? null : i; };
  /** KeogramStrip.window: [t0, t1] s after 00:00 UT shown across the width — the hours the camera ran ±20 min (never
   *  under 3 h), or the whole day. */
  function nightWindow(has, nightOnly) {
    const spc = 86400 / Math.max(has.length, 1), f = firstCol(has), l = lastCol(has);
    if (!nightOnly || f == null) return { t0: 0, t1: 86400 };
    let a = f * spc - 1200, b = (l + 1) * spc + 1200;
    if (b - a < 3 * 3600) { const m = (a + b) / 2; a = m - 5400; b = m + 5400; }
    return { t0: Math.max(0, a), t1: Math.min(86400, b) };
  }
  /** KeogramLayout.column(atSecond:width:): the column nearest `sec` s after 00:00 UT, clamped to the day. */
  function column(sec, width) {
    if (width <= 0) return 0;
    return clamp(Math.floor((sec + COLUMN_LEAD_S) / 86400 * width), 0, width - 1);
  }
  /** Day.imaging(atSecond:). */
  const imagingAt = (has, sec) => has.length > 0 && has[column(sec, has.length)] === 1;
  /** The plot inside a `W` × `H` canvas (KeogramStrip.plotRect). */
  const plotRect = (W, H) => ({ x: 22, y: 6, w: Math.max(10, W - 30), h: Math.max(10, H - 26) });
  const spanOf = (win) => Math.max(win.t1 - win.t0, 60);
  /** x of `sec` s after 00:00 UT, and back (clamped to the plot). */
  const xAt = (sec, win, plot) => plot.x + (sec - win.t0) / spanOf(win) * plot.w;
  /** Seconds of the UT day at a plot x. Never 86400: the plot's right edge with the whole day shown is 23:59:59, not the
   *  next day's 00:00 (a click there moved the page to the next day's keogram). */
  const secAtX = (x, win, plot) => Math.min(win.t0 + clamp((x - plot.x) / plot.w, 0, 1) * (win.t1 - win.t0), 86399);
  /** Where the whole-day image is drawn: it starts 30 s before 00:00 (column c's middle, 120c + 30 s, at its center). */
  const imageRect = (win, plot) => ({ x: plot.x - plot.w * (win.t0 + COLUMN_LEAD_S) / spanOf(win), w: plot.w * 86400 / spanOf(win) });
  /** The hour ticks: every 1, 2, 3, 4 or 6 h, the first that leaves 34 px a label; "24" at the day's end. */
  function hourTicks(win, plotW) {
    const span = spanOf(win), hours = span / 3600;
    const step = [1, 2, 3, 4, 6].find(s => hours / s * 34 <= plotW) || 6;
    const out = [];
    for (let h = Math.ceil(win.t0 / 3600 / step) * step; h * 3600 <= win.t1 + 1; h += step) {
      out.push({ h, label: pad(h % 24 === 0 && h > 0 ? 24 : h % 24) });
    }
    return out;
  }
  /** The parts of the window outside the time machine's span [s0, s1] (s after 00:00 UT). */
  function outsideParts(win, s0, s1) {
    const parts = [];
    if (s0 > win.t0) parts.push({ a: win.t0, b: Math.min(s0, win.t1) });
    if (s1 < win.t1) parts.push({ a: Math.max(s1, win.t0), b: win.t1 });
    return parts.filter(p => p.b > p.a);
  }
  /** MontageLayout.tileRect: minute's tile in a 10 × 6 montage, origin top-left; null outside 0…59. */
  function tileRect(minute, w, h) {
    if (!(minute >= 0 && minute < 60) || w < 10 || h < 6) return null;
    const tw = Math.floor(w / 10), th = Math.floor(h / 6);
    return { x: (minute % 10) * tw, y: Math.floor(minute / 10) * th, w: tw, h: th };
  }
  /** Whether a montage holds no picture of `minute`: UCalgary leaves the tile light, white or (THEMIS, 197 to 245 on 2026-12-22) gray: its grays are
   *  ranks within the hour, and under a bright sky a blank minute's falls below 128 (js/skymosaic.js isEmptyTile). A picture never is light
   *  throughout: outside the lens's circle, a fifth of the tile, it is black. */
  function blankTile(m, minute) {
    const r = tileRect(minute, m.w, m.h);
    if (!r) return true;
    let bright = 0;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const i = (y * m.w + x) * 4;
      if (m.rgba[i] >= 64 && m.rgba[i + 1] >= 64 && m.rgba[i + 2] >= 64) bright++;
    }
    return bright * 50 >= r.w * r.h * 49;
  }

  // ───────────────────────── asking again ─────────────────────────
  /** How long until what was not answered is asked for again [ms], after `tries` rounds without an answer before this one, with
   *  `rest` left of UCalgary's cooldown (LeoSkyData.resting). */
  const AGAIN = { first: 30e3, most: 300e3 };
  const againWait = (tries, rest) => Math.max(Math.min(AGAIN.first * 2 ** tries, AGAIN.most), rest);
  /** "30 s", "90 s", "2 min", "7 min 17 s", "2 h", "2 h 5 min". */
  function waitText(ms) {
    const s = Math.ceil(ms / 1000), m = Math.floor(s / 60), up = Math.ceil(s / 60);
    if (s >= 3600) return `${Math.floor(up / 60)} h${up % 60 ? ` ${up % 60} min` : ""}`;
    return s % 60 === 0 ? `${m} min` : s < 120 ? `${s} s` : `${m} min ${s % 60} s`;
  }
  /** What is said while it waits: what happened (`unread`: a file came and is not a picture), and when UCalgary is asked again (the
   *  whole wait: it does not count down). */
  const againText = (a, unread) => [unread ? "UCalgary's keogram file could not be read" : a.rest ? "UCalgary asked for a pause" : "UCalgary did not answer",
                                    `Asking again in ${waitText(a.wait)}.`];

  // ───────────────────────── what the window says ─────────────────────────
  /** Whether the Sun got 10° below the horizon there that UT day: a night to image. */
  function hasNight(lat, lon, dayMs) {
    for (let s = 0; s < 86400; s += 1200) if (sunElevationDeg(lat, lon, dayMs + s * 1000) < IMAGER_DEG) return true;
    return false;
  }
  /** UCalgary posts a day's keograms as the night goes on (2026-12-22 at 02:44 UT: that day's were there for all four networks, written
   *  14 to 35 min before; those of the day before were last written by 02:15 UT), and writes REGO's files anew up to 36 h later (RESU's hour 13
   *  of 2026-12-20, and that day's keogram). So a file asked for less than 3 h after its day ended, REGO's less than 48, may not be finished
   *  (as js/hso-live.js KEO_OPEN), and a day without one may get it for a day more. */
  const unfinished = (dayMs, at, net) => at - dayMs < DAY + (net === "rego" ? 48 : 3) * HOUR, mayCome = (dayMs, now) => now - dayMs < 2 * DAY;
  /** Whether a file read at `at` may have come before the pictures of the time `ms`: they are posted within some 20 minutes, and an hour's
   *  for the last time as it ends; REGO's come late (KeogramPanel.mayStillCome). */
  const early = (ms, at, net) => at - ms < (net === "rego" ? 48 : 4) * HOUR;
  /** The address of a file that may have changed since a copy of it was kept: LeoSkyData keeps a montage as it first came, and the browser
   *  a file that it could not read. To UCalgary it is the same file. (A keogram that may still change LeoSkyData.keogramImage has the browser
   *  ask about: IOWA's, written at 03:29:05 on 2026-12-22, was still the one of 03:09:05 when ↻ was pressed at 03:30:27.) */
  const anew = (url, at) => `${url}?${at}`;
  /** When this page began: what LeoSkyData has kept since of a day that was not finished then may be from before it was. */
  const START = Date.now();
  /** KeogramPanel.missingReason: why a day has no keogram. `others`: the site's other cameras with one that day. */
  function missingReason(o) {
    let why = !hasNight(o.lat, o.lon, o.dayMs) ? `The Sun never got 10° below the horizon at ${o.code} that UT day, and the cameras start at about −11° — summer: no night to image.`
      : mayCome(o.dayMs, o.now) ? "UCalgary posts each night's summary as the night goes on. This one may not be posted yet."
      : "The camera did not run that night (maintenance, a weather shutdown, or the station was down).";
    if (o.others && o.others.length) why += ` This site's ${o.others.map(n => LABEL[n]).join(" and ")} has one — pick it above.`;
    return why;
  }
  /** KeogramPanel.notImagingText. `end`: the last column [ms; null: none] of a file that was not finished, for an instant past it (`early`).
   *  Whether the camera ran then is not known (it said "the camera was off"). */
  function notImagingText(code, el, ms, end) {
    const t = hhmm(ms);
    if (el >= 0) return `Not imaging at ${t} UT — daylight at ${code} (Sun ${signed0(el)}°)`;
    if (el > IMAGER_DEG) return `Not imaging at ${t} UT — twilight at ${code} (Sun ${signed0(el)}°)`;
    if (end !== undefined) return `No frame for ${t} UT yet. UCalgary's keogram ${end == null ? "was empty" : `ended at ${hhmm(end)} UT`} when it was loaded. ↻ asks for a newer one.`;
    return `Not imaging at ${t} UT — dark enough (Sun ${signed0(el)}°) but the camera was off`;
  }

  // ───────────────────────── the window ─────────────────────────
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const setText = (el, s) => { if (el.textContent !== s) el.textContent = s; };
  let openWin = null;

  /**
   * Opens `site`'s keogram window over `host` (one at a time). o: {
   *   now(): the instant on screen [ms]; span(): the time machine's [ms, ms], or null;
   *   scrub(ms): move the time machine (null: read-only); jump(ms): move the page's time (outside the span);
   *   lists, listsDay: the page's keogram listings for that UT day ({ network: { site: url } | null }) }.
   */
  function open(host, site, o) {
    if (openWin) openWin.close();
    const D = root.LeoSkyData;
    if (o.lists && o.listsDay != null && D) for (const n of NETS) if (o.lists[n]) D.seedKeogramList(n, o.listsDay, o.lists[n]);
    const code = site.code.toLowerCase(), CODE = code.toUpperCase();
    const el = document.createElement("div");
    el.className = "kw";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", `${CODE} keogram`);
    el.tabIndex = -1;
    const before = document.activeElement;
    el.innerHTML = `
      <div class="kw-h">
        <div class="kw-id"><p class="kw-t"><i class="kw-dot"></i><b>${esc(CODE)}</b><span>${esc(site.name)}</span></p><p class="kw-co"></p></div>
        <div class="kw-chips"></div>
        <label class="kw-night" title="Crop the keogram to the hours the camera ran; off shows the whole UT day"><input type="checkbox" checked> Night</label>
        <label class="kw-night kw-bright" title="Scale the day's keogram so its brightest 0.5 % shows as white, by at most 8×, with one scale for the whole day. Off shows UCalgary's file as published."><input type="checkbox" checked> Brighten</label>
        <button class="kw-re" type="button" title="Ask UCalgary again" aria-label="Ask UCalgary again">↻</button>
        <button class="kw-x" type="button" title="Close" aria-label="Close">×</button>
      </div>
      <div class="kw-k"><canvas></canvas><div class="kw-empty" hidden><p class="kw-et"></p><p class="kw-ed"></p><button type="button" class="kw-again" hidden>Ask again</button></div></div>
      <div class="kw-f">
        <div class="kw-frame"><canvas></canvas><p class="kw-fm"></p></div>
        <div class="kw-fi">
          <p class="kw-fl">ALL-SKY FRAME</p><p class="kw-ft"></p><p class="kw-fs"></p><p class="kw-fc"></p>
          <p class="kw-fp" hidden><progress max="1" value="0"></progress><span></span></p><p class="kw-fh"></p>
        </div>
      </div>
      <div class="kw-foot"><p class="kw-explore">To explore this data further, please visit <a href="${HOME}" target="_blank" rel="noopener">data.phys.ucalgary.ca</a></p>
        <p class="kw-links"><a class="kw-l-keo" target="_blank" rel="noopener" hidden>This day's keogram</a><a class="kw-l-mon" target="_blank" rel="noopener" hidden>This hour's montage</a><a class="kw-l-page" target="_blank" rel="noopener"></a></p>
        <p class="kw-ack"></p><p class="kw-src"></p><p class="kw-src kw-gain"></p></div>`;
    host.appendChild(el);
    if (before && before.matches && before.matches(":focus-visible")) el.classList.add("keyed");   // the ring on the window is for the keyboard, not for a click
    el.focus({ preventScroll: true });                       // Escape then closes it, however it was opened
    const $ = (s) => el.querySelector(s);
    const keoCv = $(".kw-k canvas"), frameCv = $(".kw-frame canvas"), empty = $(".kw-empty"), fm = $(".kw-fm");

    // Night and Brighten are remembered (a click beyond the timeline reloads the page, and the window with it);
    // the opener can name the camera that was picked (`o.picked`), for the same reason
    const pref = (k) => { try { return localStorage.getItem(k) !== "0"; } catch (e) { return true; } };
    const keep = (k, on) => { try { localStorage.setItem(k, on ? "1" : "0"); } catch (e) { /* this visit only */ } };
    // have: UT day → { network: whether the site has a keogram }, of the listings that came in; lists: while listings are asked for, the
    // networks whose own is not in yet; ac: the keogram and frames asked for now; unread: the keograms that came once and were not a picture;
    // failedSheets: hours not answered; noSheets: hours UCalgary lists and does not have; strip.short: not all frames were answered;
    // look: when the day on show, whose files may have grown, is looked at again; quiet: whether the load under way is such a look
    const st = { picked: (site.cams || []).some(c => c[0] === o.picked) ? o.picked : null,
                 night: pref("helios-keogram-night"), bright: pref("helios-keogram-bright"), reload: 0, availKey: "", lists: null, dayTask: "", ac: null,
                 days: new Map(), have: new Map(), sheets: new Map(), listed: new Map(), hourURLs: new Map(), failedSheets: new Set(), noSheets: new Set(), unread: new Set(),
                 strip: { loaded: 0, total: 0, short: false }, again: null, tries: 0, look: Infinity, quiet: false, dirty: true, lastMs: NaN, lastSent: 0, tile: null, closed: false };
    const dayID = (net, dk) => `${net}|${code}|${dk}`, sheetID = (id, h) => `${id}|${h}`;
    const touch = () => { st.dirty = true; };

    const network = (ms) => {
      const inS = inServiceOnDay(site, ms);
      if (st.picked && (!inS.length || inS.includes(st.picked))) return st.picked;
      return autoNetwork(ms, inS);
    };
    /** The first camera with a keogram that day. One whose listing is on its way is waited for, so that the camera on show does not go to
     *  the next one and back. */
    function autoNetwork(ms, inS) {
      const nets = inS.length ? inS : (site.cams || []).map(c => c[0]), have = st.have.get(isoDay(ms)) || new Map();
      for (const n of nets) {
        if (have.get(n)) return n;
        if (!have.has(n) && st.lists && st.lists.has(n)) break;
      }
      return nets[0] || "themis";
    }

    // What was not answered is asked for again at `st.again.at`; `st.tries` counts the rounds since the last answer. There is no
    // timer: the frame loop looks at the clock, so a window that is closed, or in a hidden tab, asks for nothing.
    function askLater() {
      const rest = D.resting().ucalgary, wait = againWait(st.tries, rest);
      st.again = { at: Date.now() + wait, wait, rest: rest > 0 };
      touch();
    }
    const answered = () => { st.tries = 0; touch(); };
    /** Keeps whether the site has a `net` keogram on the day `dk`, from a listing that came in. */
    function note(dk, net, map) {
      if (!st.have.has(dk)) st.have.set(dk, new Map());
      const have = st.have.get(dk);
      if (!have.has(net)) answered();
      have.set(net, !!map[code]);
    }
    /** The cameras in service whose listing for the day has not come in. */
    const unlisted = (dk, inS) => inS.filter(n => !(st.have.has(dk) && st.have.get(dk).has(n)));

    // Which of the site's cameras have a keogram that UT day (the chips' dots), each as its listing comes in (one that hung held the
    // others back for 42 s). When a day is chosen every camera is asked about, known or not: LeoSkyData answers for a settled day from
    // its own copy, and asks again about a recent one, as UCalgary goes on posting. Later, only those missing (`ask`). Then the camera
    // on show is locked in, but not one without a keogram while a listing is missing: another may have run (after an outage the
    // window stayed on the first camera).
    async function loadAvailability(ms, inS, ask = inS) {
      const dk = isoDay(ms), run = (st.lists = new Set(ask)), dropped = () => st.closed || st.lists !== run;
      await Promise.all(ask.map(async (n) => {
        const map = await D.keogramList(n, ms).catch(() => null);
        if (dropped()) return;
        run.delete(n);
        if (map) note(dk, n, map);
        touch();
      }));
      if (dropped()) return;
      st.lists = null;
      const have = st.have.get(dk), left = unlisted(dk, inS).length, auto = autoNetwork(ms, inS);
      if (st.picked == null && (!left || (have && have.get(auto)))) st.picked = auto;
      if (left) askLater();
      touch();
    }
    // The keogram, then the day's frame strip — keyed on the day, so a scrub inside it only moves the cursor. Each tells whether
    // all it asked for was answered. A load that was dropped writes nothing: one that ended late wiped the day loaded since, and
    // the window said "Loading" for good.
    async function loadDay(net, ms, id, signal) {
      const cur = st.days.get(id), was = cur ? cur.state : "", shown = was === "ready" ? cur : null;       // shown: stays until a newer one is in
      if (was === "gone" || was === "unread" || (shown && !shown.old)) return true;
      const loading = () => { if (!shown) { st.days.set(id, { state: "loading" }); touch(); } };
      const failed = (unread) => { if (shown) shown.unread = unread; else st.days.set(id, { state: "failed", unread }); return false; };
      if (was !== "missing") loading();                       // a day without a keogram says so until a newer listing has one
      const map = await D.keogramList(net, ms).catch(() => null);
      if (signal.aborted) return false;
      if (!map) return was === "missing" || failed(false);
      note(isoDay(ms), net, map);
      const url = map[code], at = Date.now();
      if (!url) { st.days.set(id, { state: "missing" }); return true; }
      loading();
      let came = false;
      try {
        const blob = await D.keogramImage(st.unread.has(id) ? anew(url, at) : url, signal);
        if (signal.aborted) return false;
        came = true; answered();
        const bmp = await createImageBitmap(blob);
        const cv = document.createElement("canvas");
        cv.width = bmp.width; cv.height = bmp.height;
        const g = cv.getContext("2d", { willReadFrequently: true });
        g.drawImage(bmp, 0, 0);
        if (bmp.close) bmp.close();
        const img = g.getImageData(0, 0, cv.width, cv.height), has = maskBlank(img.data, cv.width, cv.height);
        g.putImageData(img, 0, 0);
        // the brightened copy (KeogramStretch), when the file does not already use its range
        const hist = brightnessHistogram(img.data, cv.width, cv.height, has), gain = stretchGain(hist), sat = saturatedShare(hist);
        let bright = null;
        if (gain >= STRETCH.minGain) {
          bright = document.createElement("canvas");
          bright.width = cv.width; bright.height = cv.height;
          bright.getContext("2d").putImageData(new ImageData(brighten(img.data, gain), cv.width, cv.height), 0, 0);
        }
        if (signal.aborted) return false;
        st.unread.delete(id);
        st.days.set(id, { state: "ready", canvas: cv, bright, gain, sat, has, url, file: url.slice(url.lastIndexOf("/") + 1), at, hours: new Set() });
        for (const k of st.days.keys()) { if (st.days.size <= 6) break; if (k !== id) st.days.delete(k); }
        touch();
        return true;
      } catch (e) {
        if (signal.aborted) return false;
        // It came and is not a picture: asked for once more, as it may have been read half written. (That was taken for no answer, and a
        // broken file was downloaded every 5 min.)
        if (came && !st.unread.has(id)) { st.unread.add(id); return failed(true); }
        if (!came && (!e || e.kind !== "notFound")) return failed(false);
        if (shown) shown.old = false; else st.days.set(id, { state: came ? "unread" : "gone" });       // answers (gone: listed, but HTTP 404)
        return true;
      }
    }
    async function loadStrip(net, ms, id, signal) {
      const day = st.days.get(id);
      if (!day || day.state !== "ready") return true;
      const bySite = await D.montageList(net, ms).catch(() => null);
      if (signal.aborted || !bySite) return false;
      const hours = bySite[code] || {}, n = day.has.length, running = unfinished(dayStart(ms), START, net);
      /** Whether a montage ends before the keogram does in its hour. LeoSkyData keeps one as it first came, and on a running night the LEO
       *  view may have asked for it before UCalgary's last addition: its later tiles are blank (drawn as white frames, 2026-12-22). One that came
       *  long after its hour (`at`) is whole. */
      const behind = (m, h) => { const c = running && !(m.at - dayStart(ms) >= (h + 1 + (net === "rego" ? 48 : 3)) * HOUR) ? day.has.lastIndexOf(1, (h + 1) * n / 24 - 1) : -1; return c >= h * n / 24 && blankTile(m, Math.floor(c * 1440 / n) % 60); };
      // (day.hours: the hours answered since this keogram came)
      const inHand = (h) => { const sid = sheetID(id, h), m = st.sheets.get(sid); return st.noSheets.has(sid) || (!!m && (day.hours.has(h) || !behind(m, h))); };
      if (!st.listed.has(id)) answered();
      st.listed.set(id, new Set(Object.keys(hours).map(Number)));
      st.hourURLs.set(id, hours);
      const cursor = clamp(Math.floor((o.now() - dayStart(ms)) / HOUR), 0, 23), late = (h) => (st.failedSheets.has(sheetID(id, h)) ? 1 : 0);
      const order = Object.keys(hours).map(Number).sort((a, b) => Math.abs(a - cursor) - Math.abs(b - cursor) || a - b);
      const pending = order.filter(h => !inHand(h)).sort((a, b) => late(a) - late(b));       // an hour that failed: after those not asked for yet
      for (const h of pending) st.failedSheets.delete(sheetID(id, h));
      const strip = (st.strip = { loaded: order.length - pending.length, total: order.length, short: false });
      // the newest day's sheets kept; older days go first when over the cap
      if (st.sheets.size + pending.length > SHEET_CAP) for (const k of [...st.sheets.keys()]) if (!k.startsWith(id + "|")) st.sheets.delete(k);
      touch();
      const get = async (url) => {
        let m = await D.montage(url, signal);
        // The request is shared with the LEO view's sky pictures. When they asked first and then dropped it, this
        // caller got their null: asked again under this window's own signal (twice at most).
        for (let again = 0; !m && again < 2 && !signal.aborted && D.montageMiss(url) === "cancelled"; again++) m = await D.montage(url, signal);
        return m;
      };
      const hour = async (h) => {
        const sid = sheetID(id, h);
        let url = hours[h], m = st.sheets.get(sid) || await get(url);
        if (m && !signal.aborted && behind(m, h)) { st.sheets.set(sid, m); url = anew(url, day.at); m = await get(url); }       // (the older one is shown until then)
        if (signal.aborted) return;
        if (m || D.montageMiss(url) === "notFound") {                                        // (a listed montage that is not there is an answer)
          if (m) st.sheets.set(sid, m); else if (!st.sheets.has(sid)) st.noSheets.add(sid);
          day.hours.add(h); strip.loaded++; missed = 0; answered();
        } else { st.failedSheets.add(sid); missed++; }
        touch();
      };
      // Three at a time, until four in a row are not answered: UCalgary is out, and the rest of the night waits with them (the gate
      // tries each twice, so a night of 24 h was 48 requests to a server that was out). Four, so that three broken hours beside
      // the cursor do not hold back the others.
      let next = 0, busy = 0, missed = 0;
      await new Promise((done) => {
        const go = () => {
          while (next < pending.length && busy < 3 && busy + missed < 4 && !signal.aborted) { busy++; hour(pending[next++]).catch(() => { missed++; }).then(() => { busy--; go(); }); }
          if (!busy) done();
        };
        go();
      });
      return strip.loaded === strip.total;
    }
    /** Asks for what is not in hand of the day and camera on show, and again later for what is not answered. `quiet`: a look at what may have
     *  grown (`lookAt`), of which the window says nothing unless it fails. */
    function loadChosen(net, ms, id, quiet = false) {
      const ac = (st.ac = new AbortController()), signal = ac.signal;
      st.strip.short = false; st.quiet = quiet; st.look = Infinity;
      (async () => (await loadDay(net, ms, id, signal)) && !signal.aborted && loadStrip(net, ms, id, signal))().catch(() => false).then((all) => {
        if (signal.aborted) return;
        st.ac = null;
        if (!all) { st.strip.short = true; askLater(); } else st.look = lookAt(net, ms, id);
        touch();
      });
    }
    /** When a day whose files may still be written anew, or one that may still get a keogram, is looked at again: in 5 min while its night is being
     *  posted, else in an hour. (Until 2026-12-22 an open window stayed as it was, beside a globe that went on.) As with `again` there is no timer. */
    function lookAt(net, ms, id) {
      const d = st.days.get(id), d0 = dayStart(ms), now = Date.now(), p = position(site, ms);
      const grows = !!d && (d.state === "ready" ? unfinished(d0, d.at, net) : d.state === "missing" && mayCome(d0, now) && hasNight(p.lat, p.lon, d0));
      return grows ? now + (unfinished(d0, now) ? AGAIN.most : HOUR) : Infinity;
    }
    const lookDue = () => !st.again && !st.ac && Date.now() >= st.look;
    function sync(ms) {
      const inS = inServiceOnDay(site, ms), dk = isoDay(ms), aKey = `${dk}|${st.reload}`;
      if (aKey !== st.availKey) { st.availKey = aKey; st.lists = null; if (inS.length) loadAvailability(ms, inS); }
      const net = network(ms), id = dayID(net, dk), tKey = `${net}|${dk}|${st.reload}`;
      if (tKey !== st.dayTask) {
        // another day or camera, or Ask again: asked for at once. What waited for the one before is dropped with its count.
        st.dayTask = tKey;
        if (st.ac) st.ac.abort();
        st.ac = null; st.again = null; st.tries = 0; st.look = Infinity;
        st.strip = { loaded: 0, total: 0, short: false };
        if (inS.includes(net)) loadChosen(net, ms, id);
        if (!st.lists && unlisted(dk, inS).length) askLater();       // another camera's listing is still missing
        touch();
      } else if (st.again && Date.now() >= st.again.at) {
        const rest = D.resting().ucalgary, d = st.days.get(id);
        if (rest > 0) st.again = { at: Date.now() + rest, wait: rest, rest: true };          // a cooldown that began meanwhile
        else {
          st.again = null; st.tries++;
          if (!st.lists && unlisted(dk, inS).length) loadAvailability(ms, inS, unlisted(dk, inS));
          if (!st.ac && inS.includes(net) && (!d || d.old || d.state === "failed" || st.strip.short)) loadChosen(net, ms, id);
        }
        touch();
      } else if (lookDue()) {
        const d = st.days.get(id);
        if (d && d.state === "ready") d.old = true;
        if (!st.lists) loadAvailability(ms, inS);
        loadChosen(net, ms, id, true);
        touch();
      }
    }

    // ── the keogram ──
    const canScrub = () => !!o.scrub;
    const span = () => (o.span ? o.span() : null);
    function spanNote() {
      if (!canScrub()) return "Keogram — UT across, south to north up";
      return !o.jump ? "Click or drag to move the HSO time machine here"
        : "Click or drag to move the HSO time machine here. Shaded = outside the loaded timeline: a click there moves the app's time to that instant.";
    }
    function sizeCanvas(cv, w, h) {
      const dpr = Math.min(root.devicePixelRatio || 1, 2), W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      const g = cv.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      return g;
    }
    function label(g, s, x, y, font, color, align = "center") {
      g.font = font; g.fillStyle = color; g.textAlign = align; g.textBaseline = "middle"; g.fillText(s, x, y);
    }
    function drawKeogram(day, ms) {
      const W = keoCv.clientWidth || 520, H = KEO_HEIGHT, g = sizeCanvas(keoCv, W, H), plot = plotRect(W, H);
      const win = nightWindow(day.has, st.night), len = spanOf(win), d0 = dayStart(ms);
      g.clearRect(0, 0, W, H);
      // the hours with no images are dark gray, so they do not read as a dark sky (the file paints them white)
      g.fillStyle = C.none; g.fillRect(plot.x, plot.y, plot.w, plot.h);
      const r = imageRect(win, plot);
      g.save(); g.beginPath(); g.rect(plot.x, plot.y, plot.w, plot.h); g.clip();
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "medium";
      g.drawImage(st.bright && day.bright ? day.bright : day.canvas, r.x, plot.y, r.w, plot.h);
      g.restore();
      // the hours the time machine does not reach, shaded, with what a click there does
      const sp = span();
      if (sp && canScrub()) {
        for (const p of outsideParts(win, (sp[0] - d0) / 1000, (sp[1] - d0) / 1000)) {
          const xa = xAt(p.a, win, plot), xb = xAt(p.b, win, plot);
          g.fillStyle = "rgba(0,0,0,0.5)";                 // over the picture only: the hours with no images stay gray
          for (const [ca, cb] of dataRuns(day.has)) {
            const x0 = Math.max(xa, r.x + ca / day.has.length * r.w), x1 = Math.min(xb, r.x + cb / day.has.length * r.w);
            if (x1 > x0) g.fillRect(x0, plot.y, x1 - x0, plot.h);
          }
          const ex = p.a <= win.t0 ? xb : xa;
          g.save(); g.setLineDash([3, 3]); g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 1;
          g.beginPath(); g.moveTo(ex, plot.y); g.lineTo(ex, plot.y + plot.h); g.stroke(); g.restore();
          const s = o.jump ? "outside the timeline · click to go there" : "outside the timeline";
          g.font = `600 8.5px ${UI}`;
          if (g.measureText(s).width + 12 < xb - xa) label(g, s, (xa + xb) / 2, plot.y + plot.h - 10, `600 8.5px ${UI}`, "rgba(255,255,255,0.75)");
        }
      }
      g.strokeStyle = C.hair; g.lineWidth = 1; g.strokeRect(plot.x + 0.5, plot.y + 0.5, plot.w - 1, plot.h - 1);
      // UT along the bottom; N and S on the meridian, the zenith mid-height
      for (const t of hourTicks(win, plot.w)) {
        const x = xAt(t.h * 3600, win, plot);
        g.strokeStyle = C.muted; g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(x, plot.y + plot.h); g.lineTo(x, plot.y + plot.h + 3); g.stroke();
        label(g, t.label, x, plot.y + plot.h + 10, `8.5px ${MONO}`, C.sec2);
      }
      label(g, "UT", plot.x - 10, plot.y + plot.h + 10, `600 8px ${MONO}`, C.muted);
      label(g, "N", plot.x - 10, plot.y + 7, `700 9px ${MONO}`, C.sec);
      label(g, "S", plot.x - 10, plot.y + plot.h - 7, `700 9px ${MONO}`, C.sec);
      g.strokeStyle = C.muted; g.lineWidth = 0.8;
      g.beginPath(); g.moveTo(plot.x - 4, plot.y + plot.h / 2); g.lineTo(plot.x, plot.y + plot.h / 2); g.stroke();
      // the cursor: a gold line at the instant on screen, or where it is when off the cropped night
      const tc = (ms - d0) / 1000, stamp = hhmmss(ms);
      g.font = `600 9px ${MONO}`;
      if (tc >= win.t0 && tc <= win.t1) {
        const x = xAt(tc, win, plot);
        g.beginPath(); g.moveTo(x, plot.y); g.lineTo(x, plot.y + plot.h);
        g.strokeStyle = "rgba(0,0,0,0.55)"; g.lineWidth = 3; g.stroke();
        g.strokeStyle = C.gold; g.lineWidth = 1.3; g.stroke();
        g.beginPath(); g.moveTo(x - 4, plot.y); g.lineTo(x + 4, plot.y); g.lineTo(x, plot.y + 5); g.closePath(); g.fillStyle = C.gold; g.fill();
        const tw = g.measureText(stamp).width, right = x + 6 + tw + 6 < plot.x + plot.w;
        const bx = right ? x + 5 : x - 5 - tw - 6;
        box(g, bx, plot.y + 4, tw + 6, 13);
        label(g, stamp, bx + 3, plot.y + 10.5, `600 9px ${MONO}`, C.gold, "left");
      } else {
        const left = tc < win.t0, s = left ? `◂ ${stamp} UT` : `${stamp} UT ▸`, tw = g.measureText(s).width;
        const bx = left ? plot.x + 4 : plot.x + plot.w - tw - 10;
        box(g, bx, plot.y + 4, tw + 6, 13);
        label(g, s, bx + 3, plot.y + 10.5, `600 9px ${MONO}`, C.gold, "left");
      }
    }
    function box(g, x, y, w, h) {
      g.beginPath();
      if (g.roundRect) g.roundRect(x, y, w, h, 3); else g.rect(x, y, w, h);
      g.fillStyle = "rgba(0,0,0,0.62)"; g.fill();
    }
    // a click or drag moves the time machine (at most 20 times a second); a release outside the span moves the page's time
    let dragOn = false;
    const timeAtEvent = (e) => {
      const day = currentDay();
      if (!day) return null;
      const r = keoCv.getBoundingClientRect(), plot = plotRect(r.width, KEO_HEIGHT), ms = o.now();
      return dayStart(ms) + 1000 * secAtX(e.clientX - r.left, nightWindow(day.has, st.night), plot);
    };
    keoCv.addEventListener("pointerdown", (e) => {
      if (!canScrub() || e.button !== 0 || !currentDay()) return;
      dragOn = true; keoCv.setPointerCapture(e.pointerId);
      const t = timeAtEvent(e), sp = span();
      if (t != null && (!sp || (t >= sp[0] && t <= sp[1]))) { st.lastSent = performance.now(); o.scrub(t); }
      e.preventDefault();
    });
    keoCv.addEventListener("pointermove", (e) => {
      if (!dragOn || performance.now() - st.lastSent <= 50) return;
      const t = timeAtEvent(e), sp = span();
      if (t == null) return;
      st.lastSent = performance.now();
      o.scrub(sp ? clamp(t, sp[0], sp[1]) : t);
    });
    const release = (e) => {
      if (!dragOn) return;
      dragOn = false;
      const t = timeAtEvent(e), sp = span();
      if (t == null || e.type === "pointercancel") return;
      if (sp && (t < sp[0] || t > sp[1]) && o.jump) o.jump(t, st.picked); else o.scrub(sp ? clamp(t, sp[0], sp[1]) : t);
    };
    keoCv.addEventListener("pointerup", release);
    keoCv.addEventListener("pointercancel", release);

    function currentDay() {
      const ms = o.now(), d = st.days.get(dayID(network(ms), isoDay(ms)));
      return d && d.state === "ready" ? d : null;
    }

    // ── the all-sky frame under the cursor ──
    function frameContent(ms) {
      const net = network(ms), id = dayID(net, isoDay(ms)), d = st.days.get(id);
      const secs = (ms - dayStart(ms)) / 1000, hour = clamp(Math.floor(secs / 3600), 0, 23), minute = clamp(Math.floor((secs % 3600) / 60), 0, 59);
      if (!d || d.state === "loading") return { loading: true };
      const p = position(site, ms), d0 = dayStart(ms);
      if (d.state === "missing") return { msg: mayCome(d0, Date.now()) && hasNight(p.lat, p.lon, d0) ? "No frames to show" : "No imaging that UT day" };
      if (d.state !== "ready") return { msg: "Not loaded" };
      // A picture in hand is shown, whatever the keogram says of its minute: the hour's file can be newer than the day's
      const sid = sheetID(id, hour), sheet = st.sheets.get(sid);
      if (sheet && !blankTile(sheet, minute)) {
        const r = tileRect(minute, sheet.w, sheet.h);
        return { tile: { sid, minute, r, sheet }, px: `${r.w}×${r.h} px` };
      }
      // "yet" only of what may still come: past the last that is posted, and not hours after it (an hour long past was "not … yet" all day)
      const comes = unfinished(d0, d.at, net) && early(ms, d.at, net), listed = st.listed.get(id);
      if (!imagingAt(d.has, secs)) {
        const last = lastCol(d.has), end = last == null ? null : d0 + last * DAY / d.has.length;
        return { msg: notImagingText(CODE, sunElevationDeg(p.lat, p.lon, ms), ms, comes && (end == null || ms > end) ? end : undefined) };
      }
      if ((listed && !listed.has(hour)) || st.noSheets.has(sid)) return { msg: `No summary frame for ${pad(hour)} UT${comes && hour >= Math.max(-1, ...listed || []) ? " yet" : ""}` };
      if (st.failedSheets.has(sid) || (st.strip.short && !sheet)) return { msg: "Not loaded" };
      if (!sheet || (st.ac && !st.quiet)) return { loading: true };
      let last = 59; while (last > minute && blankTile(sheet, last)) last--;
      return { msg: `No summary frame for ${hhmm(ms)} UT${comes && last === minute ? " yet" : ""}` };          // (its tile is blank)
    }
    function drawTile(t) {
      const side = frameCv.clientWidth || 150, g = sizeCanvas(frameCv, side, side);
      const key = `${t.sid}|${t.minute}`;
      if (!st.tile || st.tile.key !== key) {
        const c = document.createElement("canvas");
        c.width = t.r.w; c.height = t.r.h;
        const img = new ImageData(t.r.w, t.r.h), src = t.sheet.rgba, W = t.sheet.w;
        for (let y = 0; y < t.r.h; y++) img.data.set(src.subarray(((t.r.y + y) * W + t.r.x) * 4, ((t.r.y + y) * W + t.r.x + t.r.w) * 4), y * t.r.w * 4);
        c.getContext("2d").putImageData(img, 0, 0);
        st.tile = { key, c };
      }
      const s = Math.min(side / t.r.w, side / t.r.h), w = t.r.w * s, h = t.r.h * s;
      g.fillStyle = "#000"; g.fillRect(0, 0, side, side);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
      g.drawImage(st.tile.c, (side - w) / 2, (side - h) / 2, w, h);
    }

    // ── each frame: what changed is drawn ──
    const chips = $(".kw-chips"), night = $(".kw-night:not(.kw-bright) input"), bright = $(".kw-bright input");
    let chipsKey = "";
    function renderChips(ms, net, inS) {
      const have = st.have.get(isoDay(ms)), key = `${inS.join()}|${net}|${have ? [...have].join() : ""}`;
      if (key === chipsKey) return;
      chipsKey = key;
      chips.innerHTML = inS.map((n) => {
        const has = have ? have.get(n) : undefined;
        const tip = BLURB[n] + (has === true ? "\nKeogram available for this UT day." : has === false ? "\nNo keogram for this UT day." : "\nUCalgary has not answered for this UT day yet. The window keeps asking.");
        return `<button type="button" class="kw-chip${n === net ? " on" : ""}" data-net="${esc(n)}" style="--c:${COLOR[n]}" title="${esc(tip)}"><i class="${has === true ? "y" : has === false ? "n" : ""}"></i>${esc(SHORT[n])}</button>`;
      }).join("");
    }
    chips.addEventListener("click", (e) => { const b = e.target.closest("[data-net]"); if (b) { st.picked = b.dataset.net; touch(); } });
    night.checked = st.night; bright.checked = st.bright;
    night.addEventListener("change", () => { st.night = night.checked; keep("helios-keogram-night", st.night); touch(); });
    bright.addEventListener("change", () => { st.bright = bright.checked; keep("helios-keogram-bright", st.bright); touch(); });
    // ↻ and Ask again: the listings, the keogram and what is missing are asked for at once. What is on show stays until the new one
    // is in: the dots, the keogram, the frames in hand.
    const reload = () => {
      for (const [k, d] of st.days) if (d.state === "ready") d.old = true; else st.days.delete(k);
      st.failedSheets.clear(); st.noSheets.clear(); st.unread.clear(); st.reload++; touch();
    };
    $(".kw-re").addEventListener("click", reload);
    $(".kw-again").addEventListener("click", reload);
    $(".kw-x").addEventListener("click", () => close());

    function render(ms) {
      sync(ms);
      const net = network(ms), inS = inServiceOnDay(site, ms), dk = isoDay(ms), id = dayID(net, dk), d = st.days.get(id);
      const p = position(site, ms), el_ = sunElevationDeg(p.lat, p.lon, ms);
      $(".kw-dot").style.background = COLOR[net];
      $(".kw-id").title = NOTE[code] || BLURB[net];
      setText($(".kw-co"), `${coordText(p.lat, p.lon)} · ${dk} UT`);
      renderChips(ms, net, inS);
      keoCv.title = spanNote();
      keoCv.classList.toggle("scrub", canScrub());
      // the keogram, or why there is none
      let emptyState = null;
      if (!inS.includes(net)) {
        emptyState = { t: `No camera in service at ${CODE} on ${dk} UT`, d: spans(site) + (ms < FIRST_LIGHT ? " — THEMIS ASI, the first cameras this page draws, began in December 2005." : ".") };
      } else if (!d || d.state === "loading") {
        emptyState = { t: `Loading the ${LABEL[net]} keogram for ${dk} UT…`, d: "", busy: true };
      } else if (d.state === "missing") {
        const have = st.have.get(dk), left = unlisted(dk, inS);
        const others = (site.cams || []).map(c => c[0]).filter((n, i, a) => a.indexOf(n) === i && n !== net && have && have.get(n));
        // a camera whose listing is missing: said, as the window goes to that camera when it has a keogram
        const more = left.length ? ` Whether ${left.map(n => LABEL[n]).join(" or ")} has one is not known yet. ${st.again ? againText(st.again).join(". ") : "Asking UCalgary…"}` : "";
        emptyState = { t: `No ${LABEL[net]} keogram for ${CODE} on ${dk} UT`, d: missingReason({ code: CODE, lat: p.lat, lon: p.lon, dayMs: dayStart(ms), now: Date.now(), others }) + more, retry: !!(more && st.again) };
      } else if (d.state === "failed") {
        const [what, when] = againText(st.again, d.unread);
        emptyState = { t: what, d: when, retry: true };
      } else if (d.state === "unread") {
        emptyState = { t: `UCalgary's ${LABEL[net]} keogram file for ${CODE} on ${dk} UT could not be read`, d: "It was downloaded twice.", retry: true };
      } else if (d.state === "gone") {
        emptyState = { t: `UCalgary lists a ${LABEL[net]} keogram for ${CODE} on ${dk} UT, but the file is not there`, d: "Its archive answered “not found” (HTTP 404).", retry: true };
      }
      empty.hidden = !emptyState; keoCv.hidden = !!emptyState;
      if (emptyState) {
        setText($(".kw-et"), emptyState.t); setText($(".kw-ed"), emptyState.d);
        $(".kw-ed").hidden = !emptyState.d; $(".kw-again").hidden = !emptyState.retry;
        empty.classList.toggle("busy", !!emptyState.busy);
      } else drawKeogram(d, ms);
      // the frame
      const fc = frameContent(ms);
      frameCv.hidden = !fc.tile; fm.hidden = !!fc.tile;
      if (fc.tile) drawTile(fc.tile);
      else { fm.classList.toggle("busy", !!fc.loading); setText(fm, fc.loading ? "" : fc.msg); }
      setText($(".kw-ft"), `${hhmmss(ms)} UT`);
      const fs = $(".kw-fs");
      setText(fs, `Sun ${signed0(el_)}° at ${CODE}`);
      fs.style.color = el_ < IMAGER_DEG ? C.green : C.gold;
      setText($(".kw-fc"), fc.tile ? `The 1-minute summary frame (${fc.px}) from the camera's hourly montage — its stamp is in the corner.`
        : "1-minute summary frames from the camera's hourly montages.");
      // the hours in hand while they load; what was not answered, and when it is asked for again
      const fp = $(".kw-fp"), s = st.strip, count = s.loaded < s.total && !(st.ac && st.quiet) ? `${s.loaded}/${s.total} h of frames` : "";
      const shown = !!d && d.state === "ready", waits = shown && s.short, renews = shown && d.old && !!st.ac && !st.quiet;
      fp.hidden = !(count || waits || renews);
      if (!fp.hidden) {
        const pr = fp.querySelector("progress"), says = fp.querySelector("span");
        pr.hidden = !count || waits; pr.max = s.total || 1; pr.value = s.loaded;
        says.style.font = waits ? `9.5px/1.3 ${UI}` : ""; says.style.color = waits ? C.sec : "";
        setText(says, waits ? `${count && `${count}. `}${againText(st.again, d.old && d.unread).join(". ")}` : count || "Asking UCalgary again…");
      }
      setText($(".kw-fh"), canScrub() ? "Play the HSO timebar to animate; click the keogram to jump." : "Pinned to this window's time.");
      // the footer: UCalgary's platform, the files on screen (the day's keogram, the hour's montage the frame is cut
      // from) and the network's page, then the camera's acknowledgment
      const ack = $(".kw-ack");
      setText(ack, ACK[net]); ack.title = ACK[net];
      const link = (a, href, text) => {
        a.hidden = !href;
        if (!href) return;
        if (a.getAttribute("href") !== href) { a.setAttribute("href", href); a.title = href; }
        if (text) setText(a, text);
      };
      link($(".kw-l-keo"), d && d.state === "ready" ? d.url : null);
      const hourly = st.hourURLs.get(id), hr = clamp(Math.floor((ms - dayStart(ms)) / HOUR), 0, 23);
      link($(".kw-l-mon"), hourly && hourly[hr] ? hourly[hr] : null);
      link($(".kw-l-page"), PAGE[net], `About ${LABEL[net]}`);
      setText($(".kw-src:not(.kw-gain)"), "Source: data.phys.ucalgary.ca" + (d && d.state === "ready" ? ` · ${d.file} · gray: no images` : ""));
      const gl = $(".kw-gain"), ready = !!(d && d.state === "ready");
      gl.hidden = !ready;
      if (ready) setText(gl, brightnessNote(d.gain, !!d.bright, st.bright, d.sat));
    }
    let raf = 0, lastW = 0;
    const tick = () => {
      if (st.closed || !el.isConnected) { close(); return; }
      const ms = o.now(), w = keoCv.clientWidth;
      if (ms !== st.lastMs || st.dirty || w !== lastW || (st.again && Date.now() >= st.again.at) || lookDue()) { st.lastMs = ms; st.dirty = false; lastW = w; render(ms); }
      raf = requestAnimationFrame(tick);
    };

    // the window moves by its header
    const head = $(".kw-h");
    let move = null;
    head.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button, input, label")) return;
      const r = el.getBoundingClientRect(), hr = host.getBoundingClientRect();
      move = { dx: e.clientX - r.left, dy: e.clientY - r.top, hr };
      head.setPointerCapture(e.pointerId);
    });
    head.addEventListener("pointermove", (e) => {
      if (!move) return;
      const hr = move.hr, w = el.offsetWidth, h = el.offsetHeight;
      el.style.left = `${clamp(e.clientX - hr.left - move.dx, 0, Math.max(0, hr.width - w))}px`;
      el.style.top = `${clamp(e.clientY - hr.top - move.dy, 0, Math.max(0, hr.height - Math.min(h, 60)))}px`;
      el.style.right = "auto";
    });
    const endMove = () => { move = null; };
    head.addEventListener("pointerup", endMove);
    head.addEventListener("pointercancel", endMove);
    el.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });

    function close() {
      if (st.closed) return;
      st.closed = true;
      if (st.ac) st.ac.abort();
      cancelAnimationFrame(raf);
      const inside = el.contains(document.activeElement);
      el.remove();
      if (inside && before && before.isConnected && before.focus) before.focus({ preventScroll: true });
      if (openWin === api) openWin = null;
    }
    const api = { close, el, _state: st };
    openWin = api;
    tick();
    return api;
  }

  const api = {
    /** Checks: the window open now ({ close, el, _state }), or null. */
    get current() { return openWin; },
    open, cardLines, legendStatus, sunLine, dataLine, sunElevationDeg, spans, camSpan, inServiceOnDay, networksAt, coordText,
    LABEL, SHORT, COLOR, NETS, DARK_DEG, IMAGER_DEG, PAGE, EXPLORE, HOME, ACK,
    _test: { maskBlank, stretchGain, brightnessHistogram, brighten, brightnessNote, saturatedShare, dataRuns, STRETCH, nightWindow, column, imagingAt, plotRect, xAt, secAtX, imageRect, hourTicks, outsideParts, tileRect, blankTile,
             missingReason, notImagingText, againWait, waitText, signed0, FIRST_LIGHT },
  };
  root.Keogram = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

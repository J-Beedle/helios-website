/* Test answers for Helios Live's present (app.html?t=now): made up, shaped on real days, for tools/conditions_shot.js.
 * Never loaded by a page. The storm follows the course of 10–11 May 2024 (G5); its numbers are test data, not the archive's.
 *
 *   open(name) → answer(url): an object or text to give back; "fail" (refused); "stall" (never answered); undefined (ask the
 *   real server). Names: quiet, storm, southturn, flare, stale, refused, silent, nasa-silent, day (aurora over a day side); and what
 *   went wrong on 2026-12-24: kpreset (the first minutes of a new three-hour block in a storm), kpstopped (NOAA's 1-minute Kp
 *   stopped at 8 hours ago), messages (a watch replaced by a lower one, a canceled extension), protonwarning, cmelate (a CME due in
 *   80 hours), cmegraze (the same, and it only grazes Earth), norun (a CME aimed at Earth that no model has run yet), nokplist (NOAA's list of Kp is empty), kpold (the list ends nine hours ago and there is no 1-minute Kp), flarenow (a flare that is still on, not in the week's list yet), untimed and
 *   untimedlate (the wind is there, the L1 spacecraft's position is refused, or has not come yet),
 *   orbits (SSCWeb answers after 4 s, with made-up orbits).
 */
"use strict";
const MIN = 60e3, H = 3600e3, DAY = 24 * H, DEG = Math.PI / 180;
const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const iso = (ms) => new Date(ms).toISOString().slice(0, 19), isoZ = (ms) => iso(ms) + "Z", p2 = (n) => String(n).padStart(2, "0");
const wave = (t, s) => 0.6 * Math.sin(t / 9 + s) + 0.3 * Math.sin(t / 3.7 + 2 * s) + 0.25 * Math.sin(t / 1.9 + 5 * s);
const mix = (a, b, u) => a + (b - a) * Math.max(0, Math.min(1, u));

/** The wind at L1 `ago` minutes ago: { v, n, by, bz, T }. */
const WIND = {
  quiet: (m) => ({ v: 342 + 8 * wave(m / 30, 1), n: 5 + wave(m / 12, 2), by: 2 + wave(m / 15, 3), bz: 0.6 + 1.3 * wave(m / 11, 4), T: 4e4 }),
  storm(m) {                                                    // a shock 10 h ago, then a long southward field
    if (m > 600) return { v: 455 + 8 * wave(m / 20, 1), n: 5 + wave(m / 12, 2), by: 2 + 2 * wave(m / 15, 3), bz: 1 + 2.5 * wave(m / 11, 4), T: 8e4 };
    const u = (600 - m) / 600, sheath = m > 430;
    return { v: mix(690, 790, u) + 14 * wave(m / 9, 1), n: Math.max(3, (sheath ? 34 : mix(26, 11, u)) + 6 * wave(m / 8, 2)), by: 14 * Math.sin(m / 90) + 5 * wave(m / 7, 3),
      bz: sheath ? -13 + 20 * wave(m / 6, 4) : mix(-39, -22, u) + 7 * wave(m / 10, 4), T: 6e5 };
  },
  southturn: (m) => (m > 41 ? WIND.quiet(m) : { v: mix(395, 520, (41 - m) / 9) + 6 * wave(m / 9, 1), n: 16 + 3 * wave(m / 8, 2), by: -6 + 2 * wave(m / 7, 3), bz: mix(-3, -15.5, (41 - m) / 7) + 1.6 * wave(m / 6, 4), T: 2e5 }),
};
/** Kp of the 3-hour blocks: the last sixteen, then the next twenty-four. */
const KP = {
  quiet: [[1.33, 1, 0.67, 1, 1.33, 1.67, 1, 0.67, 1, 1.33, 1, 0.67, 0.33, 0.67, 1, 1.33], [1.33, 1.33, 1.67, 2, 2, 1.67, 1.33, 1.33, 1.67, 2, 2.33, 2, 1.67, 1.33, 1.33, 1.67, 1.67, 1.33, 1, 1, 1.33, 1.33, 1, 1]],
  storm: [[2, 2.33, 2, 1.67, 2.33, 2.67, 2.33, 2, 2.67, 2.33, 2.67, 3, 4.67, 8, 8.67, 9], [9, 8.33, 7.67, 7, 6.33, 5.67, 5, 5.33, 6.67, 7, 6.33, 5.33, 4.67, 4.33, 4, 4, 3.67, 3.33, 3.33, 3, 3, 2.67, 2.67, 2.67]],
};
KP.southturn = KP.quiet; KP.flare = KP.quiet; KP.stale = KP.quiet;
KP.kpreset = [[2.33, 2, 2.67, 3, 3.67, 3, 4, 3.67, 4.33, 4.33, 5.67, 4.67, 4, 4.67, 5.33, 6], [5, 4.67, 4.33, 4, 3.67, 3, 3, 2.67, 2.33, 2, 2, 2, 1.67, 1.33, 1.33, 1.67, 1.67, 1.33, 1, 1, 1.33, 1.33, 1, 1]];
/** SSCWeb's answer to /locations/<ids>/<from>,<to>/gse/ with made-up orbits: [perigee, apogee (R_E), longitude of apogee, phase] of
 *  each; one at L1 stands still. The mission is not where this says it is. */
const ORBITS = { mms1: [2.6, 25, 200, 0.42], mms2: [2.6, 25, 200, 0.4201], mms3: [2.6, 25, 200, 0.4202], mms4: [2.6, 25, 200, 0.4203], themisa: [1.5, 12, 150, 0.4], themisd: [1.5, 12, 150, 0.55], themise: [1.5, 12, 150, 0.7],
  moon: [57, 63, 80, 0.2], artemisp1: [58, 64, 81, 0.2], artemisp2: [56, 62, 79, 0.2], sdo: [6.6, 6.6, 0, 0.3], ace: [235, 12], dscovr: [240, -20], wind: [250, 60], solar1: [235, -40], imap: [236, 30] };
function sscweb(u) {
  const [, ids, from, to] = /locations\/([^/]+)\/([^,]+),([^/]+)\/gse/.exec(u.pathname) || [], RE = 6371.2;
  if (!ids) return "fail";
  const ms = (s) => Date.UTC(+s.slice(0, 4), s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(9, 11), +s.slice(11, 13), +s.slice(13, 15) || 0), a = ms(from), b = ms(to);
  const at = ([p, q, w, ph], t) => {
    if (w === undefined) return [p, q, 0];
    const half = (p + q) / 2, e = (q - p) / (q + p), T = 84.5 * MIN * half ** 1.5, m = ((t / T + ph) % 1) * 2 * Math.PI;
    let E = m; for (let k = 0; k < 12; k++) E -= (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
    const x = half * (Math.cos(E) - e), y = half * Math.sqrt(1 - e * e) * Math.sin(E), c = Math.cos(w * DEG + Math.PI), s = Math.sin(w * DEG + Math.PI);
    return [x * c - y * s, x * s + y * c, 0.15 * y];
  };
  const data = ids.split(",").filter(id => ORBITS[id]).map(id => {
    const t = [], p = []; for (let x = a; x <= b; x += 5 * MIN) { t.push(["d", iso(x) + ".000Z"]); p.push(at(ORBITS[id], x - a + (a % (30 * DAY))).map(v => v * RE)); }
    const col = (i) => ["l", p.map(v => v[i])];
    return ["s", { Id: id, Coordinates: ["l", [["c", { X: col(0), Y: col(1), Z: col(2) }]]], Time: ["l", t] }];
  });
  return ["r", { Result: ["d", { Data: ["l", data] }] }];
}
/** What NOAA's 1-minute estimate says of the running three hours (it starts again from 0 with each). */
const NOWKP = { quiet: 1.33, storm: 9, southturn: 1.67, flare: 2, stale: 2, kpreset: 1.33 };

/** An OVATION answer: an oval about the dipole's pole, wider and lower toward midnight, and brighter with the power given. */
function ovation(now, eqMid, peak, width) {
  const q = (la, lo) => [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)], z = q(80.8 * DEG, -72.7 * DEG);
  const x0 = q(0, 180 * DEG - ((now % DAY) / DAY) * 2 * Math.PI), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const y = cross(z, x0), n = Math.hypot(...y), yU = y.map(v => v / n), x = cross(yU, z), out = [];
  for (let lon = 0; lon < 360; lon++) for (let lat = -90; lat <= 90; lat++) {
    const p = q(lat * DEG, lon * DEG), s = dot(p, z), ml = Math.asin(Math.abs(s)) / DEG, mlt = ((Math.atan2(dot(p, yU), dot(p, x)) / DEG / 15 + 12) + 24) % 24;
    const h = mlt > 12 ? mlt - 24 : mlt, night = Math.exp(-((h - 0.3) ** 2) / 26), eq = eqMid + 9 * (1 - Math.exp(-(h * h) / 60)), w = width * (0.55 + 0.45 * night), mid = eq + w * 0.52;
    const u = (ml - mid) / (w * 0.42), patch = 1 + 0.07 * Math.sin(mlt * Math.PI / 4 + (s < 0 ? 1 : 0)) + 0.03 * Math.sin(mlt * Math.PI / 1.5);
    const v = peak * (0.42 + 0.58 * night) * patch * Math.exp(-0.5 * u * u * (u < 0 ? 1.5 : 1));
    out.push([lon, lat, Math.max(0, Math.min(99, Math.round(v < 1 ? 0 : v)))]);
  }
  return { "Observation Time": isoZ(now - 3 * MIN), "Forecast Time": isoZ(now + 38 * MIN), "Data Format": "[Longitude, Latitude, Aurora]", coordinates: out };
}
function open(name) {
  const now = Date.now(), base = KP[name] ? name : "quiet", block = Math.floor(now / (3 * H)) * 3 * H;
  const swpc = {
    "/json/rtsw/rtsw_wind_1m.json": () => wind().map(([t, w]) => ({ time_tag: iso(t), active: true, source: "SOLAR1", proton_speed: w.v, proton_vx_gse: -w.v, proton_density: w.n, proton_temperature: w.T, overall_quality: 0 })),
    "/json/rtsw/rtsw_mag_1m.json": () => wind().map(([t, w]) => ({ time_tag: iso(t), active: true, source: "SOLAR1", bt: Math.hypot(w.by, w.bz, 3), bx_gsm: -3, by_gsm: w.by, bz_gsm: w.bz, overall_quality: 0 })),
    "/json/rtsw/rtsw_ephemerides_1h.json": () => Array.from({ length: 26 }, (_, i) => ({ time_tag: iso(Math.floor(now / H) * H - i * H), active: true, source: "SOLAR1", x_gse: 1.5e6, y_gse: 2e5, z_gse: 1e5 })),
    "/products/geospace/propagated-solar-wind-1-hour.json": () => [["time_tag", "speed", "density", "temperature", "bx", "by", "bz", "bt", "vx", "vy", "vz", "propagated_time_tag"],
      ...wind().slice(-60).map(([t, w]) => [isoZ(t), w.v, w.n, w.T, -3, w.by, w.bz, Math.hypot(w.by, w.bz, 3), -w.v, 0, 0, isoZ(t + 1.29e6 / w.v * 1000)])],
    "/products/noaa-planetary-k-index.json": () => KP[base][0].map((k, i) => ({ time_tag: iso(block - (16 - i) * 3 * H), Kp: k, a_running: 5, station_count: 8 })).slice(0, name === "kpreset" ? -1 : name === "nokplist" ? 0 : name === "kpold" ? 13 : 16),   // (NOAA lists a block some ten minutes after its end)
    "/json/planetary_k_index_1m.json": () => Array.from({ length: 360 }, (_, i) => Math.floor(now / MIN) * MIN - (360 - i) * MIN).filter(t => (name !== "kpstopped" || t < block) && name !== "kpold").map(t => {
      const b = Math.floor(t / (3 * H)) * 3 * H, k = name === "kpstopped" ? 8 : (b === block ? NOWKP[base] : KP[base][0][16 - (block - b) / (3 * H)]) * Math.min(1, 0.1 + (t - b) / (40 * MIN));
      return { time_tag: iso(t), kp_index: Math.round(k), estimated_kp: +k.toFixed(2), kp: "" };
    }),
    "/products/noaa-planetary-k-index-forecast.json": () => [...KP[base][0].map((k, i) => ({ time_tag: iso(block - (16 - i) * 3 * H), kp: k, observed: "observed", noaa_scale: null })),
      ...KP[base][1].map((k, i) => ({ time_tag: iso(block + i * 3 * H), kp: k, observed: i ? "predicted" : "estimated", noaa_scale: null }))],
    "/products/noaa-scales.json": () => scales(name === "storm" ? [1, 1, 5, 5, 3, 2] : name === "flare" ? [3, 2, 0, 0, 1, 0] : [0, 0, 0, 0, 0, 0]),
    "/products/alerts.json": () => alerts(),
    "/products/kyoto-dst.json": () => Array.from({ length: 72 }, (_, i) => { const t = Math.floor(now / H) * H - (71 - i) * H, a = (now - t) / H; return { time_tag: iso(t), dst: name === "storm" ? Math.round(a > 10 ? -8 + 6 * wave(a, 1) : -8 - 390 * Math.sin(Math.min(1, (10 - a) / 8) * Math.PI / 2)) : Math.round(-6 + 5 * wave(a / 2, 1)) }; }),
    "/text/aurora-nowcast-hemi-power.txt": () => "# test data\n" + Array.from({ length: 40 }, (_, i) => { const t = now - (40 - i) * 5 * MIN, f = (x) => `${iso(x).slice(0, 10)}_${iso(x).slice(11, 16)}`, g = name === "storm" ? 150 + i : 12; return `${f(t)}    ${f(t + 40 * MIN)}      ${g}      ${g - 4}`; }).join("\n"),
    "/json/ovation_aurora_latest.json": () => (name === "storm" ? ovation(now, 49, 86, 12) : ovation(now, 66, 17, 8)),
    "/json/goes/primary/xrays-6-hour.json": () => Array.from({ length: 360 }, (_, i) => { const m = 360 - i, fl = name === "flare" && m < 47 ? 2.3e-4 * (m > 38 ? (47 - m) / 9 : Math.exp((m - 38) / 26)) : 0; return { time_tag: isoZ(now - m * MIN), satellite: 18, flux: (name === "storm" ? 4e-6 : 9e-7) * (1 + 0.15 * wave(m / 8, 1)) + fl, energy: "0.1-0.8nm" }; }),
    "/json/goes/primary/integral-protons-6-hour.json": () => Array.from({ length: 72 }, (_, i) => { const m = (72 - i) * 5, v = name === "flare" ? (m > 25 ? 0.3 : 0.3 + 160 * (25 - m) / 25) : name === "storm" ? 55 : 0.25; return { time_tag: isoZ(now - m * MIN), satellite: 18, flux: v, energy: ">=10 MeV" }; }),
    "/json/goes/primary/integral-electrons-6-hour.json": () => Array.from({ length: 72 }, (_, i) => ({ time_tag: isoZ(now - (72 - i) * 5 * MIN), satellite: 18, flux: name === "southturn" ? 2400 + 10 * i : 140 + i, energy: ">=2 MeV" })),
    // (the Sun's regions of today and yesterday: one that has lost its spots, and yesterday's, are not counted)
    "/json/solar_regions.json": () => [[0, 4702, "N12E09", 120, 9, "B", 2, 0], [0, 4704, "S12W23", 40, 3, "B", 0, 0], [0, 4705, "N05E69", 380, 17, "BGD", 6, name === "storm" || name === "flare" ? 2 : 0], [0, 4699, "S04W29", null, null, null, 0, 0], [1, 4698, "N16W64", 20, 4, "B", 1, 0]].map(([d, region, location, area, spots, mag, c, m]) =>
      ({ observed_date: iso(now - d * DAY).slice(0, 10), region, location, area, spot_class: spots ? "Dko" : null, number_spots: spots, mag_class: mag, status: "f", c_xray_events: c, m_xray_events: m, x_xray_events: name === "storm" && region === 4705 ? 1 : 0, c_flare_probability: 40, m_flare_probability: spots > 9 ? 35 : 5, x_flare_probability: spots > 9 ? 10 : 1, first_date: iso(now - 5 * DAY) })),
    "/json/goes/primary/xray-flares-latest.json": () => name === "flarenow" ? [{ time_tag: isoZ(now), satellite: 18, current_class: "M4.8", begin_time: isoZ(now - 9 * MIN), begin_class: "C1.0", max_time: isoZ(now - 2 * MIN), max_class: "M5.1", end_time: null, end_class: null }] : [flares().slice(-1).map(f => ({ time_tag: isoZ(now), satellite: 18, current_class: name === "flare" ? "M5.5" : "C1.0", begin_time: f.begin_time, begin_class: "C1.0", max_time: f.max_time, max_class: f.max_class, end_time: f.end_time, end_class: "C1.0" }))][0],
    "/json/goes/primary/xray-flares-7-day.json": () => flares(),
  };
  const flares = () => (name === "storm" ? [[-19, "C4.2"], [-15.2, "X3.9"], [-6, "M3.1"], [-2.2, "M1.4"]] : name === "flare" ? [[-15, "C2.4"], [-0.63, "X2.3"]] : [[-30, "B4.1"], [-8, "B3.2"]])
    .map(([h, c]) => ({ time_tag: isoZ(now + h * H), begin_time: isoZ(now + h * H - 12 * MIN), begin_class: "C1.0", max_time: isoZ(now + h * H), max_class: c, end_time: isoZ(now + h * H + 14 * MIN), end_class: "C1.0", satellite: 18 }));
  let rowsW = null;
  const wind = () => rowsW || (rowsW = Array.from({ length: 26 * 60 }, (_, i) => 26 * 60 - i).filter(m => name !== "stale" || m > 330).map(m => [Math.floor(now / MIN) * MIN - m * MIN, (WIND[name] || WIND.quiet)(m)]));
  const ago = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()} ${M[d.getUTCMonth()]} ${p2(d.getUTCDate())} ${p2(d.getUTCHours())}${p2(d.getUTCMinutes())} UTC`; };
  const dd = (ms) => { const d = new Date(ms); return `${M[d.getUTCMonth()]} ${p2(d.getUTCDate())}`; };
  const alert = (id, t, text) => ({ product_id: id, issue_datetime: new Date(t).toISOString().replace("T", " ").replace("Z", ""), message: `Space Weather Message Code: TEST\r\nSerial Number: ${Math.round(t / 1e6) % 9999}\r\nIssue Time: ${ago(t)}\r\n\r\n${text}` });
  const alerts = () => (name === "storm" ? [
    alert("K09A", now - 65 * MIN, `ALERT: Geomagnetic K-index of 9 \r\nThreshold Reached: ${ago(now - 70 * MIN)}\r\nActive Warning: YES\r\nNOAA Scale: G5 - Extreme`),
    alert("K07W", now - 8 * H, `EXTENDED WARNING: Geomagnetic K-index of 7 or greater expected \r\nValid From: ${ago(now - 9 * H)}\r\nNow Valid Until: ${ago(now + 9 * H)}\r\nWarning Conditions: Persistence`),
    alert("A50F", now - 21 * H, `WATCH: Geomagnetic Storm Category G4 Predicted \r\nHighest Storm Level Predicted by Day:\r\n${dd(now)}:  G4 (Severe)   ${dd(now + DAY)}:  G3 (Strong)   ${dd(now + 2 * DAY)}:  G1 (Minor)   \r\n`)]
    : name === "flare" ? [
      alert("XX2A", now - 41 * MIN, `ALERT: X-Ray Flux exceeded M5 \r\nThreshold Reached: ${ago(now - 41 * MIN)}\r\nNOAA Scale: R2 - Moderate`),
      alert("P1SW", now - 20 * MIN, `WARNING: Proton 10MeV Integral Flux above 10pfu expected \r\nValid From: ${ago(now - 20 * MIN)}\r\nValid To: ${ago(now + 22 * H)}\r\n`)]
    : name === "protonwarning" ? [alert("P11W", now - 20 * MIN, `WARNING: Proton 10MeV Integral Flux above 10pfu expected \r\nValid From: ${ago(now - 20 * MIN)}\r\nValid To: ${ago(now + 9 * H)}\r\n`)]
    : name === "messages" ? [
      alert("A20F", now - 2 * H, `WATCH: Geomagnetic Storm Category G1 Predicted \r\nHighest Storm Level Predicted by Day:\r\n${dd(now + DAY)}:  G1 (Minor)   ${dd(now + 2 * DAY)}:  None (Below G1)   ${dd(now + 3 * DAY)}:  None (Below G1)   \r\nTHIS SUPERSEDES ANY/ALL PRIOR WATCHES IN EFFECT\r\n`),
      { ...alert("K06W", now - 3 * H, ""), message: `Serial Number: 78\r\n\r\nCANCEL WARNING: Geomagnetic K-index of 6 expected\r\nCancel Serial Number: 77\r\n` },
      { ...alert("K06W", now - 5 * H, ""), message: `Serial Number: 77\r\n\r\nEXTENDED WARNING: Geomagnetic K-index of 6 expected\r\nExtension to Serial Number: 76\r\nValid From: ${ago(now - 9 * H)}\r\nNow Valid Until: ${ago(now + 9 * H)}\r\n` },
      { ...alert("K06W", now - 9 * H, ""), message: `Serial Number: 76\r\n\r\nWARNING: Geomagnetic K-index of 6 expected\r\nValid From: ${ago(now - 9 * H)}\r\nValid To: ${ago(now + 4 * H)}\r\n` },
      alert("A30F", now - 20 * H, `WATCH: Geomagnetic Storm Category G3 Predicted \r\nHighest Storm Level Predicted by Day:\r\n${dd(now)}:  G3 (Strong)   ${dd(now + DAY)}:  G2 (Moderate)   ${dd(now + 2 * DAY)}:  G1 (Minor)   \r\n`)] : []);
  const scales = ([r, s, g, g1, g2, g3]) => {
    const one = (d, R, S, G) => ({ DateStamp: iso(now + d * DAY).slice(0, 10), TimeStamp: iso(now).slice(11, 16) + ":00", R: { Scale: R === null ? null : String(R), MinorProb: "35", MajorProb: "10" }, S: { Scale: S === null ? null : String(S), Prob: "20" }, G: { Scale: String(G) } });
    return { 0: one(0, r, s, g), "-1": one(-1, r, s, g), 1: one(0, null, null, g1), 2: one(1, null, null, g2), 3: one(2, null, null, g3) };
  };
  const cme = (hAgo, speed, lon, arrive) => { const t = now - hAgo * H, id = `${iso(t)}-CME-001`; return { activityID: id, startTime: iso(t).slice(0, 16) + "Z", sourceLocation: "S18W20", instruments: [{ displayName: "SOHO: LASCO/C2" }], link: "https://ccmc.gsfc.nasa.gov/DONKI/view/CME/1/-1",
    cmeAnalyses: [{ isMostAccurate: true, time21_5: iso(t + 9.2e6 / speed * 1000).slice(0, 16) + "Z", latitude: -8, longitude: lon, halfAngle: 45, speed, type: "O", levelOfData: 0, submissionTime: iso(t + 3 * H),
      enlilList: arrive === null ? [] : [{ modelCompletionTime: iso(t + 5 * H).slice(0, 16) + "Z", au: 2, estimatedShockArrivalTime: iso(now + arrive * H).slice(0, 16) + "Z", isEarthGB: name === "cmegraze", impactList: [] }] }] }; };
  const donki = { CME: () => (name === "storm" ? [cme(47, 1250, 8, -10), cme(15, 1520, 24, 17)] : name === "flare" ? [cme(0.4, 1480, 38, 41)] : name === "cmelate" || name === "cmegraze" ? [cme(14, 460, 20, 80)] : name === "norun" ? [cme(9, 800, 10, null), cme(12, 700, 95, null)] : []), IPS: () => (name === "storm" ? [{ activityID: "test-IPS-1", eventTime: iso(now - 10 * H).slice(0, 16) + "Z", location: "Earth", instruments: [{ displayName: "test" }], linkedEvents: null }] : []) };
  return (url) => {
    const u = new URL(url), noaa = u.hostname === "services.swpc.noaa.gov", nasa = /gsfc\.nasa\.gov$/.test(u.hostname);
    if (name === "refused" && noaa) return "fail";
    if (name === "silent" && noaa) return "stall";
    if (name === "nasa-silent") return nasa ? "stall" : undefined;
    if (name === "refused" || name === "silent") return /ucalgary/.test(u.hostname) ? "stall" : undefined;
    if (/^untimed/.test(name) && /rtsw_ephemerides/.test(u.pathname)) return name === "untimed" ? "fail" : "stall";
    if (/ucalgary|aurorax/.test(u.hostname)) return name === "orbits" ? "fail" : "stall";       // no camera picture of today under a made-up sky
    if (name === "orbits" && u.hostname.startsWith("sscweb.")) return new Promise(r => setTimeout(() => r(sscweb(u)), 4000));
    if (/^(cdaweb|sscweb)\./.test(u.hostname)) return "fail";       // nor a spacecraft of today in a made-up wind, and nobody is asked for one
    if (noaa && swpc[u.pathname]) return swpc[u.pathname]();
    if (/DONKI\/WS\/get\/(CME|IPS)$/.test(u.pathname)) return donki[/CME$/.test(u.pathname) ? "CME" : "IPS"]();
    return undefined;
  };
}
module.exports = { open, ovation, sscweb };   // (sscweb: made-up orbits, also for omni_page_check.js)

/* Magnetometers on the ground, for the LEO view (2026-12-22): the stations, reading what their servers send, the quiet day a change is measured from,
 * the geometry of the arrows, and the gate every request goes through. js/ground.js draws them and js/ground-window.js holds a station's record.
 *
 * Where the data come from
 *   - INTERMAGNET's observatories poleward of 47.8° dipole latitude: one-minute means of the field's parts along geographic north, east and
 *     down (X, Y, Z, nT), from INTERMAGNET's server at the British Geological Survey. Its JSON form is read, because it says with each day what
 *     state the data are in (as reported, adjusted, quasi-definitive, definitive), who made them and whether they are held back; its HAPI
 *     form does not. For the present the U.S. stations come from the USGS service, which is a few minutes behind. A value is centered on
 *     its time tag (tested against one-second data at three stations). The data are CC BY-NC 4.0 unless noted, and ask for thanks to
 *     INTERMAGNET and to the institute that runs the station (intermagnet.org/data_conditions.html, read 2026-12-22).
 *   - Beside the cameras, where INTERMAGNET has no station within 100 km: the ground magnetometers of THG_L2_MAG_* at NASA CDAWeb (CARISMA,
 *     THEMIS, GIMA), half-second or one-second data of which CDAWeb makes one-minute means, centered on the minute. Two requests a
 *     day: one to make them, one to read them. Their horizontal axes are called magnetic north and east, but not of today: Churchill's are
 *     those of February 2007 by its notes, The Pas's have not moved since 2006, Prince George's turned by 4° between 2016 and 2020, and Fort
 *     Simpson's were geographic in 2006. So the quiet day tells how they lie (axesOf). At Churchill, which both archives have, the two then agree
 *     within 5 nT at each of 251 minutes (2024-03-24, 04:00 to 08:10 UT). They come some days late, so none is drawn for the present. Some have
 *     seconds in which the whole field is gone. CDAWeb gives the spread of the samples in each mean, and a mean with a spread no storm makes is
 *     left out (SPREAD). Their zero drifts at some stations: by 44 nT at Prince George and 81 nT at Kuujjuaq from 2024-03-02 to 03-17.
 *
 * What a change is measured from
 *   - The median of that station's whole quiet day, from the same server. The quiet day is one of the two quietest of its month on GFZ's list, the
 *     nearest in time. The list travels with the page (QUIET). For months after it, it is asked of WDC Kyoto; for the last 30 days the quiet
 *     day is the one with the lowest planetary A (NOAA SWPC). A storm day's own median hides 135 to 309 nT (College, Barrow, Yellowknife and
 *     Churchill, 2003-10-29).
 *
 * Pure but for the gate and the store. Exported for tools/ground_check.js.
 */
(function (root) {
  "use strict";
  const MIN = 60e3, HOUR = 3600e3, DAY = 864e5, DEG = Math.PI / 180, RE_KM = 6371.2;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const dayStart = (ms) => Math.floor(ms / DAY) * DAY;
  const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dayText = (ms) => { const d = new Date(ms); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; };
  const signed = (v) => { const r = Math.round(Math.abs(v)); return r === 0 ? "0" : `${v < 0 ? "−" : "+"}${r}`; };

  // ───────────────────────── the stations ─────────────────────────
  /* INTERMAGNET's stations poleward of 47.8° dipole latitude (IGRF-14, 2015): code, name, latitude, longitude (°E), first day, last
   * day ("" while it runs), hours its data are held back, whether the USGS service has it, and the institute that runs it, for the data files
   * that name it by its initials. Positions, dates and hours as INTERMAGNET's server gave them on 2026-12-22; the institutes from the World
   * Data Centre's list of the same day (wdcapi.bgs.ac.uk/metadata/observatory-metadata). JCO is left out: it stands beside DED and is held
   * back half a year. */
  const TABLE = [
    ["ALE", "Alert, Nunavut", 82.5, -62.35, "1992-01-01", "2011-12-31", 0, 0, "Geological Survey of Canada"],
    ["THL", "Qaanaaq (Thule), Greenland", 77.47, -69.23, "1991-01-01", "", 0, 0, "DTU Space"],
    ["RES", "Resolute Bay, Nunavut", 74.69, -94.89, "1992-01-01", "", 24, 0, "Geological Survey of Canada"],
    ["MBC", "Mould Bay, Northwest Territories", 76.31, -119.36, "1991-01-01", "1997-06-23", 0, 0, "Geological Survey of Canada"],
    ["GDH", "Qeqertarsuaq (Godhavn), Greenland", 69.25, -53.53, "1991-01-01", "", 0, 0, "DTU Space"],
    ["CBB", "Cambridge Bay, Nunavut", 69.12, -105.03, "1991-01-01", "", 24, 0, "Geological Survey of Canada"],
    ["HRN", "Hornsund, Svalbard", 77, 15.55, "2002-01-01", "", 0, 0, "Institute of Geophysics, Polish Academy of Sciences"],
    ["IQA", "Iqaluit, Nunavut", 63.75, -68.52, "1996-01-01", "", 24, 0, "Geological Survey of Canada"],
    ["BLC", "Baker Lake, Nunavut", 64.32, -96.01, "1991-01-01", "", 24, 0, "Geological Survey of Canada"],
    ["DED", "Deadhorse, Alaska", 70.36, -148.79, "2011-01-01", "", 0, 1, "U.S. Geological Survey"],
    ["BRW", "Utqiaġvik (Barrow), Alaska", 71.32, -156.62, "1991-01-01", "", 0, 1, "U.S. Geological Survey"],
    ["NAQ", "Narsarsuaq, Greenland", 61.17, -45.43, "1991-01-01", "", 0, 0, "DTU Space"],
    ["YKC", "Yellowknife, Northwest Territories", 62.48, -114.48, "1992-01-01", "", 24, 0, "Geological Survey of Canada"],
    ["FCC", "Fort Churchill, Manitoba", 58.76, -94.09, "1991-01-01", "", 24, 0, "Geological Survey of Canada"],
    ["ABK", "Abisko, Sweden", 68.36, 18.82, "1994-01-01", "", 0, 0, "Geological Survey of Sweden"],
    ["CMO", "College, Alaska", 64.87, -147.86, "1991-01-01", "", 0, 1, "U.S. Geological Survey"],
    ["KIR", "Kiruna, Sweden", 67.84, 20.42, "2021-01-01", "", 0, 0, "Swedish Institute of Space Physics"],
    ["PBQ", "Poste-de-la-Baleine, Quebec", 55.28, -77.75, "1992-01-01", "2007-11-23", 0, 0, "Geological Survey of Canada"],
    ["SOD", "Sodankylä, Finland", 67.37, 26.63, "1991-01-01", "", 0, 0, "Sodankylä Geophysical Observatory"],
    ["LYC", "Lycksele, Sweden", 64.61, 18.75, "2008-01-01", "", 0, 0, "Geological Survey of Sweden"],
    ["TIK", "Tiksi, Russia", 71.58, 129, "1991-01-01", "1991-12-31", 0, 0, "IZMIRAN"],
    ["LER", "Lerwick, Shetland", 60.14, -1.18, "1991-01-01", "", 240, 0, "British Geological Survey"],
    ["MEA", "Meanook, Alberta", 54.62, -113.35, "1991-01-01", "", 24, 0, "Geological Survey of Canada"],
    ["SIT", "Sitka, Alaska", 57.06, -135.33, "1991-01-01", "", 0, 1, "U.S. Geological Survey"],
    ["UPS", "Uppsala, Sweden", 59.9, 17.35, "2003-01-01", "", 0, 0, "Geological Survey of Sweden"],
    ["BRD", "Brandon, Manitoba", 49.87, -99.97, "2007-06-08", "", 24, 0, "Geological Survey of Canada"],
    ["GLN", "Glenlea, Manitoba", 49.65, -97.12, "1992-01-01", "2006-04-07", 0, 0, "Geological Survey of Canada"],
    ["NUR", "Nurmijärvi, Finland", 60.51, 24.66, "1991-01-01", "", 0, 0, "Finnish Meteorological Institute"],
    ["LOV", "Lovö, Sweden", 59.34, 17.82, "1991-01-01", "2004-04-26", 0, 0, "Geological Survey of Sweden"],
    ["ESK", "Eskdalemuir, Scotland", 55.31, -3.21, "1905-12-28", "", 240, 0, "British Geological Survey"],
    ["SPG", "Saint Petersburg, Russia", 60.54, 29.72, "2015-01-01", "2022-04-27", 0, 0, ""],
    ["STJ", "St. John's, Newfoundland", 47.59, -52.68, "1991-01-01", "", 24, 0, "Geological Survey of Canada"],
    ["VAL", "Valentia, Ireland", 51.93, -10.25, "2002-01-01", "", 0, 0, "Met Éireann"],
    ["BFE", "Brorfelde, Denmark", 55.63, 11.67, "1991-01-01", "2012-05-30", 0, 0, "DTU Space"],
    ["OTT", "Ottawa, Ontario", 45.4, -75.55, "1991-01-01", "", 24, 0, "Geological Survey of Canada"],
    ["NEW", "Newport, Washington", 48.27, -117.12, "1991-01-01", "", 0, 1, "U.S. Geological Survey"],
    ["SHU", "Shumagin, Alaska", 55.35, -160.46, "2005-01-01", "", 0, 1, "U.S. Geological Survey"],
    ["WNG", "Wingst, Germany", 53.73, 9.05, "1994-01-01", "", 0, 0, "GFZ Potsdam"],
    ["VIC", "Victoria, British Columbia", 48.52, -123.42, "1991-01-01", "", 24, 0, "Geological Survey of Canada"],
    ["HAD", "Hartland, England", 51, -4.48, "1991-01-01", "", 240, 0, "British Geological Survey"],
    ["BOX", "Borok, Russia", 58.07, 38.23, "2004-04-15", "2022-04-19", 0, 0, "Russian Academy of Sciences"],
    ["SBL", "Sable Island, Nova Scotia", 43.93, -60.01, "2013-01-01", "", 24, 0, "British Geological Survey"],
    ["HLP", "Hel, Poland", 54.6, 18.81, "1998-01-01", "", 0, 0, "Institute of Geophysics, Polish Academy of Sciences"],
    ["YAK", "Yakutsk, Russia", 61.96, 129.66, "2009-01-01", "2022-05-03", 0, 0, "Shafer Institute of Cosmophysical Research and Aeronomy and GFZ Potsdam"],
    ["MGD", "Magadan, Russia", 60.05, 150.73, "2009-09-06", "2022-07-31", 0, 0, "Institute of Cosmophysical Research and Radio Wave Propagation, Russian Academy of Sciences"],
    ["NGK", "Niemegk, Germany", 52.07, 12.68, "1995-01-03", "", 0, 0, "GFZ Potsdam"],
    ["MAB", "Manhay, Belgium", 50.3, 5.68, "2002-09-19", "", 0, 0, "Royal Meteorological Institute of Belgium"],
    ["DOU", "Dourbes, Belgium", 50.1, 4.6, "2002-01-01", "", 0, 0, "Royal Meteorological Institute of Belgium"],
    ["BEL", "Belsk, Poland", 51.84, 20.79, "1993-01-01", "", 0, 0, "Institute of Geophysics, Polish Academy of Sciences"],
    ["CLF", "Chambon-la-Forêt, France", 48.02, 2.26, "1991-01-01", "", 0, 0, "Institut de Physique du Globe de Paris"],
    ["ARS", "Arti, Russia", 56.43, 58.57, "2006-01-01", "", 0, 0, "Institute of Geophysics, Ural Branch of the Russian Academy of Sciences"],
    ["BFO", "Black Forest Observatory, Germany", 48.33, 8.32, "2006-01-01", "", 0, 0, "Universities of Karlsruhe and Stuttgart"],
    ["BDV", "Budkov, Czech Republic", 49.08, 14.02, "1994-01-01", "", 0, 0, "Geophysical Institute, Czech Academy of Sciences"],
    ["FUR", "Fürstenfeldbruck, Germany", 48.17, 11.28, "1995-01-01", "", 0, 0, "Ludwig Maximilian University of Munich"],
    ["BOU", "Boulder, Colorado", 40.14, -105.23, "1991-01-01", "", 0, 1, "U.S. Geological Survey"],
    ["LVV", "Lviv, Ukraine", 49.9, 23.75, "2004-01-01", "", 0, 0, "Institute of Geophysics, National Academy of Sciences of Ukraine"],
    ["FRD", "Fredericksburg, Virginia", 38.21, -77.37, "1991-01-01", "", 0, 1, "U.S. Geological Survey"],
    ["CZT", "Port Alfred, Crozet Islands", -46.43, 51.86, "1991-01-01", "2021-03-09", 0, 0, "École et Observatoire des Sciences de la Terre"],
    ["ORC", "Orcadas Base, South Orkney Islands", -60.74, -44.74, "2012-02-01", "", 0, 0, "Servicio Meteorológico Nacional"],
    ["AIA", "Vernadsky, Antarctica", -65.25, -64.26, "2001-03-07", "", 0, 0, "National Antarctic Scientific Center of Ukraine"],
    ["PAF", "Port-aux-Français, Kerguelen", -49.35, 70.26, "1991-01-01", "2024-05-06", 0, 0, "École et Observatoire des Sciences de la Terre"],
    ["MCQ", "Macquarie Island", -54.5, 158.95, "2001-01-01", "", 0, 0, "Geoscience Australia"],
    ["VNA", "Neumayer Station, Antarctica", -70.68, -8.28, "2014-01-01", "", 0, 0, "Alfred Wegener Institute and GFZ Potsdam"],
    ["MAW", "Mawson, Antarctica", -67.6, 62.88, "2005-01-01", "", 0, 0, "Geoscience Australia"],
    ["DRV", "Dumont d'Urville, Antarctica", -66.67, 140.01, "1991-01-01", "2021-03-09", 0, 0, "École et Observatoire des Sciences de la Terre"],
    ["CSY", "Casey, Antarctica", -66.28, 110.53, "2008-01-21", "", 0, 0, "Geoscience Australia"],
    ["SBA", "Scott Base, Antarctica", -77.83, 166.67, "1996-01-01", "", 0, 0, "GNS Science"],
    ["DMC", "Dome Concordia, Antarctica", -75.25, 124.17, "1999-12-07", "2021-03-19", 0, 0, "École et Observatoire des Sciences de la Terre and Istituto Nazionale di Geofisica e Vulcanologia"],
    ["VOS", "Vostok, Antarctica", -78.46, 106.83, "2011-01-01", "", 0, 0, "Arctic and Antarctic Research Institute"],
  ];
  /* The ground magnetometers of CDAWeb's THG_L2_MAG_* that stand beside an all-sky camera (Whitehorse's is 45 km from it, the others 14 km at most)
   * where INTERMAGNET has no station within 100 km: code, name, latitude, longitude, first day, last day ("" for data of December 2026), network,
   * and how far off the direction may be where that is more than axesOf can tell, ° (Gakona's axes come out at 7° to 27° from year to year). From
   * CDAWeb's list of 2026-12-22; the second decimal of a position from the table at UCLA. Left out: POKR, KAKO and WHS (no data on the days tried;
   * College is 35 km from Poker Flat), GJOA and LCL (their level is not the Earth's field), EKAT and SNAP (axes more than 20° from magnetic north). */
  const GMAGS = [
    ["GILL", "Gillam, Manitoba", 56.35, -94.66, "2006-07-02", "", "CARISMA, University of Alberta"],
    ["FSMI", "Fort Smith, Northwest Territories", 60.03, -111.93, "2006-07-01", "", "CARISMA, University of Alberta"],
    ["FSIM", "Fort Simpson, Northwest Territories", 61.76, -121.23, "2006-07-01", "", "CARISMA, University of Alberta"],
    ["RANK", "Rankin Inlet, Nunavut", 62.82, -92.11, "2006-07-13", "2026-10-28", "CARISMA, University of Alberta"],
    ["PINA", "Pinawa, Manitoba", 50.2, -96.04, "2006-07-01", "", "CARISMA, University of Alberta"],
    ["SNKQ", "Sanikiluaq, Nunavut", 56.54, -79.23, "2007-07-09", "", "CARISMA, University of Alberta"],
    ["TPAS", "The Pas, Manitoba", 53.99, -100.94, "2006-01-01", "", "THEMIS, UC Berkeley and UCLA"],
    ["KAPU", "Kapuskasing, Ontario", 49.39, -82.32, "2006-05-18", "", "THEMIS, UC Berkeley and UCLA"],
    ["PGEO", "Prince George, British Columbia", 53.82, -122.83, "2005-01-01", "", "THEMIS, UC Berkeley and UCLA"],
    ["KUUJ", "Kuujjuaq, Quebec", 58.1, -68.4, "2007-11-02", "2024-11-20", "THEMIS, UC Berkeley and UCLA"],
    ["KIAN", "Kiana, Alaska", 66.97, -160.44, "2006-09-08", "2025-01-27", "THEMIS, UC Berkeley and UCLA"],
    ["MCGR", "McGrath, Alaska", 62.95, -155.6, "2005-09-01", "2022-08-31", "THEMIS, UC Berkeley and UCLA"],
    ["INUV", "Inuvik, Northwest Territories", 68.41, -133.77, "2005-08-14", "2018-10-24", "THEMIS, UC Berkeley and UCLA"],
    ["GBAY", "Goose Bay, Labrador", 53.32, -60.46, "2006-02-23", "2020-10-24", "THEMIS, UC Berkeley and UCLA"],
    ["CHBG", "Chibougamau, Quebec", 49.81, -74.42, "2006-09-15", "2018-11-27", "THEMIS, UC Berkeley and UCLA"],
    ["WHIT", "Whitehorse, Yukon", 61.01, -135.22, "2005-07-12", "2020-10-18", "THEMIS, UC Berkeley and UCLA"],
    ["GAKO", "Gakona, Alaska", 62.39, -145.13, "2006-01-01", "", "GIMA, University of Alaska Fairbanks", 10],
    ["FYKN", "Fort Yukon, Alaska", 66.56, -145.21, "2006-01-01", "2026-09-17", "GIMA, University of Alaska Fairbanks"],
  ];
  const STATIONS = TABLE.map(([code, name, lat, lon, from, to, held, usgs, by]) =>
    ({ code, name, lat, lon, from: Date.parse(from), to: to ? Date.parse(to) + DAY : Infinity, held: held * HOUR, usgs: !!usgs, by }))
    .concat(GMAGS.map(([code, name, lat, lon, from, to, by, doubt]) => ({ code, name, lat, lon, doubt, from: Date.parse(from), to: to ? Date.parse(to) + DAY : Infinity, held: 5 * DAY, usgs: false, cda: `THG_L2_MAG_${code}`, by })));
  const BY_CODE = new Map(STATIONS.map(s => [s.code, s]));
  /** The stations that ran on the UT day of `ms`; CDAWeb's only once their data can be there. */
  const running = (ms) => STATIONS.filter(s => ms >= s.from && ms < s.to && !(s.cda && Date.now() - ms < s.held));

  // ───────────────────────── reading what the servers send ─────────────────────────
  const FILL = 88888;                                      // INTERMAGNET: 99999 missing, 88888 not recorded
  const value = (s) => { const x = s === "" || s == null ? NaN : +s; return Math.abs(x) < FILL ? x : NaN; };
  /** What a reader throws at an answer that is not in the form it knows. The server counts as not answering then: such an answer must never pass for
   *  a day without data, which is kept. */
  const NO_DATA = /no data (is |are )?available/i;         // CDAWeb's words for a day without data, with HTTP 200 or 404
  const notData = () => Object.assign(new Error("an answer in another form"), { name: "SyntaxError" });
  /** An answer of INTERMAGNET's server (format=json): { t: ms, v: X, Y, Z in turn, nT; grade: the state of the data, one of GRADES;
   *  by: the institute that made them }. */
  function parseGin(j) {
    if (!Array.isArray(j.datetime) || !["X", "Y", "Z"].every(k => Array.isArray(j[k]))) throw notData();   // (a day without data comes as a day of fill values)
    const i = j["@info"] || {}, t = [], v = [], of = (k) => j[k] || [], X = of("X"), Y = of("Y"), Z = of("Z");
    of("datetime").forEach((s, k) => { t.push(Date.parse(s)); v.push(value(X[k]), value(Y[k]), value(Z[k])); });
    return { t, v, grade: i.data_type || "", by: /unknown/i.test(i.institute || "") ? "" : i.institute || "" };
  }
  /** The states of the data, the best last, and how the window names them. */
  const GRADES = ["reported", "adjusted", "quasi-def", "definitive"];
  const listed = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
  /** The state of the data of several stations: { code, grade } each. The state most of them have, then the others by name. */
  function gradesSay(rows) {
    const word = { reported: "preliminary", adjusted: "preliminary", "quasi-def": "quasi-definitive", definitive: "definitive", "level 2": "level 2" }, by = new Map();
    for (const r of rows) { const w = word[r.grade]; if (w) by.set(w, [...(by.get(w) || []), r.code]); }
    const [first, ...rest] = [...by].sort((a, b) => b[1].length - a[1].length);
    return !first ? "" : `${first[0].charAt(0).toUpperCase()}${first[0].slice(1)} data${rest.map(([w, codes]) => `, ${w} at ${listed(codes)}`).join("")}.`;
  }
  /** What zero is for several stations: { code, day, says } each, the day most of them use first. */
  function zerosSay(rows) {
    const by = new Map(); for (const r of rows) by.set(r.day, { says: r.says, codes: [...(by.has(r.day) ? by.get(r.day).codes : []), r.code] });
    const [first, ...rest] = [...by].sort((a, b) => b[1].codes.length - a[1].codes.length);
    return !first ? "" : `Zero is the median of ${dayText(first[0])}, ${first[1].says}.${rest.map(([d, q]) => ` At ${listed(q.codes)} it is the median of ${dayText(d)}.`).join("")}`;
  }
  const GRADE_SAYS = { reported: "Preliminary data, as the station sent them.", adjusted: "Preliminary data, adjusted.", "quasi-def": "Quasi-definitive data.", definitive: "Definitive data.", "level 2": "Level 2 data." };
  /** Whether a day's data cannot be measured from a quiet day's level: they are of a lower state than that day's, and either the station has had
   *  its time to do better (the day is before the quiet day, or a year old), or they are as sent, with no controlled baseline. Seen at Arti:
   *  its preliminary data are about 1,000 nT off from 21:16 UT on 2024-05-10 to 08:20 on May 11, and its quasi-definitive data leave both days out. */
  function leftOut(day, grade, quietDay, quietGrade, now) {
    const a = GRADES.indexOf(grade), b = GRADES.indexOf(quietGrade);
    return a >= 0 && a < b && (a === 0 || (a === 1 && (day < quietDay || now - day > 365 * DAY)));
  }
  /** An answer of the USGS service (format=json): the same shape. */
  function parseUsgs(j) {
    if (!Array.isArray(j.times) || !Array.isArray(j.values)) throw notData();
    const of = (id) => ((j.values || []).find(x => x.id === id) || {}).values || [], X = of("X"), Y = of("Y"), Z = of("Z"), t = [], v = [];
    (j.times || []).forEach((s, i) => { t.push(Date.parse(s)); v.push(value(X[i]), value(Y[i]), value(Z[i])); });
    return { t, v, grade: "adjusted", by: "U.S. Geological Survey" };
  }
  /** What CDAWeb says to a request for a file: its address, or null where it says that there are no data. */
  function parseMade(j) {
    const f = j && j.FileDescription && j.FileDescription[0];
    if (f && /^https:\/\/cdaweb\.gsfc\.nasa\.gov\//.test(f.Name)) return f.Name;
    if (f || !NO_DATA.test(JSON.stringify(j))) throw notData();
    return null;
  }
  /** The spread of the samples inside one mean, nT, past which the mean is left out, by its minutes. In some seconds of Sanikiluaq's data all three
   *  parts fall to a few nT, as if the Earth's field were gone: two such minutes on 2024-03-24 gave an arrow of 6,281 nT. In the storm of
   *  2024-05-11 the spread stayed under 215 nT at eight stations. */
  const SPREAD = { 1: 1000, 10: 500 };
  /** A day of a CDAWeb ground magnetometer as CDAWeb wrote its means (CSV): time, H, E, Z along the data's own axes (axesOf), nT, then the spread of
   *  each part. `every`: the minutes of one mean. Ten-minute means are drawn out to minutes, between their middles. bad: the minutes left out
   *  because their samples jump (SPREAD). */
  function parseCda(text, s, every = 1) {
    const T = [], V = [], out = { t: [], v: [], bad: [], grade: "", by: s.by || "" }, num = (x) => (x == null || x === "" || !(Math.abs(+x) < 1e5) ? NaN : +x);
    for (const line of text.split("\n")) {
      if (!/^\d{4}-\d\d-\d\dT/.test(line)) continue;
      const p = line.split(","), ms = Date.parse(p[0]), jumps = [4, 5, 6].some(k => Math.abs(+p[k]) > SPREAD[every] && Math.abs(+p[k]) < 1e30);   // (−1.0E31: no spread, since there was no sample)
      T.push(ms); V.push(jumps ? [NaN, NaN, NaN] : [num(p[1]), num(p[2]), num(p[3])]);
      if (jumps) for (let m = every === 1 ? 0 : -every / 2; m < Math.max(1, every / 2); m++) out.bad.push(ms + m * MIN);
    }
    if (!T.length && !/^#?\s*\*|^(TIME|EPOCH)/im.test(text)) throw notData();   // (CDAWeb's own header, without a line of data)
    out.grade = T.length ? "level 2" : "";
    T.forEach((ms, i) => {
      if (every === 1) { out.t.push(ms); out.v.push(...V[i]); return; }
      for (let m = -every / 2; m < every / 2; m++) {
        const j = i + (m < 0 ? -1 : 1), near = V[j] && Math.abs(T[j] - ms) === every * MIN && Number.isFinite(V[j][0]), u = near ? Math.abs(m) / every : 0;
        out.t.push(ms + m * MIN); out.v.push(...V[i].map((x, k) => (u ? x * (1 - u) + V[j][k] * u : x)));
      }
    });
    return out;
  }
  /** One UT day by the minute: v[3 m + c]; n: its minutes with a horizontal value; until: the last of them; the answer's grade and by; and cut: the
   *  minutes left out because their samples jump, a Set, or null. */
  function intoDay(dayMs, s, v = new Float32Array(4320).fill(NaN)) {
    const cut = new Set((s.bad || []).map(t => Math.round((t - dayMs) / MIN)).filter(m => m >= 0 && m < 1440));
    for (let i = 0; i < s.t.length; i++) {
      const m = Math.round((s.t[i] - dayMs) / MIN);
      if (m < 0 || m > 1439) continue;
      for (let c = 0; c < 3; c++) v[3 * m + c] = s.v[3 * i + c];
    }
    let n = 0, until = null;
    for (let m = 0; m < 1440; m++) if (Number.isFinite(v[3 * m]) && Number.isFinite(v[3 * m + 1])) { n++; until = dayMs + m * MIN; }
    return { v, n, until, grade: s.grade || "", by: s.by || "", cut: cut.size ? cut : null };
  }
  function median(a) {
    const s = a.filter(Number.isFinite).sort((p, q) => p - q), n = s.length;
    return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN;
  }
  /** A quiet day's level: the median of each part, and how far the horizontal field moved along its own direction that day. */
  function levelOf(v) {
    const part = (c) => Array.from({ length: 1440 }, (_, m) => v[3 * m + c]), x = median(part(0)), y = median(part(1)), z = median(part(2));
    const h = Math.hypot(x, y) || 1;
    let lo = Infinity, hi = -Infinity;
    for (let m = 0; m < 1440; m++) { const a = (v[3 * m] * x + v[3 * m + 1] * y) / h; if (a < lo) lo = a; if (a > hi) hi = a; }
    return { x, y, z, range: hi - lo };
  }

  // ───────────────────────── the quiet day ─────────────────────────
  /* GFZ's two quietest days of each month (UT) from January 1991 to October 2026, the quietest first: four digits a month, ten years a line. The
   * list travels with the page, so that a past date waits for no server. It was read from WDC Kyoto's server on 2026-12-22 (HAPI, id=month_qddays).
   * Matzka et al. (2021), GFZ Data Services, doi:10.5880/Kp.0001, CC BY 4.0. */
  const QUIET =
    "070618172911201111181629052610132321161527260607242316151914111217160416110703170127242320292625232915260526270325232116141714010118150712300929100924010429302827212324121008043004210125233122282625222122032101211312101131212918282924250813090806030702070618281314100908100330060530021906160619200910281512132114141226062519051929272708152826060809010514311728140817091416160511121718311901022216151311172114041714032524200727262221211718191516261408113016020722251014200817161531" +
    "013003041516302731052829282116241007241803270910030514151728080924052827140306242325131208091817090825242524071204171213080931052814111028271903082926172407020126182223080704081110172606150403262705230422102726272110062411202421151216272307091014250513301216012604210213251522101907080431130721202021161306050512092524041309090807060308030224250706021417141310190825021312091822210102122208020207042312271201171916242329142006230103170720212223261023241220101730221112021406261022" +
    "302303091526272620082903272831182319282919142716141917232629300627071915132631102328200409300608012206050807190829301626020329022826052825240212193113261609100621060112191816251415120329261118201813271030252625212005190214303027262824253003253022282613190925260302051828011611211119050416162414262019161726250420051428152609300906050322181711132812191601211610010906142003182017151523022825242223182208191106262003192023132318020329201913251411193014092922081209100910140909100417" +
    "0203111010160628052801282504052326192827132609100706260918022625071004300517240613280113101717130624130527131216181703090409061510071723180309110713190317162524222813220613261505222513281826272625070303022825241223061021071719072622191408090731010319051628230629281920260630211925";
  const LISTED = Date.UTC(1991, QUIET.length / 4, 1);      // where that list ends
  /** The two quietest days of the months around `ms` in that list: [{ day, rank }], as parseQuietList. */
  function quietNear(ms) {
    const d = new Date(Math.min(ms, LISTED - DAY)), k = 12 * (d.getUTCFullYear() - 1991) + d.getUTCMonth(), out = [];
    for (let i = Math.max(0, k - 1); i <= Math.min(QUIET.length / 4 - 1, k + 1); i++) for (const rank of [1, 2]) out.push({ day: Date.UTC(1991, i, +QUIET.slice(4 * i + 2 * rank - 2, 4 * i + 2 * rank)), rank });
    return out;
  }
  /** GFZ's monthly list as WDC Kyoto serves it: the month, its ten quietest days, its five most disturbed, the century. The two
   *  quietest of each month: [{ day, rank }]. */
  function parseQuietList(text) {
    const out = [];
    for (const line of text.split("\n")) {
      const p = line.split(",");
      if (p.length < 11 || !/^\d{4}-\d{2}/.test(p[0])) continue;
      const y = +p[0].slice(0, 4), m = +p[0].slice(5, 7) - 1;
      for (const rank of [1, 2]) if (+p[rank] > 0) out.push({ day: Date.UTC(y, m, +p[rank]), rank });
    }
    if (!out.length && text.trim()) throw notData();       // (a month whose list is not out yet: an empty answer)
    return out;
  }
  /** NOAA SWPC's table of the last 30 days (daily-geomagnetic-indices.txt): [{ day, A, k }], the planetary A and the sum of Kp. */
  function parseDaily(text) {
    const out = [];
    for (const line of text.split("\n")) {
      const p = line.trim().split(/\s+/);
      if (!/^\d{4} \d{2} \d{2}\s/.test(line) || p.length < 30) continue;
      const A = +p[21], ks = p.slice(22, 30).map(Number);
      if (A >= 0 && ks.every(k => k >= 0)) out.push({ day: Date.UTC(+p[0], +p[1] - 1, +p[2]), A, k: ks.reduce((a, b) => a + b, 0) });
    }
    if (!out.length) throw notData();
    return out;
  }
  /** The quiet days to try for the moment `ms`: the four nearest of the list and, for a moment of the last 75 days, the quietest of NOAA's table, the nearest
   *  first; then the table's second, for a station without data on those. A day counts once Canada's data of it are out, a day late. */
  function quietDays(ms, list, daily, now) {
    const known = (day) => day + 2 * DAY + 2 * HOUR < now, off = (q) => Math.abs(q.day + DAY / 2 - ms);
    const out = list.filter(q => known(q.day)).map(q => ({ day: q.day, says: q.rank === 1 ? "the quietest day of its month" : "the second quietest day of its month" }));
    const low = now - ms < 75 * DAY ? daily.filter(d => known(d.day)).sort((a, b) => a.A - b.A || a.k - b.k) : [], has = (d) => out.some(q => q.day === d.day);
    if (low[0] && !has(low[0])) out.push({ day: low[0].day, says: "the day with the lowest planetary A index of the last 30 days" });
    out.sort((a, b) => off(a) - off(b));
    out.splice(4);   // (the third and fourth are asked for only at a station without data on the first two)
    if (low[1] && !has(low[1])) out.push({ day: low[1].day, says: "the day with the second lowest planetary A index of the last 30 days" });
    return out;
  }

  // ───────────────────────── geometry ─────────────────────────
  /** The point `arc` degrees from (lat, lon) along the azimuth `az` (° clockwise from north), as [lat, lon]. */
  function along(lat, lon, az, arc) {
    const la = lat * DEG, g = arc * DEG, a = az * DEG, s = clamp(Math.sin(la) * Math.cos(g) + Math.cos(la) * Math.sin(g) * Math.cos(a), -1, 1);
    const lo = lon * DEG + Math.atan2(Math.sin(a) * Math.sin(g) * Math.cos(la), Math.cos(g) - Math.sin(la) * s);
    return [Math.asin(s) / DEG, ((lo / DEG + 540) % 360) - 180];
  }
  const azimuth = (n, e) => (Math.atan2(e, n) / DEG + 360) % 360;
  /** Turned 90° clockwise as seen from above: north, east → −east, north. */
  const turned = (n, e) => [-e, n];
  const POINTS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
  const pointName = (az) => POINTS[Math.round(az / 45) % 8];
  function distanceKm(la1, lo1, la2, lo2) {
    const p1 = la1 * DEG, p2 = la2 * DEG, a = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((lo2 - lo1) * DEG / 2) ** 2;
    return 2 * RE_KM * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  /** The stations drawn at a zoom: one stands for those within 300 km of it at 1×, 150 km at 2×, and so on (the table's order decides, so the set
   *  does not change as the globe turns). It keeps 20 arrows off Central Europe, and their requests off the server. The ones beside the cameras
   *  may stand closer, 200 km at 1×. */
  function spread(list, zoom) {
    const out = [], z = Math.max(0.3, zoom);
    for (const s of list) if (!out.some(q => distanceKm(q.lat, q.lon, s.lat, s.lon) < (s.cda ? 200 : 300) / z)) out.push(s);
    return out;
  }
  /** The arrows' scale: ARC_MAX degrees of arc for the first of STEPS that 95 % of the values stay under. The rest are longer; an arc along the
   *  ground cannot leave the globe. */
  const ARC_MAX = 13, STEPS = [100, 150, 200, 300, 400, 600, 800, 1000, 1500, 2000, 3000, 4000, 6000];
  const fullScale = (max) => STEPS.find(s => s >= max) || Math.ceil(max / 1000) * 1000;
  /** An arrow ends at this many times the full scale, without a head, and its card says so: so that no value, good or bad, can cross the globe. */
  const LONGEST = 3;
  /** The arc of a change of the full scale at a zoom: closer, an arrow takes less of the ground, so that on the screen it grows by 1.6 where the
   *  map grows by 3.3. Else the long ones would cross the whole view. The key follows. */
  const arcAt = (zoom) => ARC_MAX * Math.pow(Math.max(1, zoom || 1), -0.6);
  /** The change whose arrow is 34 to 96 px long at the middle of the view, for the key. */
  function keyChange(full, scalePx, arc = ARC_MAX) {
    const px = (nT) => scalePx * Math.sin(arc * nT / full * DEG);
    return [5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5].find(s => s <= full && px(s) <= 96) || 5;
  }
  /** The centered dipole of IGRF-14 at `ms`: the unit vector to its northern pole, geographic. */
  function dipole(ms) {
    const I = root.IGRF14;
    if (!I) return null;
    const year = 1970 + ms / (365.2425 * DAY), k = clamp(Math.floor((year - I.epochs[0]) / 5), 0, I.epochs.length - 1), dt = year - I.epochs[k];
    const at = (a, sv, i) => (k < I.epochs.length - 1 ? a[k][i] + (a[k + 1][i] - a[k][i]) * dt / 5 : a[k][i] + sv[i] * dt);
    const v = [-at(I.g, I.gSV, 1), -at(I.h, I.hSV, 1), -at(I.g, I.gSV, 0)], m = Math.hypot(...v);
    return v.map(x => x / m);
  }
  /** The main field of IGRF-14 at a place on the ground, nT: { north, east, down }, geographic; or null. */
  function mainField(lat, lon, ms) {
    const I = root.IGRF14;
    if (!I) return null;
    const year = 1970 + ms / (365.2425 * DAY), k = clamp(Math.floor((year - I.epochs[0]) / 5), 0, I.epochs.length - 1), dt = year - I.epochs[k];
    const at = (a, sv, i) => (k < I.epochs.length - 1 ? a[k][i] + (a[k + 1][i] - a[k][i]) * dt / 5 : a[k][i] + sv[i] * dt);
    // the place in geocentric terms (WGS 84)
    const A = 6378.137, B = 6356.7523, la = lat * DEG, lo = lon * DEG, w = Math.hypot(A * Math.cos(la), B * Math.sin(la)), px = A * A / w * Math.cos(la), pz = B * B / w * Math.sin(la);
    const r = Math.hypot(px, pz), st = px / r, ct = pz / r, tilt = la - Math.atan2(pz, px), P = [[1]], S = [[0]];   // P: Schmidt's functions of the colatitude, S: their slopes
    let north = 0, east = 0, down = 0;
    for (let n = 1; n <= 13; n++) {
      P[n] = []; S[n] = [];
      const R = Math.pow(RE_KM / r, n + 2);
      for (let m = 0; m <= n; m++) {
        if (m === n) { const f = n > 1 ? Math.sqrt((2 * n - 1) / (2 * n)) : 1; P[n][n] = f * st * P[n - 1][n - 1]; S[n][n] = f * (st * S[n - 1][n - 1] + ct * P[n - 1][n - 1]); }
        else {
          const f = Math.sqrt(n * n - m * m), g = Math.sqrt((n - 1) * (n - 1) - m * m), p2 = m <= n - 2 ? P[n - 2][m] : 0, s2 = m <= n - 2 ? S[n - 2][m] : 0;
          P[n][m] = ((2 * n - 1) * ct * P[n - 1][m] - g * p2) / f; S[n][m] = ((2 * n - 1) * (ct * S[n - 1][m] - st * P[n - 1][m]) - g * s2) / f;
        }
        const i = n * (n + 1) / 2 - 1 + m, g = at(I.g, I.gSV, i), h = at(I.h, I.hSV, i), cm = Math.cos(m * lo), sm = Math.sin(m * lo), u = g * cm + h * sm;
        north += R * u * S[n][m]; east += R * m * (g * sm - h * cm) * P[n][m] / st; down -= (n + 1) * R * u * P[n][m];
      }
    }
    return { north: north * Math.cos(tilt) + down * Math.sin(tilt), east, down: down * Math.cos(tilt) - north * Math.sin(tilt) };
  }
  /** How the horizontal axes of a CDAWeb ground magnetometer lie on a quiet day of level L: that day's field points to magnetic north, which IGRF-14
   *  gives, so the first axis is that declination less the field's angle from it. { turn: ° from geographic north to the first axis; ok: the axis is
   *  within 10° of magnetic north, as the data sets say, and the level is the Earth's field, its horizontal strength within a quarter of IGRF-14's;
   *  about: how far off the turn may be, °, by that strength }. At The Pas the turn is 8.5° to 8.7° on eight quiet days from 2006 to 2024. */
  function axesOf(s, L, ms) {
    const F = mainField(s.lat, s.lon, ms);
    if (!F || !Number.isFinite(L.x + L.y)) return { turn: NaN, ok: false, about: NaN };
    const a = Math.atan2(L.y, L.x) / DEG, off = Math.abs(Math.hypot(L.x, L.y) / Math.hypot(F.north, F.east) - 1);
    return { turn: Math.atan2(F.east, F.north) / DEG - a, ok: Math.abs(a) <= 10 && off <= 0.25, about: Math.max(3, s.doubt || 0, Math.ceil(Math.asin(Math.min(1, off)) / DEG)) };
  }
  /** Observatories on strongly magnetic rock: how far the field there lies from IGRF-14, nT to the north and east. Kiruna stands on iron ore (definitive
   *  data of 2022 to 2025), Scott Base on a volcano (its preliminary data since 2023). */
  const ROCK = { KIR: [-825, -1950], SBA: [-1010, 3270] }, final = (grade) => GRADES.indexOf(grade) >= 2;
  /** Whether a day's level (levelOf) is the Earth's field along geographic north and east: within `most` nT of IGRF-14. Asked of INTERMAGNET's preliminary
   *  data alone, which can lie elsewhere: Vernadsky's of 2024-03-17 say 414 nT for the whole field, and Nurmijärvi's of 2024-03-16, Shumagin's of 2026-03-19
   *  and Fredericksburg's of 2026-12-13 are along magnetic north, 2,600 to 4,000 nT off. At the other stations the level was at most 1,350 nT off, on
   *  ten days from 1998 to 2026 (488 days of stations, four of them refused here). */
  function fits(s, L, ms, grade, most = 1500) {
    const F = s.cda || final(grade) ? null : mainField(s.lat, s.lon, ms), a = ROCK[s.code] || [0, 0];
    return !F || !Number.isFinite(L.x + L.y) || Math.hypot(L.x - F.north - a[0], L.y - F.east - a[1]) <= most;
  }
  /** Whether a day's data have the zero and the axes of the quiet day. D: the day (intoDay); q: { level, grade } of the quiet day. Two days of final data
   *  have. A great storm moved the median of a whole day by 256 nT at most (2024-05-11, 46 stations). The median of a part of a day can move more. */
  function sameZero(s, D, day, q) {
    const l = levelOf(D.v), whole = D.n >= 1080;
    return fits(s, l, day, D.grade, whole ? 1500 : 3000) && ((final(D.grade) && final(q.grade)) || !(Math.hypot(l.x - q.level.x, l.y - q.level.y) > (whole ? 1000 : 3000)));
  }
  /** (first axis, second axis) turned by `turn`° to (north, east). */
  const toNorth = (h, e, turn) => { const c = Math.cos(turn * DEG), q = Math.sin(turn * DEG); return [h * c - e * q, h * q + e * c]; };
  /** Dipole latitude and longitude (°) of a place; `p` = dipole(ms). */
  function magnetic(lat, lon, p) {
    if (!p) return { lat: NaN, lon: NaN };
    const la = lat * DEG, lo = lon * DEG, u = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
    const z = u[0] * p[0] + u[1] * p[1] + u[2] * p[2], h = Math.hypot(p[0], p[1]), y = [-p[1] / h, p[0] / h, 0], x = [y[1] * p[2], -y[0] * p[2], y[0] * p[1] - y[1] * p[0]];
    return { lat: Math.asin(clamp(z, -1, 1)) / DEG, lon: Math.atan2(u[0] * y[0] + u[1] * y[1], u[0] * x[0] + u[1] * x[1] + u[2] * x[2]) / DEG };
  }
  /** The stations within `half`° of dipole longitude of `st`, north to south by dipole latitude, `st` always among them; the nearest `most`. */
  function lineOf(st, all, p, half = 17, most = 7) {
    const o = magnetic(st.lat, st.lon, p), rows = all.map(s => { const m = magnetic(s.lat, s.lon, p); return { s, lat: m.lat, d: Math.abs(((m.lon - o.lon + 540) % 360) - 180) }; });
    // near the dipole's pole a degree of longitude is short: the distance from the meridian counts there, not the angle
    const off = (r) => Math.min(r.d, 90) * Math.cos(r.lat * DEG) / Math.cos(62 * DEG);
    return rows.filter(r => r.s === st || (Math.sign(r.lat) === Math.sign(o.lat) && off(r) <= half)).sort((a, b) => (a.s === st ? -1 : b.s === st ? 1 : off(a) - off(b)))
      .slice(0, most).sort((a, b) => b.lat - a.lat);
  }

  // ───────────────────────── asking ─────────────────────────
  const BGS = "https://imag-data.bgs.ac.uk/GIN_V1/GINServices", USGS = "https://geomag.usgs.gov/ws/data/", KYOTO = "https://wdc.kugi.kyoto-u.ac.jp/hapi/data",
        SWPC = "https://services.swpc.noaa.gov/text/daily-geomagnetic-indices.txt", CDAS = "https://cdaweb.gsfc.nasa.gov/WS/cdasr/1/dataviews/sp_phys/datasets";
  /** The text of a gzip file (CDAWeb's), refused past `cap` bytes; a body that is no gzip file is taken as the text it is. */
  async function unzip(blob, cap = 8e6) {
    const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (head[0] !== 0x1f || head[1] !== 0x8b) return blob.text();
    const rd = blob.stream().pipeThrough(new DecompressionStream("gzip")).getReader(), parts = [];
    for (let n = 0; ;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > cap) { rd.cancel(); throw new Error("inflates past the limit"); } parts.push(value); }
    return new Blob(parts).text();
  }
  /** The servers by name, for the page's texts. */
  const SERVERS = { bgs: [BGS, "INTERMAGNET's server"], usgs: [USGS, "The USGS server"], cda: [CDAS, "CDAWeb"], cda10: [CDAS, "CDAWeb"] };
  /** One gate for every request: at most 3 in flight and 3 a second, and at most 2 at one server, so that a server that does not answer cannot hold up
   *  the others. A request is given up after 12 s (CDAWeb's after 20 s: it needs 2 to 4 s to make a day's means). A server that answers 429 or 503 rests
   *  for a minute, or until the time that it names (Retry-After, js/now-rules.js). One that failed twice in a row rests for a minute too: it is `down` until it answers again. */
  function Gate(max = 3, gap = 340, each = 2) {
    let flying = 0, queued = 0, last = 0, line = Promise.resolve();
    const { retryAfter, restLeft } = root.NowRules || require("./now-rules.js");
    const rest = new Map(), refused = new Set(), told = new Map(), here = new Map(), fails = new Map(), stats = { asked: 0, bytes: 0, failed: 0, most: 0, hosts: {}, failures: [] };
    const host = (url) => new URL(url).host, pause = (ms) => new Promise(r => setTimeout(r, ms));
    /** Waits for this request's turn: whoever calls, and however many at once. */
    const since = () => { const now = Date.now(); if (last > now) last = now; return now - last; };   // (a clock set back does not stop the line)
    const turn = () => { queued++; return (line = line.then(async () => { while (flying >= max || since() < gap) await pause(flying >= max ? 40 : Math.max(5, gap - since())); flying++; queued--; last = Date.now(); stats.most = Math.max(stats.most, flying); })); };
    const down = (url) => (fails.get(host(url)) || 0) >= 2, named = (h) => restLeft(told.get(h) || 0, Date.now());
    return {
      stats,
      /** ms until a request may start, to `url` where one is named; Infinity while three are in flight, or two at that server. A long rest is told a minute at a time: the
       *  others are looked at meanwhile. */
      wait(url) { const now = Date.now(), h = url && host(url); return flying + queued >= max || (h && (here.get(h) || 0) >= each) ? Infinity : Math.max(0, gap - since(), h ? Math.min(60e3, restLeft(rest.get(h) || 0, now)) : 0); },
      /** Whether the server of `url` failed the last two times: no answer in time, none at all, one that is no data, or an error of its own. */
      down,
      /** What is left of the time that the server of `url` named itself [ms]; 0 where it named none. */
      named: (url) => named(host(url)),
      /** `read` turns the answer into what is wanted and throws at one it does not know: that counts as a failure of the server too. */
      async ask(url, as = "text", how = {}, read = (x) => x) {
        const h = host(url);
        here.set(h, (here.get(h) || 0) + 1);
        await turn();
        if (named(h)) { flying--; here.set(h, here.get(h) - 1); throw new Error("the server is left alone for now"); }   // (refused while this one stood in line)
        stats.asked++;
        const at = (stats.hosts[h] = stats.hosts[h] || { asked: 0, bytes: 0 }), ac = new AbortController(), t = setTimeout(() => ac.abort(), url.startsWith(CDAS) ? 20e3 : 12e3);
        at.asked++;
        try {
          const r = await fetch(url, { signal: ac.signal, credentials: "omit", referrerPolicy: "no-referrer", ...how });
          if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status, rest: retryAfter(r.headers, Date.now()), none: NO_DATA.test((await r.text().catch(() => "")).slice(0, 2000)) });
          const raw = as === "gzip", b = raw ? await r.blob() : await r.text(), n = raw ? b.size : b.length;
          stats.bytes += n; at.bytes += n;
          const got = read(as === "json" ? JSON.parse(b) : as === "gzip" ? await unzip(b) : b);
          fails.delete(h); if (!refused.has(h)) rest.delete(h);   // (it answers: only a rest it asked for goes on)
          return got;
        } catch (e) {
          const count = e.status ? (e.none ? -9 : 1) : ["AbortError", "TypeError", "SyntaxError"].includes(e.name) ? 1 : 0;   // (SyntaxError: a page of words instead of data, as on a day of maintenance)
          fails.set(h, Math.max(0, (fails.get(h) || 0) + count));
          if (e.status === 429 || e.status === 503) { refused.add(h); told.set(h, Date.now() + Math.max(named(h), e.rest)); } else if ((rest.get(h) || 0) <= Date.now()) refused.delete(h);
          if (e.status === 429 || e.status === 503 || down(url)) rest.set(h, Date.now() + Math.max(60e3, named(h)));
          stats.failed++; stats.failures = [...stats.failures.slice(-11), `${e.status || e.name}: ${url.slice(0, 220)}`]; throw e;
        } finally { clearTimeout(t); flying--; here.set(h, here.get(h) - 1); }
      },
    };
  }
  /** Days that no longer change (older than 45 days), kept in this browser for a month as 32-bit numbers, with the minutes left out. */
  const Kept = {
    key: (id) => `ground-days/v3/${encodeURIComponent(id)}`,
    open: () => (root.caches ? root.caches.open("helios-ground-v3").catch(() => null) : Promise.resolve(null)),
    async get(id) {
      try { const c = await this.open(), r = c && await c.match(this.key(id)); return r && Date.now() - +r.headers.get("x-kept") < 30 * DAY ? { v: new Float32Array(await r.arrayBuffer()), grade: r.headers.get("x-grade") || "", by: decodeURIComponent(r.headers.get("x-by") || ""), cut: (r.headers.get("x-cut") || "").split(",").filter(Boolean).map(Number) } : null; } catch (e) { return null; }
    },
    async put(id, d) { try { const c = await this.open(); if (c) await c.put(this.key(id), new Response(d.v.buffer.slice(0), { headers: { "x-kept": String(Date.now()), "x-grade": d.grade, "x-by": encodeURIComponent(d.by), "x-cut": d.cut ? [...d.cut].join(",") : "" } })); } catch (e) { /* this visit only */ } },
  };

  const api = {
    STATIONS, BY_CODE, running, GRADES, GRADE_SAYS, gradesSay, zerosSay, listed, leftOut, parseGin, parseUsgs, parseMade, parseCda, intoDay, median, levelOf, SPREAD,
    QUIET, LISTED, quietNear, parseQuietList, parseDaily, quietDays,
    along, azimuth, turned, pointName, distanceKm, spread, ARC_MAX, fullScale, LONGEST, arcAt, keyChange, dipole, mainField, axesOf, fits, sameZero, toNorth, magnetic, lineOf,
    BGS, USGS, KYOTO, SWPC, CDAS, SERVERS, unzip, Gate, Kept, dayStart, isoDay, dayText, signed,
  };
  root.GroundData = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

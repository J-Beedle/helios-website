/* NOAA's bucket and nowCOAST's map service without the network, for the checks of the weather (tools/weather_data_check.js and the page's own).
 *
 * tools/weather/ holds what the servers sent on 2026-12-31: the wind at 10 m, the pressure at sea level and the cloud cover of the GFS run of 2026-12-30 18 UTC,
 * 6 hours ahead (three byte ranges of its 1° file), lines of its index, and one small infrared picture of 2026-12-30 23 UTC. NOAA's data are open to the public, to be used as
 * desired (registry.opendata.aws/noaa-gfs-bdp-pds and /noaa-gmgsi). expected.json has the same fields as another program decoded them.
 *
 *   const B = bucket({ newest: Date.UTC(2026, 11, 30, 18) });
 *   B.fetch          for WeatherData.create({ fetch: B.fetch, store: null, worker: null, gap: 0 })
 *   B.answer(url, headers) → { status, body, type }, for tools/page.js: answer: (url, type, request) => B.answer(url, request.headers) (null for another host)
 *   B.asked          every request, "path" or "path from-to"
 *   B.lost, B.refuse sets of parts of addresses that are answered with 404, or with 403
 * Every run and hour has the recorded wind, pressure and clouds with that hour written into them; the other fields are made here, smooth and plain.
 */
"use strict";
const fs = require("fs"), path = require("path"), DIR = path.join(__dirname, "weather"), W = require("../js/weather-data.js");
const HOUR = 3600e3, DEG = Math.PI / 180, RUN = Date.UTC(2026, 11, 30, 18), AHEAD = 6;
const file = (n) => new Uint8Array(fs.readFileSync(path.join(DIR, n)));

// ───────────────────────── writing GRIB2 (its own code: nothing of the decoder is used) ─────────────────────────
function Writer() {
  const out = []; let acc = 0, n = 0;
  return {
    bits(v, w) { for (let k = w - 1; k >= 0; k--) { acc = acc * 2 + (Math.floor(v / 2 ** k) % 2); if (++n === 8) { out.push(acc); acc = n = 0; } } },
    whole() { while (n) this.bits(0, 1); },
    out,
  };
}
const be = (v, n) => { const o = []; for (let k = n - 1; k >= 0; k--) o.push(Math.floor(v / 256 ** k) % 256); return o; };
const sm = (v, n) => { const o = be(Math.abs(v), n); if (v < 0) o[0] |= 128; return o; };
const f32 = (v) => { const b = Buffer.alloc(4); b.writeFloatBE(v); return [...b]; };
const section = (n, body) => [...be(body.length + 5, 4), n, ...body];
const widthOf = (v) => (v > 0 ? Math.floor(Math.log2(v)) + 1 : 0);
/** One message of the field `id`: f(lat, lon) gives its values (NaN: missing). how: { template: 0, 2 or 3, order: 1 or 2, missing: 0, 1 or 2, digits: decimal places, bitmap,
 *  scan: the scanning mode, west: the first column's longitude, mean: an average over hours, nx, ny }. */
function gribOf(id, run, hour, f, how = {}) {
  const { template = 0, order = 2, missing = 0, digits = 2, bitmap = false, scan = 0, west = 0, mean = false, nx = 72, ny = 37 } = how, F = W.FIELDS[id].is, step = 180 / (ny - 1), d = new Date(run);
  // the values in the order in which the file has them
  const inner = scan & 0x20 ? ny : nx, outer = scan & 0x20 ? nx : ny, v = [];
  for (let o = 0; o < outer; o++) for (let q = 0; q < inner; q++) {
    const k = scan & 0x10 && o % 2 ? inner - 1 - q : q, i = scan & 0x20 ? o : k, j = scan & 0x20 ? k : o;
    v.push(f(scan & 0x40 ? -90 + j * step : 90 - j * step, (((west + (scan & 0x80 ? nx - 1 - i : i) * step) % 360) + 360) % 360));
  }
  const map = bitmap ? v.map(x => (Number.isNaN(x) ? 0 : 1)) : null, some = map ? v.filter(x => !Number.isNaN(x)) : v, real = some.filter(x => !Number.isNaN(x)), ten = 10 ** digits, R = Math.round(Math.min(...real, 0) * ten);
  const X = some.map(x => (Number.isNaN(x) ? null : Math.round(x * ten) - R)), w = Writer();
  let packing;
  if (template === 0) {
    const bits = Math.max(1, widthOf(Math.max(...X)));
    packing = [...be(X.length, 4), ...be(0, 2), ...f32(R), ...sm(0, 2), ...sm(digits, 2), bits, 0];
    for (const x of X) w.bits(x, bits); w.whole();
  } else {
    let D = X; const head = [];
    if (template === 3) {
      const at = X.map((x, i) => (x === null ? -1 : i)).filter(i => i >= 0), z = at.map(i => X[i]), diff = z.map((x, i) => (i < order ? 0 : order === 1 ? x - z[i - 1] : x - 2 * z[i - 1] + z[i - 2])), least = Math.min(...diff.slice(order));
      D = X.slice(); at.forEach((i, k) => { D[i] = k < order ? 0 : diff[k] - least; });
      head.push(...sm(z[0], 3), ...(order === 2 ? sm(z[1], 3) : []), ...sm(least, 3));
    }
    const sizes = []; for (let left = D.length, k = 0; left > 0; k++) { const n = Math.min(left, [8, 23, 12, 38, 9][k % 5]); sizes.push(n); left -= n; }
    const groups = []; let p = 0;
    for (const n of sizes) {
      const g = D.slice(p, p + n), have = g.filter(x => x !== null); p += n;
      const ref = have.length ? Math.min(...have) : null, top = have.length ? Math.max(...have) - ref : 0, holes = have.length < n;
      groups.push({ g, ref, width: !have.length ? 0 : holes ? widthOf(top + missing + 1) : widthOf(top) ? widthOf(top + (missing ? missing : 0)) : 0 });
    }
    const bits = widthOf(Math.max(...groups.map(g => g.ref || 0)) + 3), none = 2 ** bits - 1, wide = widthOf(Math.max(...groups.map(g => g.width)));
    packing = [...be(D.length, 4), ...be(template, 2), ...f32(R), ...sm(0, 2), ...sm(digits, 2), bits, 0, 1, missing, ...f32(9999), ...f32(9998), ...be(groups.length, 4), 0, wide, ...be(8, 4), 1, ...be(sizes[sizes.length - 1], 4), 5, ...(template === 3 ? [order, 3] : [])];
    w.out.push(...head);
    for (const g of groups) w.bits(g.ref === null ? none : g.ref, bits); w.whole();
    for (const g of groups) w.bits(g.width, wide); w.whole();
    for (const n of sizes) w.bits(Math.max(0, n - 8), 5); w.whole();
    for (const g of groups) if (g.width) for (const x of g.g) w.bits(x === null ? 2 ** g.width - 1 - (missing === 2 && Math.floor(g.width) % 2 ? 1 : 0) : x - g.ref, g.width); w.whole();
  }
  const lat1 = scan & 0x40 ? -90 : 90, lon1 = scan & 0x80 ? west + (nx - 1) * step : west, lon2 = scan & 0x80 ? west : west + (nx - 1) * step, E = 1e6, turn = (x) => ((x % 360) + 360) % 360, bitsOf = Writer();
  if (map) { for (const m of map) bitsOf.bits(m, 1); bitsOf.whole(); }
  const [cat, par, surface, level] = F;
  const body = [
    ...section(1, [...be(7, 2), ...be(0, 2), 2, 1, 1, ...be(d.getUTCFullYear(), 2), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), 0, 0, 0, 1]),
    ...section(3, [0, ...be(nx * ny, 4), 0, 0, ...be(0, 2), 6, 0, ...be(0, 4), 0, ...be(0, 4), 0, ...be(0, 4), ...be(nx, 4), ...be(ny, 4), ...be(0, 4), ...be(0xffffffff, 4), ...sm(lat1 * E, 4), ...sm(Math.round(turn(lon1) * E), 4), 48, ...sm(-lat1 * E, 4), ...sm(Math.round(turn(lon2) * E), 4), ...be(Math.round(step * E), 4), ...be(Math.round(step * E), 4), scan]),
    ...section(4, [...be(0, 2), ...be(mean ? 8 : 0, 2), cat, par, 2, 0, 96, ...be(0, 2), 0, 1, ...be(hour, 4), surface, 0, ...be(level, 4), 255, 0, ...be(0, 4), ...(mean ? new Array(24).fill(0) : [])]),
    ...section(5, packing), ...section(6, map ? [0, ...bitsOf.out] : [255]),
  ];
  const total = 16 + body.length + 5 + w.out.length + 4;
  return Uint8Array.from([71, 82, 73, 66, 0, 0, 0, 2, ...be(0, 4), ...be(total, 4), ...body, ...be(w.out.length + 5, 4), 7, ...w.out, 55, 55, 55, 55]);
}
/** A message with another start and hour written into it. */
function restamp(bytes, run, hour) {
  const b = bytes.slice(), dv = new DataView(b.buffer), d = new Date(run);
  for (let p = 16; b[p] !== 55 || b[p + 1] !== 55; p += dv.getUint32(p)) {
    if (b[p + 4] === 1) { dv.setUint16(p + 12, d.getUTCFullYear()); b[p + 14] = d.getUTCMonth() + 1; b[p + 15] = d.getUTCDate(); b[p + 16] = d.getUTCHours(); }
    if (b[p + 4] === 4) dv.setUint32(p + 18, hour);
  }
  return b;
}

// ───────────────────────── the servers ─────────────────────────
const wind = file("wind-10m.grb"), first = new DataView(wind.buffer).getUint32(12);
const RECORDED = { "u@surface": wind.slice(0, first), "v@surface": wind.slice(first), pressure: file("pressure.grb"), cloud: file("cloud.grb") };
/** The fields that are made here: a jet in each hemisphere with waves in it, colder toward the poles and with the height, bands of clouds. */
const c = (a) => Math.cos(a * DEG), s = (a) => Math.sin(a * DEG), MADE = {
  u: (k) => (la, lo) => k * (Math.exp(-(((Math.abs(la) - 45 - 5 * s(4 * lo)) / 12) ** 2)) * 60 - 8 * Math.exp(-((la / 15) ** 2))), v: (k) => (la, lo) => k * 25 * c(4 * lo) * Math.exp(-(((Math.abs(la) - 45) / 18) ** 2)),
  temp: (km) => (la) => 300 - 45 * s(la) ** 2 - 6 * km, bands: (n, at) => (la, lo) => Math.max(0, Math.min(100, 100 * c(n * lo + 3 * la) * Math.exp(-(((la - at) / 25) ** 2)))), rain: (la, lo) => 5e-4 * Math.max(0, c(3 * lo + 2 * la)) * Math.exp(-((la / 40) ** 2)),
};
const made = new Map();
function original(id) {
  if (RECORDED[id]) return RECORDED[id];
  if (!made.has(id)) {
    const [k, at] = id.split("@"), L = W.LEVELS.find(l => l.key === at), f = k === "u" || k === "v" ? MADE[k](0.3 + (L.km / 10.5) * 0.7) : k === "temp" ? MADE.temp(L.km) : id === "rain" ? MADE.rain : MADE.bands(...{ "cloud-low": [5, -30], "cloud-middle": [4, 20], "cloud-high": [3, 50] }[id]);
    made.set(id, gribOf(id, RUN, AHEAD, f, { nx: 360, ny: 181, digits: id === "rain" ? 6 : 1 }));
  }
  return made.get(id);
}
const ORDER = ["pressure", ...["250", "500", "700", "850"].flatMap(l => [`temp@${l}`, `u@${l}`, `v@${l}`]), "temp@surface", "u@surface", "v@surface", "rain", "cloud-low", "cloud-middle", "cloud-high", "cloud"], AVERAGED = ["rain", "cloud-low", "cloud-middle", "cloud-high", "cloud"];
/** A run's file: its index, and its bytes from one to another. As in NOAA's, an average follows each cloud and the rain in the hours after the first. */
function fileAt(run, hour) {
  const stamp = new Date(run).toISOString().slice(0, 13).replace(/[-T]/g, ""), rows = [], parts = []; let at = 0;
  for (const id of ORDER) {
    const F = W.FIELDS[id], line = (when) => rows.push(`${rows.length + 1}:${at}:d=${stamp}:${F.name}:${F.where}:${when}:`), n = original(id).length;
    line(hour ? `${hour} hour fcst` : "anl"); parts.push({ id, from: at, to: at + n }); at += n;
    if (hour && AVERAGED.includes(id)) { line(`${hour - ((hour - 1) % 6) - 1}-${hour} hour ave fcst`); at += 60000; }
  }
  return {
    index: rows.join("\n") + "\n", length: at,
    bytes(from, to) { const o = new Uint8Array(Math.max(0, Math.min(to, at) - from)); for (const p of parts) if (p.from < to && p.to > from) { const b = restamp(original(p.id), run, hour), a = Math.max(from, p.from); o.set(b.subarray(a - p.from, Math.min(to, p.to) - p.from), a - from); } return o; },
  };
}
function bucket({ newest = RUN, pictures } = {}) {
  const asked = [], lost = new Set(), refuse = new Set(), text = (s1) => new TextEncoder().encode(s1), hours = pictures || [5, 4, 3, 2, 1].map(k => newest + 6 * HOUR - k * HOUR);
  function answer(url, headers = {}) {
    const u = new URL(url), range = /bytes=(\d+)-(\d+)/.exec(headers.Range || headers.range || "");
    if (![new URL(W.BUCKET).host, new URL(W.NOWCOAST).host].includes(u.host)) return null;
    asked.push(decodeURIComponent(u.pathname + u.search).slice(1) + (range ? ` ${range[1]}-${range[2]}` : ""));
    if ([...refuse].some(x => url.includes(x))) return { status: 403, body: text("<Error/>"), type: "application/xml" };
    if ([...lost].some(x => url.includes(x))) return { status: u.searchParams.has("list-type") ? 200 : 404, body: text("<ListBucketResult><KeyCount>0</KeyCount></ListBucketResult>"), type: "application/xml" };
    if (u.host === new URL(W.NOWCOAST).host) {
      if (u.searchParams.get("request") === "GetCapabilities") return { status: 200, type: "text/xml", body: text(`<WMS_Capabilities><Layer><Dimension name="time" default="${new Date(hours[hours.length - 1]).toISOString()}" units="ISO8601" nearestValue="1">${hours.map(t => new Date(t).toISOString()).join(",")}</Dimension></Layer></WMS_Capabilities>`) };
      return { status: 200, type: "image/jpeg", body: file("picture.jpg") };
    }
    const key = u.searchParams.get("prefix") || u.pathname.slice(1), m = /^gfs\.(\d{4})(\d\d)(\d\d)\/(\d\d)\/(atmos\/)?gfs\.t\d\dz\.pgrb2\.1p00\.f(\d{3})(\.idx)?$/.exec(key), run = m && Date.UTC(+m[1], m[2] - 1, +m[3], +m[4]), hour = m && +m[6], there = m && run <= newest && run >= W.FIRST && !!m[5] === run >= W.CLOUDS && hour % 3 === 0 && hour <= 384;
    if (u.searchParams.has("list-type")) return { status: 200, type: "application/xml", body: text(`<?xml version="1.0"?>\n<ListBucketResult xmlns="x"><KeyCount>${there ? 2 : 0}</KeyCount>${there ? `<Contents><Key>${key}</Key><Size>44713216</Size></Contents><Contents><Key>${key}.idx</Key><Size>41266</Size></Contents>` : ""}</ListBucketResult>`) };
    if (!there) return { status: 404, type: "application/xml", body: text("<Error><Code>NoSuchKey</Code></Error>") };
    const f = fileAt(run, hour);
    if (m[7]) return { status: 200, type: "binary/octet-stream", body: text(f.index) };
    return range ? { status: 206, type: "binary/octet-stream", body: f.bytes(+range[1], +range[2] + 1) } : { status: 200, type: "binary/octet-stream", body: f.bytes(0, f.length) };
  }
  const fetch = async (url, init = {}) => { if (init.signal && init.signal.aborted) throw new DOMException("aborted", "AbortError"); const a = answer(url, init.headers); return new Response(a.body, { status: a.status, headers: { "content-type": a.type } }); };
  return { answer, fetch, asked, lost, refuse };
}
module.exports = { bucket, gribOf, restamp, fileAt, file, RECORDED, RUN, AHEAD, DIR };

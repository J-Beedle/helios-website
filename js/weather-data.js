/* Weather for the LEO view (2026-12-30): wind, temperature, clouds, rain and pressure of a forecast model, and a satellite picture of the clouds.
 * This file finds the hours, asks for them and turns them into plain grids. It draws nothing.
 *
 * Where the data come from
 *   - The model: NOAA's Global Forecast System (GFS), from NOAA's public bucket noaa-gfs-bdp-pds at Amazon. It is started four times a day, at 00, 06, 12
 *     and 18 UTC. The hours up to four days ahead are there 3 h 54 min to 3 h 58 min after the start, once 4 h 13 min, and those up to 16 days after 5 h 09 min to 5 h 15 min
 *     (nine runs of July and December 2026, by the bucket's own times). Asked for on its 1° grid, of which a file holds every third hour: one field is 50 to 80 kB there, and 0.9 MB on the 0.25° grid. An index beside each file says at
 *     which byte each field begins, so only the fields wanted are asked for.
 *     Terms (registry.opendata.aws/noaa-gfs-bdp-pds, read 2026-12-30): open to the public, to be used as desired. NOAA asks to be named. No endorsement may be
 *     implied, and changed data may not be called NOAA's original data.
 *   - The picture: NOAA's Global Mosaic of Geostationary Satellite Imagery (GMGSI), infrared at 12 μm, put together from GOES-18, GOES-19, Himawari-9, Meteosat-9 and
 *     Meteosat-10, from NOAA nowCOAST's map service. One gray picture an hour, 72° south to 72° north, 137 kB for the globe. The service holds its last five hours
 *     and no more. Its own words on fees and limits: none. Terms of the mosaic as for the model (registry.opendata.aws/noaa-gmgsi).
 *   - Looked at and not used: NASA GIBS has GOES-East, GOES-West and Himawari every ten minutes, but no Meteosat: at the equator nothing from 6.5° to 60.5° E (Africa, most of
 *     Europe), and its infrared pictures are in rainbow colors.
 *
 * Which serves what
 *   - The model has every hour from 2021-01-01 to 16 days ahead, the same at all places, and tells low from high clouds. It is a calculation.
 *   - The picture is a measurement, but only of the last hours and not of the poles. Bright is cold: high clouds, and also cold ground and ice. So a cloud is taken from it
 *     only where it is brighter than the ground would be at the model's temperature (cloudOf). Low clouds are hardly seen in it.
 *   - Whether a camera or a town has a clear sky is a question for neither the picture nor its cloudOf: the airport reports and the model's cloud cover answer it.
 *
 * What the numbers are
 *   - u is the wind toward the east and v the wind toward the north, both of the true directions of the place, also at the poles, where each meridian has its own.
 *   - A grid is a Float32Array of rows from 90° N to 90° S; each row goes from 0° E eastward. The value at row j and column i is the one of latitude 90 − j·step and longitude
 *     i·step, a point and not a cell.
 *   - Between two of the model's hours a value is the straight line between them.
 *
 * Read from outside, so nothing in it is trusted: every length and offset is checked, and a field is taken only if the file says it is the quantity, height, start and hour that
 * were asked for, on a grid of the whole Earth, with values that can be.
 *
 * GRIB2 by WMO's Manual on Codes (WMO-No. 306, Vol. I.2, part B, FM 92): grid template 3.0, product 4.0, packing 5.0, 5.2 and 5.3. Every file looked at, of 2021 to 2026, uses 5.3.
 *
 * The same file is the page's library and the worker that decodes. Exported for tools/weather_data_check.js.
 */
(function (root) {
  "use strict";
  const MIN = 60e3, HOUR = 3600e3, DAY = 864e5, DEG = Math.PI / 180, STEP = 3 * HOUR, CYCLE = 6 * HOUR;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), two = (n) => String(n).padStart(2, "0");
  /** Why something is not there. why: "before" | "after" (outside the model's reach), "absent" (not in that file), "none" (no such file), "refused", "slow", "offline",
   *  "rest" (the server is left alone for now), "bad" (what came is not what was asked for). */
  const miss = (why, message, more) => Object.assign(new Error(message), { why }, more);
  const stopped = () => Object.assign(new Error("no longer wanted"), { name: "AbortError" });

  // ───────────────────────── GRIB2 ─────────────────────────
  const bad = (what) => miss("bad", `GRIB2: ${what}`);
  /** GRIB's whole numbers have their sign in the first bit. */
  const s8 = (v) => (v & 0x80 ? -(v & 0x7f) : v), s16 = (v) => (v & 0x8000 ? -(v & 0x7fff) : v), s32 = (v) => (v >= 0x80000000 ? -(v - 0x80000000) : v);
  const MOST = 1440 * 721;   // values in a grid: 0.25°
  /** Numbers of any width up to 32 bits, one after the other, from the bytes `from` to `to` (not included). */
  function Bits(b, from, to) {
    let p = from * 8;
    const end = to * 8;
    const next = (n) => {
      if (p + n > end) throw bad("the data end too early");
      let v = 0;
      for (let left = n; left > 0;) { const have = 8 - (p & 7), k = Math.min(have, left); v = v * (1 << k) + ((b[p >> 3] >> (have - k)) & ((1 << k) - 1)); p += k; left -= k; }
      return v;
    };
    return { next, whole() { p = Math.ceil(p / 8) * 8; }, left: () => end - p };
  }
  /** Section 3: a grid of the whole Earth in latitude and longitude → { nx, ny, step, count, shift, flipX, flipY, byColumn, zigzag }. */
  function readGrid(b, dv, p, l) {
    if (l < 72 || b[p + 5] !== 0 || b[p + 10] !== 0 || dv.getUint16(p + 12) !== 0) throw bad("another grid than latitude and longitude");
    const nx = dv.getUint32(p + 30), ny = dv.getUint32(p + 34), count = dv.getUint32(p + 6), base = dv.getUint32(p + 38), scan = b[p + 71];
    if (!(nx >= 8 && ny >= 5) || nx * ny !== count || count > MOST) throw bad(`a grid of ${nx} × ${ny}`);
    if (base !== 0 && base !== 0xffffffff) throw bad("another unit of angle");
    if (scan & 0x0f) throw bad("shifted rows");
    const lat1 = s32(dv.getUint32(p + 46)) / 1e6, lon1 = s32(dv.getUint32(p + 50)) / 1e6, lat2 = s32(dv.getUint32(p + 55)) / 1e6, lon2 = s32(dv.getUint32(p + 59)) / 1e6;
    const flipX = !!(scan & 0x80), flipY = !!(scan & 0x40), step = 180 / (ny - 1), near = (x, y) => Math.abs(x - y) < 1e-4;
    if (!near(nx * step, 360) || !near(lat1, flipY ? -90 : 90) || !near(lat2, flipY ? 90 : -90)) throw bad("not a grid of the whole Earth");
    const west = flipX ? lon2 : lon1, shift = Math.round(west / step), off = ((((flipX ? lon1 - lon2 : lon2 - lon1) - (nx - 1) * step) % 360) + 540) % 360 - 180;
    if (!near(shift * step, west) || !near(off, 0)) throw bad("columns that do not lie on the degrees");
    return { nx, ny, step, count, shift: ((shift % nx) + nx) % nx, flipX, flipY, byColumn: !!(scan & 0x20), zigzag: !!(scan & 0x10) };
  }
  /** Section 4: what the field is of. Averages (4.8) are read too, and marked: a cloud cover "0-3 hour ave" is another quantity than one of the hour. */
  function readProduct(b, dv, p, l) {
    const t = l >= 9 ? dv.getUint16(p + 7) : -1;
    if (l < 34 || (t !== 0 && t !== 8)) throw bad(`product template 4.${t}`);
    const unit = b[p + 17], per = { 0: MIN, 1: HOUR, 2: DAY, 10: 3 * HOUR, 11: 6 * HOUR, 12: 12 * HOUR, 13: 1000 }[unit];
    if (!per) throw bad(`time unit ${unit}`);
    const scale = b[p + 23], value = dv.getUint32(p + 24);
    return { category: b[p + 9], parameter: b[p + 10], after: s32(dv.getUint32(p + 18)) * per, surface: b[p + 22], level: scale === 255 || value === 0xffffffff ? 0 : s32(value) / 10 ** s8(scale), mean: t === 8 };
  }
  /** Section 5: how the numbers are packed. */
  function readPacking(b, dv, p, l) {
    const t = l >= 11 ? dv.getUint16(p + 9) : -1, need = { 0: 21, 2: 47, 3: 49 }[t];
    if (!need || l < need) throw bad(`data template 5.${t}`);
    const k = { t, n: dv.getUint32(p + 5), r: dv.getFloat32(p + 11), e: s16(dv.getUint16(p + 15)), d: s16(dv.getUint16(p + 17)), bits: b[p + 19] };
    if (!Number.isFinite(k.r) || Math.abs(k.e) > 60 || Math.abs(k.d) > 20 || k.bits > 32) throw bad("scale factors that cannot be");
    if (t === 0) return k;
    Object.assign(k, { missing: b[p + 22], groups: dv.getUint32(p + 31), width0: b[p + 35], widthBits: b[p + 36], length0: dv.getUint32(p + 37), lengthStep: b[p + 41], lengthLast: dv.getUint32(p + 42), lengthBits: b[p + 46] });
    if (t === 3) Object.assign(k, { order: b[p + 47], bytes: b[p + 48] });
    if (k.missing > 2 || k.widthBits > 8 || k.lengthBits > 32 || k.groups > k.n || (k.n && !k.groups)) throw bad("groups that cannot be");
    if (t === 3 && ((k.order !== 1 && k.order !== 2) || k.bytes < 1 || k.bytes > 4)) throw bad(`differences of order ${k.order}`);
    return k;
  }
  /** Section 7: the k.n packed values, NaN where the file marks one as missing. */
  function unpack(b, p, l, k) {
    const out = new Float32Array(k.n), two2 = 2 ** k.e, ten = 10 ** -k.d, from = p + 5, to = p + l;
    if (k.t === 0) {
      if (!k.bits) return out.fill(k.r * ten);
      if (k.n * k.bits > (to - from) * 8) throw bad("the data end too early");
      const q = Bits(b, from, to);
      for (let i = 0; i < k.n; i++) out[i] = (k.r + q.next(k.bits) * two2) * ten;
      return out;
    }
    if (!k.n) return out;
    let at = from, first = [0, 0], least = 0;
    if (k.t === 3) {
      if (from + k.bytes * (k.order + 1) > to) throw bad("the data end too early");
      const q = Bits(b, from, to), signed = () => { const v = q.next(8 * k.bytes), top = 2 ** (8 * k.bytes - 1); return v >= top ? top - v : v; };
      first = [signed(), k.order === 2 ? signed() : 0]; least = signed(); at += k.bytes * (k.order + 1);
    }
    const q = Bits(b, at, to), G = k.groups;
    if (G * (k.bits + k.widthBits + k.lengthBits) > q.left()) throw bad("the data end too early");
    const refs = new Float64Array(G), widths = new Uint8Array(G), lengths = new Float64Array(G);
    for (let g = 0; g < G; g++) refs[g] = k.bits ? q.next(k.bits) : 0;
    q.whole();
    for (let g = 0; g < G; g++) { const w = k.width0 + (k.widthBits ? q.next(k.widthBits) : 0); if (w > 32) throw bad("a width that cannot be"); widths[g] = w; }
    q.whole();
    for (let g = 0; g < G; g++) lengths[g] = k.length0 + k.lengthStep * (k.lengthBits ? q.next(k.lengthBits) : 0);
    lengths[G - 1] = k.lengthLast;
    q.whole();
    let sum = 0, need = 0;
    for (let g = 0; g < G; g++) { sum += lengths[g]; need += lengths[g] * widths[g]; }
    if (sum !== k.n || need > q.left()) throw bad("groups that do not fill the grid");
    let i = 0, seen = 0, a = 0, z = 0;   // seen: values so far that are not missing; z, a: the last of them and the one before
    const topRef = 2 ** k.bits;
    for (let g = 0; g < G; g++) {
      const w = widths[g], ref = refs[g], top = 2 ** w;
      for (let m = 0; m < lengths[g]; m++, i++) {
        const x = w ? q.next(w) : 0;
        if (k.missing && (w ? x === top - 1 || (k.missing === 2 && x === top - 2) : k.bits && (ref === topRef - 1 || (k.missing === 2 && ref === topRef - 2)))) { out[i] = NaN; continue; }
        let v = ref + x;
        if (k.t === 3) {
          if (seen < k.order) v = first[seen]; else v += least + (k.order === 1 ? z : 2 * z - a);
          a = z; z = v; seen++;
        }
        out[i] = (k.r + v * two2) * ten;
      }
    }
    return out;
  }
  /** To rows from the north pole to the south pole, each from 0° E eastward. */
  function inOrder(v, g) {
    if (!g.flipX && !g.flipY && !g.byColumn && !g.zigzag && !g.shift) return v;
    const { nx, ny } = g, out = new Float32Array(v.length), inner = g.byColumn ? ny : nx;
    for (let k = 0; k < v.length; k++) {
      const o = Math.floor(k / inner), n = g.zigzag && o % 2 ? inner - 1 - k % inner : k % inner;
      const i = g.byColumn ? o : n, j = g.byColumn ? n : o;
      out[(g.flipY ? ny - 1 - j : j) * nx + ((g.flipX ? nx - 1 - i : i) + g.shift) % nx] = v[k];
    }
    return out;
  }
  /** The fields of one GRIB2 message: [{ discipline, category, parameter, surface, level, mean, run, valid (ms), nx, ny, step (°), values }]. Throws at whatever is not
   *  a whole message of a kind it knows. */
  function decode(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), n = b.length;
    if (n < 20 || b[0] !== 71 || b[1] !== 82 || b[2] !== 73 || b[3] !== 66) throw bad("no message begins here");
    if (b[7] !== 2) throw bad(`edition ${b[7]}`);
    const dv = new DataView(b.buffer, b.byteOffset, n), total = dv.getUint32(8) * 2 ** 32 + dv.getUint32(12), end = total - 4;
    if (total > n || total < 20) throw bad(`cut off: ${n} of ${total} bytes`);
    for (let i = 0; i < 4; i++) if (b[end + i] !== 55) throw bad("no end where the end should be");
    const out = [];
    let run = NaN, grid = null, product = null, packing = null, map = null, p = 16;
    while (p < end) {
      if (p + 5 > end) throw bad("a section that does not fit");
      const l = dv.getUint32(p), s = b[p + 4];
      if (l < 5 || p + l > end) throw bad("a section that does not fit");
      if (s === 1) {
        if (l < 21) throw bad("a short section 1");
        run = Date.UTC(dv.getUint16(p + 12), b[p + 14] - 1, b[p + 15], b[p + 16], b[p + 17], b[p + 18]);
      } else if (s === 3) { grid = readGrid(b, dv, p, l); product = packing = map = null; }
      else if (s === 4) { product = readProduct(b, dv, p, l); packing = null; }
      else if (s === 5) packing = readPacking(b, dv, p, l);
      else if (s === 6) {
        const how = l >= 6 ? b[p + 5] : -1;
        if (!grid) throw bad("sections out of order");
        if (how === 255) map = null;
        else if (how === 0) { if ((l - 6) * 8 < grid.count) throw bad("a short bitmap"); map = b.subarray(p + 6, p + l); }
        else if (how !== 254 || !map) throw bad(`bitmap ${how}`);
      } else if (s === 7) {
        if (!Number.isFinite(run) || !grid || !product || !packing) throw bad("sections out of order");
        let have = grid.count;
        if (map) { have = 0; for (let i = 0; i < grid.count; i++) have += (map[i >> 3] >> (7 - (i & 7))) & 1; }
        if (packing.n !== have) throw bad(`${packing.n} values for ${have} places`);
        let v = unpack(b, p, l, packing);
        if (map) { const all = new Float32Array(grid.count); for (let i = 0, j = 0; i < grid.count; i++) all[i] = (map[i >> 3] >> (7 - (i & 7))) & 1 ? v[j++] : NaN; v = all; }
        const { after, ...what } = product;
        out.push({ discipline: b[6], ...what, run, valid: run + after, nx: grid.nx, ny: grid.ny, step: grid.step, values: inOrder(v, grid) });
        product = packing = null;
      } else if (s !== 2) throw bad(`section ${s}`);
      p += l;
    }
    if (p !== end || !out.length) throw bad("no data");
    return out;
  }

  // ───────────────────────── what there is ─────────────────────────
  /** The heights of the wind and the temperature. km: about how high the pressure lies in the standard atmosphere. */
  const LEVELS = [
    { key: "surface", km: 0.01, wind: "10 m above ground", temp: "2 m above ground" },
    { key: "850", hPa: 850, km: 1.5, wind: "850 mb", temp: "850 mb" },
    { key: "700", hPa: 700, km: 3, wind: "700 mb", temp: "700 mb" },
    { key: "500", hPa: 500, km: 5.5, wind: "500 mb", temp: "500 mb" },
    { key: "250", hPa: 250, km: 10.5, wind: "250 mb", temp: "250 mb" },
  ];
  /** Every field by its name here: how the index calls it, what the file has to say it is ([category, parameter, surface, level]), its unit, and the values that can be. */
  const FIELDS = {};
  const field = (id, name, where, is, unit, lo, hi, more) => { FIELDS[id] = { id, name, where, is, unit, lo, hi, ...more }; };
  for (const L of LEVELS) {
    const w = L.hPa ? [100, L.hPa * 100] : [103, 10], t = L.hPa ? [100, L.hPa * 100] : [103, 2];
    field(`u@${L.key}`, "UGRD", L.wind, [2, 2, ...w], "m/s", -200, 200);
    field(`v@${L.key}`, "VGRD", L.wind, [2, 3, ...w], "m/s", -200, 200);
    field(`temp@${L.key}`, "TMP", L.temp, [0, 0, ...t], "K", 150, 350);
  }
  field("cloud", "TCDC", "entire atmosphere", [6, 1, 10, 0], "%", -0.5, 101);
  field("cloud-low", "LCDC", "low cloud layer", [6, 3, 214, 0], "%", -0.5, 101);
  field("cloud-middle", "MCDC", "middle cloud layer", [6, 4, 224, 0], "%", -0.5, 101);
  field("cloud-high", "HCDC", "high cloud layer", [6, 5, 234, 0], "%", -0.5, 101);
  field("pressure", "PRMSL", "mean sea level", [3, 1, 101, 0], "Pa", 80000, 115000);
  field("rain", "PRATE", "surface", [1, 7, 1, 0], "kg/m²/s", -1e-4, 0.2);
  /** What can be asked for, and the fields it needs. */
  const WANTS = { cloud: ["cloud"], "cloud-low": ["cloud-low"], "cloud-middle": ["cloud-middle"], "cloud-high": ["cloud-high"], pressure: ["pressure"], rain: ["rain"] };
  for (const L of LEVELS) { WANTS[`wind@${L.key}`] = [`u@${L.key}`, `v@${L.key}`]; WANTS[`temp@${L.key}`] = [`temp@${L.key}`]; }

  /** Whether a decoded field is the one asked for: its quantity, height, start and hour, and values that can be. Throws where it is not. */
  function fits(f, id, run, hour) {
    const F = FIELDS[id], [cat, par, surface, level] = F.is, says = (x) => miss("bad", `${id} of ${stamp(run)} + ${hour} h: ${x}`);
    if (f.discipline !== 0 || f.category !== cat || f.parameter !== par || f.surface !== surface || (level && Math.abs(f.level - level) > 1e-6) || f.mean) throw says("the file holds another quantity");
    if (f.run !== run || f.valid !== run + hour * HOUR) throw says(`the file holds another hour, ${Number.isFinite(f.valid) ? stamp(f.valid) : "?"}`);
    const v = f.values;
    for (let i = 0; i < v.length; i++) if (!(v[i] >= F.lo && v[i] <= F.hi) && v[i] === v[i]) throw says(`a value of ${v[i]} ${F.unit}`);
    return f;
  }

  // ───────────────────────── the model's hours ─────────────────────────
  const BUCKET = "https://noaa-gfs-bdp-pds.s3.amazonaws.com/";
  /** The first start in the bucket, and the first with a cloud cover of the hour itself: the files before it, of the model's version 15, hold only means over hours. */
  const FIRST = Date.UTC(2021, 0, 1), CLOUDS = Date.UTC(2021, 2, 22, 12);
  const REACH = 384, NEED = 96;   // hours ahead: what a run holds in the end, and what it has to hold before it counts as there (three days from now, ten hours after its start)
  const READY = 4 * HOUR;   // after its start: before that it is not looked for
  const stamp = (ms) => `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const floorTo = (ms, step) => Math.floor(ms / step) * step;
  /** A run's file for an hour ahead. Until 2021-03-22, 06 UTC, the files lay one folder higher. */
  function fileOf(run, hour, grid = "1p00") {
    const d = new Date(run), hh = two(d.getUTCHours());
    return `gfs.${d.getUTCFullYear()}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}/${hh}/${run >= CLOUDS ? "atmos/" : ""}gfs.t${hh}z.pgrb2.${grid}.f${String(hour).padStart(3, "0")}`;
  }
  /** The run and the hour ahead for a time on the three-hour grid: the latest start before it, so that a past time is as near as can be to what was measured. → { valid, run,
   *  hour }, and with `back` the same time from the run before. */
  function hourOf(valid, newest, back = 0) {
    const run = Math.min(floorTo(valid, CYCLE), newest) - back * CYCLE;
    return { valid, run, hour: Math.round((valid - run) / HOUR) };
  }
  /** The two hours of the model around a time, and how far the time is from the first to the second (0 to 1). One hour alone where the time is one of the model's.
   *  Throws a Miss "before" or "after" outside its reach, with the end it has: { edge }. step: how far apart the two hours are, three hours or a multiple of it. */
  function around(ms, newest, step = STEP) {
    if (!Number.isFinite(ms)) throw miss("bad", "no time");
    if (ms < FIRST) throw miss("before", `the model's hours begin here on ${stamp(FIRST)}`, { edge: FIRST });
    const a = floorTo(ms, step), end = newest + REACH * HOUR;
    if (ms > end) throw miss("after", `the forecast ends on ${stamp(end)}`, { edge: end });
    return a === ms ? { a: hourOf(a, newest), b: null, weight: 0 } : { a: hourOf(a, newest), b: hourOf(a + step, newest), weight: (ms - a) / step };
  }

  /** An index: one line a field, "585:34417015:d=2026123018:UGRD:10 m above ground:anl:". → [{ from, to (the first byte after it; null for the last), name, where, when }].
   *  run: the start it has to be of. */
  function readIndex(text, run) {
    const lines = text.split("\n").filter(Boolean), d = new Date(run), day = `d=${d.getUTCFullYear()}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}${two(d.getUTCHours())}`;
    if (!lines.length || lines.length > 5000) throw miss("bad", "an index without lines");
    const rows = lines.map((l) => {
      const c = l.split(":"), from = /^\d{1,11}$/.test(c[1]) ? +c[1] : NaN;
      if (c.length < 6 || !(from >= 0) || c[2] !== day) throw miss("bad", `not a line of the index of ${stamp(run)}: ${l.slice(0, 60)}`);
      return { from, to: null, name: c[3], where: c[4], when: c[5] };
    });
    let next = null;
    for (let i = rows.length - 1; i >= 0; i--) {      // (two fields in one message have one beginning)
      if (i < rows.length - 1 && rows[i + 1].from !== rows[i].from) { next = rows[i + 1].from; if (next < rows[i].from) throw miss("bad", "an index that goes backward"); }
      rows[i].to = next;
    }
    return rows;
  }
  /** The line of a field in a file's index, or null. "0-3 hour ave fcst" is another quantity and never taken for it. */
  function lineOf(rows, id, hour) {
    const F = FIELDS[id], when = hour ? `${hour} hour fcst` : "anl";
    return rows.find(r => r.name === F.name && r.where === F.where && r.when === when) || null;
  }
  /** The bytes to ask for: fields that lie close to each other in the file in one request, with what is between them. (At three requests a second one more takes longer than 80 kB
   *  do; the low, middle and high clouds lie 60 to 71 kB apart.) parts: [{ id, from, to }] → [{ from, to, parts }]. */
  function ranges(parts, gap = 8e4) {
    const out = [];
    for (const p of [...parts].sort((x, y) => x.from - y.from)) {
      const last = out[out.length - 1];
      if (last && p.from - last.to <= gap) { last.to = Math.max(last.to, p.to); last.parts.push(p); } else out.push({ from: p.from, to: p.to, parts: [p] });
    }
    return out;
  }
  /** Whether a run's hour is in the bucket, from its list of the names that begin like that file's: both the data and the index, with sizes that can be. */
  function listed(xml, path) {
    if (!/<ListBucketResult[\s>]/.test(xml)) throw miss("bad", "not a list of the bucket");
    const size = (key) => { const at = xml.indexOf(`<Key>${key}</Key>`), m = at >= 0 && /<Size>(\d+)<\/Size>/.exec(xml.slice(at, at + 900)); return m ? +m[1] : 0; };
    return size(path) > 1e6 && size(`${path}.idx`) > 1000;
  }

  // ───────────────────────── reading a grid ─────────────────────────
  /** The value of a grid at a place, from the four points around it. */
  function at(values, nx, ny, lat, lon) {
    const step = 180 / (ny - 1), y = clamp((90 - lat) / step, 0, ny - 1), x = (((lon % 360) + 360) % 360) / step;
    const j = Math.min(ny - 2, Math.floor(y)), i = Math.floor(x) % nx, k = (i + 1) % nx, fy = y - j, fx = x - Math.floor(x);
    const top = values[j * nx + i] * (1 - fx) + values[j * nx + k] * fx, low = values[(j + 1) * nx + i] * (1 - fx) + values[(j + 1) * nx + k] * fx;
    return top * (1 - fy) + low * fy;
  }
  /** a + (b − a)·w for every value of two grids. */
  function blend(a, b, w, out) {
    const o = out || new Float32Array(a.length);
    if (!b || w === 0) { o.set(a); return o; }
    for (let i = 0; i < o.length; i++) o[i] = a[i] + (b[i] - a[i]) * w;
    return o;
  }
  /** Speed [m/s] and direction of a wind. from: where it comes from, as weather reports have it, clockwise from north [°]; toward: where it goes. */
  function windOf(u, v) {
    const deg = (y, x) => ((Math.atan2(y, x) / DEG) % 360 + 360) % 360;
    return { speed: Math.hypot(u, v), from: deg(-u, -v), toward: deg(u, v) };
  }
  const POINTS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  const pointOf = (deg) => POINTS[Math.round(deg / 22.5) % 16];

  // ───────────────────────── asking ─────────────────────────
  /** One gate for every request of this file: at most 3 in flight and one every 340 ms. Nothing is asked twice by itself. A server that refuses (403, 429, 503) is
   *  left alone for five minutes, then ten, then twenty, and longer where it names a later time (Retry-After, js/now-rules.js). One that fails twice in a row in another way rests for one minute, then two, four, eight. A missing file (404) is an answer.
   *  A request is given up when nothing comes for 12 s, or after 40 s in all. o: { fetch, now() }. */
  function Gate(o = {}) {
    const { retryAfter, restLeft } = root.NowRules || require("./now-rules.js");          // (not read by the worker, which asks for nothing)
    const now = o.now || (() => Date.now()), ask = o.fetch || ((u, i) => root.fetch(u, i)), most = 3, gap = o.gap ?? 340, quiet = o.quiet || 12e3, whole = o.whole || 40e3;
    let flying = 0, last = -1e15, timer = 0;
    const line = [], hosts = new Map(), stats = { asked: 0, bytes: 0, failed: 0, most: 0, urls: [] };
    const host = (url) => { const h = new URL(url).host; if (!hosts.has(h)) hosts.set(h, { until: 0, fails: 0, refused: 0, no: false }); return hosts.get(h); };
    const left = (h) => restLeft(h.until, now()), alone = (h) => miss("rest", "the server is left alone for now", { until: h.until, refused: h.no });      // (no: it rests because it refused)
    function pump() {
      clearTimeout(timer); timer = 0;
      while (line.length && flying < most) {
        const since = Date.now() - last;                               // (a clock set back does not stop the line)
        if (since >= 0 && since < gap) { timer = setTimeout(pump, gap - since); return; }
        last = Date.now(); flying++; stats.most = Math.max(stats.most, flying); line.shift()();
      }
    }
    /** The body, at most `cap` bytes of it. range: [from, to], the last byte included. */
    async function get(url, { cap, range, signal, type } = {}) {
      const h = host(url);
      if (signal && signal.aborted) throw stopped();
      if (left(h)) throw alone(h);
      await new Promise((go, no) => {
        const me = () => { if (signal) signal.removeEventListener("abort", off); go(); }, off = () => { const i = line.indexOf(me); if (i >= 0) { line.splice(i, 1); no(stopped()); } };
        if (signal) signal.addEventListener("abort", off, { once: true });
        line.push(me); pump();
      });
      const ac = new AbortController(), cancel = () => ac.abort(), started = Date.now();
      let late = false, clock = 0;
      const wait = () => { clearTimeout(clock); clock = setTimeout(() => { late = true; ac.abort(); }, Math.max(0, Math.min(quiet, started + whole - Date.now()))); };
      if (signal) { signal.addEventListener("abort", cancel, { once: true }); if (signal.aborted) ac.abort(); }
      try {
        if (left(h)) throw alone(h);                                       // (refused while this one stood in line)
        stats.asked++; stats.urls.push(range ? `${url} ${range[0]}-${range[1]}` : url); if (stats.urls.length > 60) stats.urls.shift();
        wait();
        const r = await ask(url, { signal: ac.signal, credentials: "omit", referrerPolicy: "no-referrer", ...(range ? { headers: { Range: `bytes=${range[0]}-${range[1]}` } } : {}) });
        if (r.status === 404) { ac.abort(); h.fails = h.refused = 0; throw miss("none", "no such file"); }
        if ([401, 403, 429, 503].includes(r.status)) throw miss("refused", `HTTP ${r.status}`, { named: retryAfter(r.headers, now()) });
        if (!r.ok) throw miss("offline", `HTTP ${r.status}`);
        if (range && r.status !== 206) throw miss("bad", "the whole file instead of a part of it");           // (45 MB: not read)
        const kind = (r.headers && r.headers.get("content-type")) || "";
        if (type && !kind.startsWith(type)) throw miss("bad", `${kind || "nothing"} instead of ${type}`);
        const parts = [], rd = r.body.getReader();
        let n = 0;
        for (;;) {
          wait();
          const { done, value } = await rd.read();
          if (done) break;
          n += value.length; stats.bytes += value.length;
          if (n > cap) throw miss("bad", "longer than it can be");
          parts.push(value);
        }
        const out = new Uint8Array(n);
        let p = 0; for (const x of parts) { out.set(x, p); p += x.length; }
        h.fails = h.refused = 0;
        return out;
      } catch (e) {
        if (signal && signal.aborted) throw stopped();
        const m = e.why ? e : late ? miss("slow", "no answer in time") : miss("offline", "no connection to the server");
        if (m.why === "rest" || m.why === "none") throw m;
        stats.failed++;
        const had = left(h);                                               // (those that were on their way with it count once; a later time that one of them names holds)
        if (m.why === "refused") { h.until = m.until = now() + Math.max(had, had && h.no ? 0 : 5 * MIN * 2 ** Math.min(2, h.refused++), m.named); h.no = true; }
        else if (!had && ++h.fails >= 2) { h.until = now() + MIN * 2 ** Math.min(3, h.fails - 2); h.no = false; }
        throw m;
      } finally { clearTimeout(clock); if (signal) signal.removeEventListener("abort", cancel); ac.abort(); flying--; pump(); }
    }
    return { get, stats, resting: (url) => left(host(url)) };
  }

  /** The last things used, at most `most` bytes of them. */
  function Shelf(most) {
    const m = new Map(); let n = 0;
    return {
      get(k) { const e = m.get(k); if (!e) return undefined; m.delete(k); m.set(k, e); return e.v; },
      set(k, v, size) { const old = m.get(k); if (old) { n -= old.size; m.delete(k); } m.set(k, { v, size }); n += size; for (const [q, e] of m) { if (n <= most || q === k) break; m.delete(q); n -= e.size; } },
      delete(k) { const e = m.get(k); if (e) { n -= e.size; m.delete(k); } },
      get bytes() { return n; }, get size() { return m.size; },
    };
  }
  /** Fields as they came, kept in this browser for three days, the last 90 of them (6 MB). A file of the bucket never changes. */
  const Kept = {
    NAME: "helios-weather-v1", LAST: 90, puts: 0,
    open() { return root.caches && root.caches.open ? root.caches.open(this.NAME).catch(() => null) : Promise.resolve(null); },
    key: (path, id) => `weather/v1/${encodeURIComponent(path)}/${encodeURIComponent(id)}`,
    async get(path, id) {
      try { const c = await this.open(), r = c && await c.match(this.key(path, id)); return r && Date.now() - +r.headers.get("x-kept") < 3 * DAY ? new Uint8Array(await r.arrayBuffer()) : null; } catch (e) { return null; }
    },
    async put(path, id, bytes) {
      try {
        const c = await this.open(); if (!c) return;
        await c.put(this.key(path, id), new root.Response(bytes, { headers: { "x-kept": String(Date.now()) } }));
        if (this.puts++ % 20 === 0) {                                      // (the browser lists them in the order they were put in)
          const all = await c.keys(), old = [];
          for (const q of all) { const r = await c.match(q); if (!r || Date.now() - +r.headers.get("x-kept") > 3 * DAY) old.push(q); }
          for (const q of [...old, ...all.filter(q => !old.includes(q)).slice(0, -this.LAST)]) await c.delete(q);
        }
      } catch (e) { /* this visit only */ }
    },
    async drop(path, id) { try { const c = await this.open(); if (c) await c.delete(this.key(path, id)); } catch (e) { /* not there */ } },
  };

  /** Decodes in a worker of this same file; here, in a few milliseconds, where there is none. */
  function Decoder(url) {
    let w = null, jobs = new Map(), id = 0;
    const here = (j) => { try { j.ok(decodeFor(j.bytes, j.id, j.run, j.hour)); } catch (e) { j.no(e); } };
    function start() {
      const from = url !== undefined ? url : typeof document !== "undefined" && (document.querySelector('script[src*="js/weather-data.js"]') || {}).src;
      try { w = from && typeof Worker === "function" ? new Worker(from) : false; } catch (e) { w = false; }
      if (!w) return;
      w.onmessage = ({ data }) => { const j = jobs.get(data.job); if (!j) return; jobs.delete(data.job); if (data.error) j.no(miss("bad", data.error)); else j.ok(data.field); };
      w.onerror = () => { const left = [...jobs.values()]; jobs = new Map(); w = false; left.forEach(here); };
    }
    return (bytes, fid, run, hour) => new Promise((ok, no) => {
      const j = { bytes, id: fid, run, hour, ok, no };
      if (w === null) start();
      if (!w) { here(j); return; }
      jobs.set(++id, j); w.postMessage({ job: id, bytes, id: fid, run, hour });       // (a copy: the bytes stay here for the store)
    });
  }
  /** The field `id` out of the bytes of its message. */
  function decodeFor(bytes, id, run, hour) {
    const all = decode(bytes), [cat, par] = FIELDS[id].is, f = all.find(x => x.category === cat && x.parameter === par) || all[0];
    return fits(f, id, run, hour);
  }

  // ───────────────────────── the picture from the satellites ─────────────────────────
  const NOWCOAST = "https://nowcoast.noaa.gov/geoserver/satellite/", LAYER = "global_longwave_imagery_mosaic", BOX = { west: -180, south: -72, east: 180, north: 72 };
  /** The hours the service has, from its own description. Asked for another hour, it sends the nearest one or an empty picture and does not say so where a page
   *  could read it: so only hours of this list are asked for. */
  function pictureHours(xml) {
    const m = /<Dimension[^>]*name="time"[^>]*>([^<]*)<\/Dimension>/.exec(xml);
    if (!m) throw miss("bad", "no hours in the description");
    return m[1].split(",").map(s => Date.parse(s.trim())).filter(Number.isFinite).sort((a, b) => a - b);
  }
  const pictureUrl = (ms, width) => `${NOWCOAST}wms?service=WMS&version=1.3.0&request=GetMap&layers=${LAYER}&styles=&crs=CRS:84&bbox=${BOX.west},${BOX.south},${BOX.east},${BOX.north}&width=${width}&height=${Math.round(width * 0.4)}&format=image/jpeg&bgcolor=0x000000&time=${new Date(ms).toISOString()}`;
  /** The gray of clear sky over ground of 0 °C in a picture. The colder the ground, the brighter, by SLOPE a kelvin: snow at −20 °C is as bright as high clouds are over warm
   *  sea, and in the picture alone the two cannot be told apart. The slope was −2.42 and −2.28 in the pictures of 2026-12-30, 23 and 20 UTC, but the level moved by 13 of 255 between
   *  them. So the level is read from the picture itself: the median over the places where the model has less than 5% cloud (3,000 to 4,000 of them, ±10). */
  const SLOPE = -2.35, LEVEL = 104;
  function clearLevel(rgba, width, height, temp, cloud) {
    if (!cloud || cloud.values.length !== temp.values.length) return LEVEL;
    const { values, nx, ny } = temp, step = 180 / (ny - 1), all = [];
    for (let j = 0; j < ny; j++) {
      const lat = 90 - j * step; if (lat > BOX.north - 2 || lat < -50) continue;
      const y = Math.floor((BOX.north - lat) / (BOX.north - BOX.south) * height);
      for (let i = 0; i < nx; i++) {
        if (!(cloud.values[j * nx + i] < 5)) continue;
        const x = Math.floor((((i * step + 180) % 360) / 360) * width);
        all.push(rgba[4 * (y * width + x)] - SLOPE * (values[j * nx + i] - 273.15));
      }
    }
    return all.length < 200 ? LEVEL : clamp(all.sort((a, b) => a - b)[all.length >> 1], 60, 150);
  }
  /** How much cloud a point of the picture shows, 0 to 255: how much brighter it is than clear sky over the ground there, nothing up to `low` and all from `high` on.
   *  rgba: the picture's pixels, its rows from 72° N to 72° S and its columns from 180° W; temp, cloud: { values, nx, ny } of "temp@surface" and "cloud" for its hour, from the
   *  model. Low clouds are about as warm as the ground and are often not seen: where this is 0 the sky need not be clear, and it says nothing about a camera or a town.
   *  Beyond the satellites' sight near Antarctica the picture is plain white: 0 there. → Uint8ClampedArray, one a pixel. */
  function cloudOf(rgba, width, height, temp, cloud, { low = 15, high = 105 } = {}) {
    const level = clearLevel(rgba, width, height, temp, cloud);
    const out = new Uint8ClampedArray(width * height), { values, nx, ny } = temp, per = (BOX.north - BOX.south) / height, step = 180 / (ny - 1);
    const i0 = new Int32Array(width), i1 = new Int32Array(width), fx = new Float32Array(width), edge = new Int32Array(width).fill(height);
    for (let x = 0; x < width; x++) { const c = (((BOX.west + (x + 0.5) * 360 / width) + 360) % 360) / step, i = Math.floor(c); i0[x] = i % nx; i1[x] = (i + 1) % nx; fx[x] = c - i; }
    for (let y = 0; y < height; y++) {
      const r = (90 - BOX.north + (y + 0.5) * per) / step, j = Math.min(ny - 2, Math.floor(r)), fy = r - j, a = j * nx, b = a + nx;
      for (let x = 0; x < width; x++) {
        const t = values[a + i0[x]] * (1 - fx[x]) + values[a + i1[x]] * fx[x], u = values[b + i0[x]] * (1 - fx[x]) + values[b + i1[x]] * fx[x], k = y * width + x;
        out[k] = 255 * (rgba[4 * k] - clamp(level + SLOPE * (t + (u - t) * fy - 273.15), 0, 235) - low) / (high - low);
      }
    }
    // the white: from the lower edge up, column by column, not farther than 50° S, and the bright rim above it (the edge of the satellite's sight), at most 4° more
    const far = Math.floor((BOX.north + 50) / per), rim = Math.round(4 / per), gray = (x, y) => rgba[4 * (y * width + x)];
    for (let x = 0; x < width; x++) {
      while (edge[x] > far && gray(x, edge[x] - 1) >= 235) edge[x]--;
      if (edge[x] < height) for (let k = 0; k < rim && edge[x] > far && gray(x, edge[x] - 1) >= 175; k++) edge[x]--;
    }
    for (let x = 0; x < width; x++) { let e = height; for (let q = -3; q <= 3; q++) e = Math.min(e, edge[(x + q + width) % width]); if (e < height) for (let y = Math.max(0, e - 3); y < height; y++) out[y * width + x] = 0; }
    return out;
  }

  // ───────────────────────── the page's side ─────────────────────────
  /** o: { fetch, now(), worker: the worker's address (its script's by itself; null for none), store: Kept or null, gap }.
   *  → { newest(signal), load(ms, want, { signal, grid }), picture(ms, { width, signal }), stats, resting(): ms until each server is asked again, kept(): what is in memory }. */
  function create(o = {}) {
    const now = o.now || (() => Date.now()), gate = Gate({ fetch: o.fetch, now, gap: o.gap, quiet: o.quiet, whole: o.whole }), store = o.store === undefined ? Kept : o.store;
    const decodeIn = Decoder(o.worker), fields = Shelf(o.keep || 24e6), indexes = Shelf(24), gone = new Map(), flights = new Map();
    const text = (b) => new TextDecoder().decode(b);
    let known = { run: NaN, asked: -1e15 }, hours = { list: [], asked: -1e15 }, shown = null;

    /** One flight for all who want the same thing. It is broken off when none of them does any longer. */
    function share(key, signal, go) {
      if (signal && signal.aborted) return Promise.reject(stopped());
      let f = flights.get(key);
      if (!f) { const ac = new AbortController(); f = { ac, n: 0, p: null }; flights.set(key, f); f.p = go(ac.signal).finally(() => { if (flights.get(key) === f) flights.delete(key); }); f.p.catch(() => {}); }
      f.n++;
      return new Promise((ok, no) => {
        let over = false;
        const end = (then) => (x) => { if (over) return; over = true; f.n--; if (signal) signal.removeEventListener("abort", off); then(x); };
        const off = () => { end(no)(stopped()); if (!f.n) { if (flights.get(key) === f) flights.delete(key); f.ac.abort(); } };
        if (signal) signal.addEventListener("abort", off, { once: true });
        f.p.then(end(ok), end(no));
      });
    }

    /** The start of the newest run that is there up to NEED hours ahead [ms]. The bucket is asked for a list of two names, which is an answer also where they are missing. It is
     *  asked again when the next run is due, and then every ten minutes. */
    function newest(signal) {
      const t = now(), due = floorTo(t - READY, CYCLE);
      if (Number.isFinite(known.run) && (known.run >= due || t - known.asked < 10 * MIN)) return Promise.resolve(known.run);
      return share("newest", signal, async (sig) => {
        try {
          for (let k = 0; k < 5; k++) {
            const run = due - k * CYCLE;
            if (run === known.run) break;                                // (none newer than the one it had)
            const path = fileOf(run, NEED), xml = text(await gate.get(`${BUCKET}?list-type=2&max-keys=2&prefix=${path}`, { cap: 1e4, signal: sig }));
            if (listed(xml, path)) { known = { run, asked: now() }; return run; }
          }
        } catch (e) { if (sig.aborted || !Number.isFinite(known.run)) throw e; }     // (the run it knows of is still there)
        known.asked = now();
        if (Number.isFinite(known.run)) return known.run;
        throw miss("none", "no run of the last day is there");
      });
    }

    const index = (run, hour, grid, signal) => {
      const path = fileOf(run, hour, grid), had = indexes.get(path);
      if (had) return Promise.resolve(had);
      return share(`idx ${path}`, signal, async (sig) => { const rows = readIndex(text(await gate.get(`${BUCKET}${path}.idx`, { cap: 4e5, signal: sig })), run); indexes.set(path, rows, 1); return rows; });
    };
    /** Bytes of a file for some fields, in as few requests as they lie together. → Map(id → its message). */
    async function bytesOf(run, hour, grid, ids, signal) {
      const path = fileOf(run, hour, grid), rows = await index(run, hour, grid, signal), cap = grid === "1p00" ? 4e5 : 3e6, parts = [], out = new Map();
      for (const id of ids) {
        const r = lineOf(rows, id, hour);
        if (!r) { out.set(id, miss("absent", `${id} is not in the file of ${stamp(run)} + ${hour} h`)); continue; }
        const to = r.to === null ? r.from + cap : r.to;
        if (!(to > r.from + 100 && to - r.from <= cap)) { out.set(id, miss("bad", `a field of ${to - r.from} bytes`)); continue; }
        parts.push({ id, from: r.from, to, open: r.to === null });
      }
      await Promise.all(ranges(parts).map(async (g) => {
        try {
          const b = await gate.get(BUCKET + path, { range: [g.from, g.to - 1], cap: g.to - g.from, signal });
          for (const p of g.parts) {
            if (!p.open && g.from + b.length < p.to) out.set(p.id, miss("bad", `${b.length} bytes instead of ${g.to - g.from}`)); else out.set(p.id, b.slice(p.from - g.from, p.to - g.from));
          }
        } catch (e) { for (const p of g.parts) out.set(p.id, e); }
      }));
      return out;
    }
    /** The fields of one hour of one run: Map(id → { values, nx, ny, step } or the reason why not). */
    async function hourFields(run, hour, grid, ids, signal) {
      const path = fileOf(run, hour, grid), out = new Map(), want = [];
      const keep = (id, f) => { const v = { values: f.values, nx: f.nx, ny: f.ny, step: f.step }; fields.set(`${path} ${id}`, v, f.values.byteLength); out.set(id, v); };
      for (const id of ids) { const had = fields.get(`${path} ${id}`); if (had) out.set(id, had); else want.push(id); }
      const lasting = store && grid === "1p00" ? store : null;            // (a field of the 0.25° grid is 0.9 MB)
      if (lasting) for (const id of [...want]) {
        const b = await lasting.get(path, id);
        if (b) try { keep(id, await decodeIn(b, id, run, hour)); want.splice(want.indexOf(id), 1); } catch (e) { lasting.drop(path, id); }
      }
      if (signal && signal.aborted) throw stopped();
      if (!want.length) return out;
      if (gone.has(path)) { if (now() < gone.get(path)) { for (const id of want) out.set(id, miss("none", "no such file")); return out; } gone.delete(path); }
      try {
        const got = await bytesOf(run, hour, grid, want, signal);
        await Promise.all([...got].map(async ([id, b]) => {
          if (b instanceof Error) { out.set(id, b); return; }
          try { keep(id, await decodeIn(b, id, run, hour)); if (lasting) lasting.put(path, id, b); } catch (e) { out.set(id, e); }
        }));
      } catch (e) { if (e.why === "none") gone.set(path, now() + 10 * MIN); for (const id of want) if (!out.has(id)) out.set(id, e); }
      return out;
    }
    /** One of the model's hours, and where its file is missing the same time from the run before. */
    async function hourly(h, newestRun, grid, ids, signal) {
      const first = await share(`${fileOf(h.run, h.hour, grid)} ${ids.join()}`, signal, (sig) => hourFields(h.run, h.hour, grid, ids, sig));
      if (![...first.values()].some(v => v.why === "none") || h.run - CYCLE < FIRST) return { ...h, got: first };
      const g = hourOf(h.valid, newestRun, 1);
      if (g.hour > REACH) return { ...h, got: first };
      return { ...g, got: await share(`${fileOf(g.run, g.hour, grid)} ${ids.join()}`, signal, (sig) => hourFields(g.run, g.hour, grid, ids, sig)) };
    }

    /** The weather of a moment. want: names of WANTS, such as ["wind@250", "cloud"]. apart: between which hours of the model, around().
     *  → { ms, hours: the model's hours around it, [{ valid, run, hour }] (one or two), weight: from the first to the second, 0 to 1, run: the later start of the two,
     *      forecast: whether an hour of it lies after the newest start, nx, ny, step (°), grid,
     *      has(want), missing: { want: the reason }, pair(id) → [first, second or null], values(id) → the grid of the moment (made once), at(lat, lon) → what is known there }.
     *  Throws where nothing of it is there. */
    async function load(ms, want, { signal, grid = "1p00", apart = STEP } = {}) {
      const list = [...new Set([].concat(want))], ids = [...new Set(list.flatMap(w => { if (!WANTS[w]) throw miss("bad", `no field is called ${w}`); return WANTS[w]; }))].sort();
      if (grid !== "1p00" && grid !== "0p25") throw miss("bad", `no grid is called ${grid}`);
      if (!Number.isFinite(ms)) throw miss("bad", "no time");
      if (ms < FIRST) around(ms, FIRST);                                 // (says so without asking the server)
      const past = now() - ms > 36 * HOUR, last = past ? floorTo(now() - 30 * HOUR, CYCLE) : await newest(signal), A = around(ms, last, apart), missing = {};   // (for a day that is over the newest run does not matter)
      const early = ms < CLOUDS && ids.filter(id => id.startsWith("cloud")), rest = early ? ids.filter(id => !early.includes(id)) : ids;
      const hs = rest.length ? await Promise.all([A.a, A.b].filter(Boolean).map(h => hourly(h, last, grid, rest, signal))) : [];
      const why = (id) => (early && early.includes(id) ? miss("before", `cloud cover begins on ${stamp(CLOUDS)}`, { edge: CLOUDS }) : (hs.map(h => h.got.get(id)).find(v => v instanceof Error)) || null);
      for (const w of list) { const e = WANTS[w].map(why).find(Boolean); if (e) missing[w] = e; }
      const have = list.filter(w => !missing[w]);
      if (!have.length) throw missing[list[0]];
      const one = hs[0].got.get(WANTS[have[0]][0]), { nx, ny, step } = one, made = new Map();
      if (hs.some(h => [...h.got.values()].some(v => v.values && v.values.length !== nx * ny))) throw miss("bad", "grids of two sizes");
      const pair = (id) => (hs[0].got.has(id) && !why(id) ? [hs[0].got.get(id).values, hs[1] ? hs[1].got.get(id).values : null] : null);
      const values = (id) => { if (!made.has(id)) { const p = pair(id); made.set(id, p && (p[1] ? blend(p[0], p[1], A.weight) : p[0])); } return made.get(id); };
      return {
        ms, hours: hs.map(({ valid, run, hour }) => ({ valid, run, hour })), weight: A.weight, run: Math.max(...hs.map(h => h.run)), forecast: hs.some(h => h.valid > last),
        nx, ny, step, grid, has: (w) => have.includes(w), missing, pair, values,
        /** At a place: { "wind@250": { u, v, speed, from, toward }, "temp@surface": K, cloud: %, pressure: Pa, rain: kg/m²/s } for what is there. */
        at(lat, lon) {
          const o1 = {}, q = (id) => at(values(id), nx, ny, lat, lon);
          for (const w of have) { const f = WANTS[w]; if (f.length === 2) { const u = q(f[0]), v = q(f[1]); o1[w] = { u, v, ...windOf(u, v) }; } else o1[w] = q(f[0]); }
          return o1;
        },
      };
    }

    /** The satellites' picture for a moment: the latest hour the service has that is not after it, at most two and a half hours older. → { blob (JPEG), valid, west, south, east, north,
     *  width, height }. Throws a Miss "before" where the service no longer has that hour, "after" where it does not have it yet. */
    async function picture(ms, { width = 1800, signal } = {}) {
      const t = now(), w = clamp(Math.round(width / 10) * 10, 360, 3600);
      if (ms < t - 12 * HOUR) throw miss("before", "the picture's service holds its last hours only", { edge: hours.list[0] });
      if (ms > t + HOUR) throw miss("after", "a picture shows no coming hour", { edge: hours.list[hours.list.length - 1] });
      const last = hours.list[hours.list.length - 1];
      if (!hours.list.length || (t - last > 100 * MIN && t - hours.asked > 10 * MIN)) {
        await share("picture hours", signal, async (sig) => { hours = { list: pictureHours(text(await gate.get(`${NOWCOAST}${LAYER}/wms?service=WMS&version=1.3.0&request=GetCapabilities`, { cap: 2e5, signal: sig }))), asked: now() }; });
      }
      const valid = hours.list.filter(h => h <= ms).pop();
      if (valid === undefined) throw miss("before", "the picture's service holds its last hours only", { edge: hours.list[0] });
      if (ms - valid > 150 * MIN) throw miss("after", `the last picture is of ${stamp(valid)}`, { edge: valid });
      if (shown && shown.valid === valid && shown.width === w) return shown;
      return share(`picture ${valid} ${w}`, signal, async (sig) => {
        const b = await gate.get(pictureUrl(valid, w), { cap: 4e6, type: "image/jpeg", signal: sig });
        if (b.length < 2000 || b[0] !== 0xff || b[1] !== 0xd8) throw miss("bad", "no picture");
        return (shown = { blob: new root.Blob([b], { type: "image/jpeg" }), bytes: b.length, valid, ...BOX, width: w, height: Math.round(w * 0.4) });
      });
    }

    return { newest, load, picture, stats: gate.stats, resting: () => ({ model: gate.resting(BUCKET), picture: gate.resting(NOWCOAST) }), kept: () => ({ fields: fields.size, bytes: fields.bytes }) };
  }

  /** Names, terms and thanks, for "About the data". */
  const SOURCES = {
    model: { name: "Global Forecast System (GFS)", by: "NOAA / National Centers for Environmental Prediction", from: "NOAA Open Data Dissemination, noaa-gfs-bdp-pds", url: "https://registry.opendata.aws/noaa-gfs-bdp-pds/",
             terms: "Open to the public, to be used as desired. NOAA asks to be named. It does not endorse this page, and what is drawn here is made from its data.", credit: "Weather model: NOAA/NCEP GFS" },
    picture: { name: "Global Mosaic of Geostationary Satellite Imagery (GMGSI), infrared", by: "NOAA/NESDIS, from GOES-18, GOES-19, Himawari-9 (JMA), Meteosat-9 and Meteosat-10 (EUMETSAT)", from: "NOAA nowCOAST", url: "https://registry.opendata.aws/noaa-gmgsi/",
               terms: "Open to the public, to be used as desired. NOAA asks to be named. The map service states no fees and no limits of access.", credit: "Satellite picture: NOAA/NESDIS GMGSI by nowCOAST" },
  };

  const api = {
    create, LEVELS, FIELDS, WANTS, SOURCES, FIRST, CLOUDS, REACH, NEED, READY, BUCKET, NOWCOAST, BOX,
    at, blend, windOf, pointOf, clearLevel, cloudOf, around, hourOf, fileOf, stamp,
    decode, decodeFor, readIndex, lineOf, ranges, listed, pictureHours, pictureUrl, Gate, Shelf, Kept, miss,
  };
  root.WeatherData = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  // the worker: { job, bytes, id, run, hour } → { job, field } | { job, error }
  if (typeof importScripts === "function" && typeof window === "undefined") {
    root.onmessage = ({ data: { job, bytes, id, run, hour } }) => {
      try { const field = decodeFor(bytes, id, run, hour); root.postMessage({ job, field }, [field.values.buffer]); } catch (e) { root.postMessage({ job, error: String(e.message || e).slice(0, 300) }); }
    };
  }
})(typeof self !== "undefined" ? self : globalThis);

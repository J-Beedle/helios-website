/* Helios Live: the all-sky camera mosaic, as Helios makes it. A port of SkyMosaic.swift and LunarSky.swift, and of the
 * pure parsing in UCalgaryRawFrameClient.swift (MMSTrackerCore). The method and the reasons for it are in the app's
 * docs/AURORA.md, "Mosaic, round 5" through "Review of layout, mosaic, data and speed (2026-12-12)". Arithmetic only:
 * no page, no fetching, no DOM. tools/skymosaic_check.js runs the Swift tests' cases in Node.
 *
 * The method is UCalgary's (PyAuroraX `tools.mosaic`, PyUCalgarySRS; Apache-2.0, "Copyright 2024 University of
 * Calgary"), re-implemented, not copied:
 * - Every frame pixel is placed by its skymap corners at the emission altitude: 110 km for white light and RGB, 230 km
 *   for REGO's 630.0 nm red line.
 * - Where cameras overlap, the pixel seen at the highest elevation wins.
 * - Sky below 5° elevation (10° for REGO) is not drawn.
 * Helios departs from UCalgary in a few places:
 * - A per-screen-pixel lookup replaces per-pixel polygons.
 * - The dark level is the median of the four corner boxes, not the top-left box alone.
 * - One asinh stretch is used for every camera.
 * - Seams are blended.
 * - Montage-only networks are drawn as a lower layer.
 * - Cloudy and moonlit cameras are drawn under their clear neighbors.
 *
 * Conventions:
 * - Earth-fixed unit vectors are plain [x, y, z] arrays: x toward Greenwich on the equator, y toward 90° E, z north.
 * - Times are milliseconds UTC (a Date is accepted too).
 * - Networks are the app's raw values: "themis", "rego", "trexRGB", "smile".
 * - Conditions: 0 clear, 1 moonlit, 2 cloudy (the names are accepted too).
 * - Palettes: 0 gray, 1 heat, 2 color (the names are accepted too).
 * - Images carry RGBA as a Float32Array. A gray or heat camera keeps its value in r; a color camera uses r, g, b.
 *   a = 1 where a pixel is drawn.
 *
 * One addition the app does not have: `decodeSkymap` reads a skymap reduced to a corner grid at stride s (the
 * website's file format, documented there), and `lookup` builds a camera's table from it after `upsampleSkymap`
 * brings it back to full resolution.
 */
(function (root) {
  "use strict";

  // ───────────────────────── constants and small helpers ─────────────────────────
  /** Constants.earthRadius_km: the IGRF reference radius [km]. */
  const R_E = 6371.2;
  /** Constants.au_km: the IAU 2012 astronomical unit [km]. */
  const AU_KM = 1.495978707e8;
  const DEG = Math.PI / 180;
  const NETWORKS = ["themis", "rego", "trexRGB", "smile"];
  const Palette = Object.freeze({ gray: 0, heat: 1, color: 2 });
  /** saturated (2026-12-18) is measured: more than SATURATED_SHARE of the camera's sky is at its picture's white
   *  (IOWA's moonlit overcast, 2026-12-18 06:14 UT). Such a tile holds no structure: it is drawn dim, in gray
   *  (SATURATED_LEVEL), under every other camera, and named in the legend. Before, it drew as a white disc. */
  const Condition = Object.freeze({ clear: 0, moonlit: 1, cloudy: 2, saturated: 3 });
  /** SkyMosaic.saturatedShare (SkyImageFrame.brightSkyShare: no aurora frame comes near it, at most 18 % in ATHA's
   *  Kp 6 breakup of 2015-10-07), SkyImageFrame.saturatedGray, and SkyMosaic.saturatedLevel. */
  const SATURATED_SHARE = 0.30, SATURATED_GRAY = 250, SATURATED_LEVEL = 0.30;
  /** SkyMosaic.brightSkyQuartile and brightSkyLevel. A tile is a bright sky when the lower quartile of its sky is at
   *  or above 70 of 255: lit all over, as haze or cloud is under the Moon or a town (IOWA, 2026-12-18 06:14 UT: 80, an
   *  overcast GILL 136; the brightest auroral sky found, GILL in the storm of 2024-05-11, 52). It keeps its colors and
   *  is drawn dim, its median at 0.15, under every other camera (the saturated layer). */
  const BRIGHT_SKY_QUARTILE = 70, BRIGHT_SKY_LEVEL = 0.15;
  /** SkyMosaic.tileSky: a montage tile's sky above 15°, by its brightest channel (0–255): the lower quartile and the median,
   *  and the share at or above SATURATED_GRAY, which goes by green in a color tile (a full Moon takes a clear sky's blue to
   *  white over 40 % of it: RABB, 2022-12-08 07:30 UT; until 2026-12-21 that was called saturated), with isSaturated, isBright and
   *  dimmedScale (the top of the scale that draws a bright sky's median at BRIGHT_SKY_LEVEL). `image` is the tile as montageImage made it (a = 1 where
   *  drawn). null with fewer than 64 sky pixels. */
  function tileSky(image, lookup, color) {
    const w = image.width, h = image.height, W = lookup.frameWidth, H = lookup.frameHeight, px = image.rgba;
    if (!(w > 0 && h > 0) || px.length !== 4 * w * h || lookup.frameElevation.length !== W * H) return null;
    const bins = new Uint32Array(256);
    let sky = 0, full = 0;
    for (let r = 0; r < h; r++) {
      const fy = Math.min(H - 1, Math.trunc((r + 0.5) * H / h));
      for (let c = 0; c < w; c++) {
        const o = 4 * (r * w + c);
        if (!(px[o + 3] > 0)) continue;
        const el = lookup.frameElevation[fy * W + Math.min(W - 1, Math.trunc((c + 0.5) * W / w))];
        if (el === 255 || el < 15) continue;
        sky++;
        if (Math.round(px[color ? o + 1 : o]) >= SATURATED_GRAY) full++;
        bins[Math.max(0, Math.min(255, Math.round(color ? Math.max(px[o], px[o + 1], px[o + 2]) : px[o])))]++;
      }
    }
    if (sky < 64) return null;
    const level = (share) => { const want = Math.max(1, Math.ceil(share * sky)); let seen = 0; for (let v = 0; v < 256; v++) { seen += bins[v]; if (seen >= want) return v; } return 255; };
    const saturated = full / sky, quartile = level(0.25), median = level(0.5), isSaturated = saturated > SATURATED_SHARE;
    return { saturated, quartile, median, isSaturated, isBright: !isSaturated && quartile >= BRIGHT_SKY_QUARTILE,
             dimmedScale: Math.max(255, median / BRIGHT_SKY_LEVEL) };
  }
  /** SkyMosaic.saturatedShare(tile:lookup:color:): the share of a montage tile's sky at the picture's white. */
  const saturatedShareOfTile = (image, lookup, color) => { const s = tileSky(image, lookup, color); return s ? s.saturated : null; };

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const isNum = (x) => typeof x === "number" && Number.isFinite(x);
  const msOf = (t) => (t instanceof Date ? t.getTime() : +t);
  const conditionOf = (c) => (typeof c === "string" ? (Condition[c] ?? 0) : (c ?? 0));
  const paletteOf = (p) => (typeof p === "string" ? (Palette[p] ?? 0) : (p ?? 0));
  /** Swift's `"\(x)"` for a Double: 5 → "5.0" (the lookup id keeps the app's spelling). */
  const swiftDouble = (x) => (Number.isInteger(x) && Math.abs(x) < 1e16 ? x.toFixed(1) : String(x));
  /** The last path component of a URL or a file name. */
  const baseName = (s) => { const t = String(s).split(/[?#]/)[0]; return t.slice(t.lastIndexOf("/") + 1); };

  // ───────────────────────── SkyRaster: the emission-altitude geometry ─────────────────────────
  /** SkyRaster.centralAngleDeg: the Earth-centered angle [deg] to where a station sees elevation `e` at `alt` km. */
  function centralAngleDeg(e, alt = 110) {
    const el = e * DEG;
    return (Math.acos(R_E * Math.cos(el) / (R_E + alt)) - el) / DEG;
  }
  /** SkyRaster.elevationDeg(cosCentralAngle:): the elevation [deg] at which a station sees emission at `alt` km over a
   *  point whose Earth-centered angle from it has cosine `c`. */
  function elevationFromCos(c, alt = 110) {
    const k = R_E / (R_E + alt);
    return Math.atan2(c - k, Math.sqrt(Math.max(0, 1 - c * c))) / DEG;
  }

  /** SkyRaster.inverseBilinear: (s, t) ∈ [0, 1]² with P = A + s(B − A) + t(D − A) + st(A − B + C − D), the position of P
   *  inside the quad A B C D (in order round it), or null when P is outside. The roots are taken in the
   *  cancellation-free form, which also covers a parallelogram (k2 = 0) without a branch. */
  function inverseBilinear(px, py, ax, ay, bx, by, cx, cy, dx, dy) {
    const ex = bx - ax, ey = by - ay, fx = dx - ax, fy = dy - ay;
    const gx = ax - bx + cx - dx, gy = ay - by + cy - dy;
    const hx = px - ax, hy = py - ay;
    const k2 = gx * fy - gy * fx;
    const k1 = ex * fy - ey * fx + hx * gy - hy * gx;
    const k0 = hx * ey - hy * ex;
    const disc = k1 * k1 - 4 * k0 * k2;
    if (!(disc >= 0)) return null;
    const q = -0.5 * (k1 + (k1 >= 0 ? Math.sqrt(disc) : -Math.sqrt(disc)));
    const eps = 1e-6;
    const at = (t) => {
      if (!Number.isFinite(t) || t < -eps || t > 1 + eps) return null;
      const denX = ex + gx * t, denY = ey + gy * t;
      let s;
      if (Math.abs(denX) >= Math.abs(denY)) {
        if (!(Math.abs(denX) > 1e-12)) return null;
        s = (hx - fx * t) / denX;
      } else {
        s = (hy - fy * t) / denY;
      }
      if (!(s >= -eps && s <= 1 + eps)) return null;
      return { s: Math.min(1, Math.max(0, s)), t: Math.min(1, Math.max(0, t)) };
    };
    return at(q !== 0 ? k0 / q : NaN) || at(k2 !== 0 ? q / k2 : NaN);
  }

  // ───────────────────────── SkyMosaic: geometry ─────────────────────────
  /** SkyMosaic.minElevationDeg: the lowest elevation drawn [deg], PyAuroraX's default. */
  const MIN_ELEVATION_DEG = 5;
  /** SkyMosaic.regoMinElevationDeg: REGO's lowest elevation [deg]. UCalgary's REGO examples use 10°, and REGO flat
   *  fields stop near 11°. */
  const REGO_MIN_ELEVATION_DEG = 10;
  /** SkyMosaic.lookupSize: cells across a camera's lookup table. */
  const LOOKUP_SIZE = 384;
  /** SkyMosaic.scaleElevationDeg: the elevation the brightness scale is taken above [deg]. */
  const SCALE_ELEVATION_DEG = 10;

  /** SkyMosaic.minElevationDeg(for:): the lowest elevation drawn for `network`'s cameras [deg]. */
  const minElevationDegFor = (network) => (network === "rego" ? REGO_MIN_ELEVATION_DEG : MIN_ELEVATION_DEG);

  /** SkyMosaic.unit: the Earth-fixed unit vector of (lat, lon) [deg]. */
  function unit(latDeg, lonDeg) {
    const p = latDeg * DEG, l = lonDeg * DEG;
    return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
  }

  /** SkyMosaic.basis: the station's zenith s and its east e and north n directions, Earth-fixed. */
  function basis(latDeg, lonDeg) {
    const s = unit(latDeg, lonDeg);
    const l = lonDeg * DEG, p = latDeg * DEG;
    return { s, e: [-Math.sin(l), Math.cos(l), 0], n: [-Math.sin(p) * Math.cos(l), -Math.sin(p) * Math.sin(l), Math.cos(p)] };
  }

  /** SkyMosaic.gammaMax: the Earth-centered angle [rad] to where a station sees `minElevationDeg` at `altitudeKm`. */
  const gammaMax = (minElevationDeg, altitudeKm) => centralAngleDeg(minElevationDeg, altitudeKm) * DEG;

  // ───────────────────────── camera positions wrong in the skymaps (UCalgarySkymapClient) ─────────────────────────
  /** UCalgarySkymapClient.siteCorrections: skymaps whose SITE_MAP position is an error, and the camera's real position
   *  (ASI audit 2026-12-07). MCGR's vXX skymaps (2006-03-14 … 2018-03-11) put it at 205.58° E, 60 km east of McGrath.
   *  SNAP's four skymaps (2009–2013) put it at Yellowknife's latitude, 116 km south of Snap Lake. */
  const SITE_CORRECTIONS = {
    mcgr: [{ from: [62.95, -154.42], to: [62.9532, -155.5961] }],
    snap: [{ from: [62.52, -110.89], to: [63.56, -110.87] }],
  };

  /** UCalgarySkymapClient.corrected: the real [lat, lon] of a camera a skymap misplaces, else null. */
  function correctedSite(site, latDeg, lonDeg) {
    const list = SITE_CORRECTIONS[String(site || "").toLowerCase()];
    if (!list) return null;
    const lon = lonDeg > 180 ? lonDeg - 360 : lonDeg;
    const hit = list.find((c) => Math.abs(c.from[0] - latDeg) < 0.005 && Math.abs(c.from[1] - lon) < 0.005);
    return hit ? [hit.to[0], hit.to[1]] : null;
  }

  /** UCalgarySkymapClient.rotation: the rotation of the sphere that carries `a` to `b` ([lat, lon] in degrees), as a
   *  map on (lat, lon) → [lat, lon], longitudes −180…180. It is two turns: about the polar axis by Δlon, then about
   *  the east axis of b's meridian, e = (−sin λb, cos λb, 0), by −Δlat. A turn by +θ about e moves that meridian's
   *  points south (e × p = −north), so −Δlat carries the site north by Δlat. Each turn keeps local north at the site
   *  on its meridian, so the picture keeps its bearings. The single turn about the axis normal to a and b, used until
   *  2026-12-16, twisted MCGR's picture by 1.05° (the meridians converge: Δλ sin φ), 14 km at the 743-km rim. */
  function sphereRotation(a, b) {
    const dLonDeg = b[1] - a[1], dLon = (dLonDeg - 360 * Math.round(dLonDeg / 360)) * DEG, dLat = (b[0] - a[0]) * DEG;
    if (!(Math.abs(dLon) > 1e-12 || Math.abs(dLat) > 1e-12)) return (lat, lon) => [lat, lon];
    const lb = b[1] * DEG, east = [-Math.sin(lb), Math.cos(lb), 0], pole = [0, 0, 1];
    /** Rodrigues: `p` turned by `t` [rad] about the unit axis `k`. */
    const turn = (p, k, t) => {
      const c = Math.cos(t), s = Math.sin(t), kp = dot(k, p) * (1 - c);
      const kxp = [k[1] * p[2] - k[2] * p[1], k[2] * p[0] - k[0] * p[2], k[0] * p[1] - k[1] * p[0]];
      return [p[0] * c + kxp[0] * s + k[0] * kp, p[1] * c + kxp[1] * s + k[1] * kp, p[2] * c + kxp[2] * s + k[2] * kp];
    };
    return (lat, lon) => {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [lat, lon];
      const r = turn(turn(unit(lat, lon), pole, dLon), east, -dLat);
      return [Math.asin(clamp(r[2], -1, 1)) / DEG, Math.atan2(r[1], r[0]) / DEG];
    };
  }

  // ───────────────────────── the website's strided skymap ─────────────────────────
  /** The int16 that marks "none" in a strided skymap file. */
  const SKYMAP_NONE = -32768;

  /**
   * A skymap reduced to a corner grid at stride s: the website's file (little-endian int16, three arrays back to
   * back). The arrays are:
   * (a) the corner latitude offsets, round((lat − meta.lat) / unit), (h/s + 1) rows × (w/s + 1) columns;
   * (b) the corner longitude offsets, the same layout, the offset already wrapped into ±180°;
   * (c) the elevation at stride s in 0.01° (−32768 = not sky), h/s rows × w/s columns. Grid pixel (r, c) is the
   *     frame pixel (x, y) = (c·s + (s − 1)/2, r·s + (s − 1)/2), the center of its s × s block.
   * The unit is 0.001°, or `meta.unit` [deg] when given. −32768 means none. Corner (r, c) is the pixel-edge point
   * x = c·s, y = r·s. Frame pixel (x, y) covers [x, x + 1) × [y, y + 1). y = 0 is the image's first stored row.
   * When w or h is not a multiple of s, the counts are taken as ceil(w/s) (+ 1 for corners), or floor if the byte
   * length says so.
   * `meta` = {lat, lon, altKm, w, h, s, unit?, site?, file?}. Returns the skymap for `lookup`, or null when the bytes
   * do not fit `meta`.
   *
   * `meta.enc === "dir"`: the file holds each corner's direction from the site instead (`decodeDirSkymap`). Any other
   * `enc` → null, so a row in a format this code does not know is never misread.
   */
  function decodeSkymap(buffer, meta) {
    if (!meta) return null;
    const w = meta.w, h = meta.h, s = meta.s;
    const dir = meta.enc === "dir";
    if (meta.enc != null && !dir) return null;
    const unitDeg = meta.unit == null || dir ? 0.001 : +meta.unit;
    if (!(Number.isInteger(w) && Number.isInteger(h) && Number.isInteger(s) && w > 1 && h > 1 && w <= 4096 && h <= 4096
      && s >= 1 && s <= 64 && isNum(meta.lat) && isNum(meta.lon) && isNum(meta.altKm) && meta.altKm > 0
      && isNum(unitDeg) && unitDeg > 0)) return null;
    let bytes;
    if (buffer instanceof ArrayBuffer) bytes = new Uint8Array(buffer);
    else if (ArrayBuffer.isView(buffer)) bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    else return null;
    if (dir) return decodeDirSkymap(bytes, meta);
    const dims = [Math.ceil, Math.floor].map((r) => ({ eR: r(h / s), eC: r(w / s) }))
      .map((d) => ({ cR: d.eR + 1, cC: d.eC + 1, eR: d.eR, eC: d.eC }));
    const d = dims.find((q) => 2 * (2 * q.cR * q.cC + q.eR * q.eC) === bytes.length);
    if (!d) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const read = (from, n) => {
      const out = new Int16Array(n);
      for (let k = 0; k < n; k++) out[k] = view.getInt16(from + 2 * k, true);
      return out;
    };
    const nc = d.cR * d.cC;
    return {
      stride: s, width: w, height: h, siteLatDeg: meta.lat, siteLonDeg: meta.lon, altitudeKm: meta.altKm, unitDeg,
      cornerRows: d.cR, cornerCols: d.cC, elevRows: d.eR, elevCols: d.eC,
      latOff: read(0, nc), lonOff: read(2 * nc, nc), elev: read(4 * nc, d.eR * d.eC),
      site: meta.site, file: meta.file,
    };
  }

  /**
   * The "dir" file (prepare_asi_mosaic.py): little-endian int16, two arrays back to back, (h/s + 1) rows × (w/s + 1)
   * columns each, on the same corner grid as above (corner (r, c) is the pixel-edge point x = c·s, y = r·s; y = 0 is
   * the image's first stored row; counts ceil, or floor if the byte length says so):
   * (a) u, (b) v = (90° − el)·(sin az, cos az) of the line from the site to the corner's point on the emission shell,
   *     in 0.01°, az from north through east. −32768 in either = none.
   * Decoding, at full resolution:
   * - (u, v) bilinear to every corner; a corner is none where a node with a share of the weight is none.
   * - Each corner's ground point: the line of sight from the site (meta.lat, meta.lon, on a sphere of R_E) meets the
   *   shell at R_E + meta.altKm.
   * - Each pixel's elevation: 90° − |the mean of its four corners' (u, v)|; none where any corner is none.
   * Returns the strided shape `upsampleSkymap` and `lookup` take, at stride 1 (offsets in degrees as Float64Array,
   * NaN = none; elevation in 0.01°), with `enc: "dir"` and `fileStride: s`.
   */
  function decodeDirSkymap(bytes, meta) {
    const w = meta.w, h = meta.h, s = meta.s;
    const dims = [Math.ceil, Math.floor].map((r) => ({ cR: r(h / s) + 1, cC: r(w / s) + 1 }));
    const d = dims.find((q) => 4 * q.cR * q.cC === bytes.length);
    if (!d) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const nc = d.cR * d.cC;
    const gu = new Float64Array(nc), gv = new Float64Array(nc);
    for (let k = 0; k < nc; k++) {
      const a = view.getInt16(2 * k, true), b = view.getInt16(2 * (nc + k), true);
      const none = a === SKYMAP_NONE || b === SKYMAP_NONE;
      gu[k] = none ? NaN : a * 0.01; gv[k] = none ? NaN : b * 0.01;
    }
    const G1 = h + 1, G2 = w + 1;
    // One axis: the coarse index and weight for every full-resolution corner (−1: past the grid).
    const axis = (n, coarse) => {
      const i0 = new Int32Array(n + 1), t = new Float64Array(n + 1);
      for (let k = 0; k <= n; k++) {
        const r = Math.floor(k / s), f = (k - r * s) / s;
        i0[k] = r > coarse - 1 || (f > 0 && r + 1 > coarse - 1) ? -1 : r; t[k] = f;
      }
      return { i0, t };
    };
    const ry = axis(h, d.cR), cx = axis(w, d.cC);
    const bilinear = (arr, R0, ty, C0, tx) => {
      let acc = 0;
      for (let dy = 0; dy < 2; dy++) {
        const wy = dy ? ty : 1 - ty;
        if (!(wy > 0)) continue;
        for (let dx = 0; dx < 2; dx++) {
          const wx = dx ? tx : 1 - tx;
          if (!(wx > 0)) continue;
          acc += wx * wy * arr[(R0 + dy) * d.cC + C0 + dx];      // NaN (none) carries through
        }
      }
      return acc;
    };
    const u = new Float64Array(G1 * G2), v = new Float64Array(G1 * G2);
    const latOff = new Float64Array(G1 * G2), lonOff = new Float64Array(G1 * G2);
    const b = basis(meta.lat, meta.lon), [sx, sy, sz] = b.s, [ex, ey, ez] = b.e, [nx, ny, nz] = b.n;
    const Rs = R_E + meta.altKm, c0 = Rs * Rs - R_E * R_E;
    for (let y = 0; y < G1; y++) {
      const R0 = ry.i0[y], ty = ry.t[y];
      for (let x = 0; x < G2; x++) {
        const k = y * G2 + x, C0 = cx.i0[x], tx = cx.t[x];
        const uu = R0 < 0 || C0 < 0 ? NaN : bilinear(gu, R0, ty, C0, tx);
        const vv = R0 < 0 || C0 < 0 ? NaN : bilinear(gv, R0, ty, C0, tx);
        u[k] = uu; v[k] = vv;
        if (!(uu === uu && vv === vv)) { latOff[k] = NaN; lonOff[k] = NaN; continue; }
        const zd = Math.hypot(uu, vv), z = zd * DEG, sz0 = Math.sin(z), cz = Math.cos(z);
        const sa = zd > 0 ? uu / zd : 0, ca = zd > 0 ? vv / zd : 0;
        const dx = sz0 * (sa * ex + ca * nx) + cz * sx, dy = sz0 * (sa * ey + ca * ny) + cz * sy, dz = sz0 * (sa * ez + ca * nz) + cz * sz;
        const bb = R_E * cz, t = -bb + Math.sqrt(bb * bb + c0);
        const px = R_E * sx + t * dx, py = R_E * sy + t * dy, pz = R_E * sz + t * dz;
        latOff[k] = Math.asin(pz / Math.hypot(px, py, pz)) / DEG - meta.lat;
        lonOff[k] = ((Math.atan2(py, px) / DEG - meta.lon) % 360 + 540) % 360 - 180;
      }
    }
    const elev = new Float64Array(h * w);
    for (let i = 0; i < h; i++) {
      for (let j = 0; j < w; j++) {
        const a = i * G2 + j, c = a + G2;
        const mu = (u[a] + u[a + 1] + u[c] + u[c + 1]) / 4, mv = (v[a] + v[a + 1] + v[c] + v[c + 1]) / 4;
        const e = 90 - Math.hypot(mu, mv);
        elev[i * w + j] = e === e ? e / 0.01 : SKYMAP_NONE;
      }
    }
    return {
      stride: 1, width: w, height: h, siteLatDeg: meta.lat, siteLonDeg: meta.lon, altitudeKm: meta.altKm, unitDeg: 1,
      cornerRows: G1, cornerCols: G2, elevRows: h, elevCols: w, latOff, lonOff, elev,
      site: meta.site, file: meta.file, enc: "dir", fileStride: s,
    };
  }

  /**
   * A strided skymap (`decodeSkymap`) → the full-resolution fields the app's `lookup` takes:
   * {siteLatDeg, siteLonDeg, width, height, altitudeKm, latitude, longitude, elevation}.
   * - The corners are bilinear in the lat/lon OFFSETS. A corner is none where any neighbor with a share of the weight
   *   is none, so a corner on the coarse grid is its value exactly.
   * - The elevations are bilinear between block centers, clamped at the frame's edges. The value is the mean over the
   *   neighbors that are sky, and none where under half the weight is sky.
   * NaN marks none, as in the app's Fields.
   */
  function upsampleSkymap(sk) {
    if (!sk || !(sk.stride >= 1)) return null;
    const s = sk.stride, W = sk.width, H = sk.height, G1 = H + 1, G2 = W + 1;
    const cR = sk.cornerRows, cC = sk.cornerCols, eR = sk.elevRows, eC = sk.elevCols, u = sk.unitDeg;
    const latitude = new Float64Array(G1 * G2), longitude = new Float64Array(G1 * G2), elevation = new Float64Array(H * W);
    // One axis of the corner grid: the coarse index and weight for every full-resolution corner (−1: past the grid).
    const cornerAxis = (n, coarse) => {
      const i0 = new Int32Array(n + 1), t = new Float64Array(n + 1);
      for (let k = 0; k <= n; k++) {
        const r = Math.floor(k / s), f = (k - r * s) / s;
        i0[k] = r > coarse - 1 || (f > 0 && r + 1 > coarse - 1) ? -1 : r; t[k] = f;
      }
      return { i0, t };
    };
    const ry = cornerAxis(H, cR), cx = cornerAxis(W, cC);
    const corner = (arr, R0, ty, C0, tx) => {
      let acc = 0;
      for (let dy = 0; dy < 2; dy++) {
        const wy = dy ? ty : 1 - ty;
        if (!(wy > 0)) continue;
        for (let dx = 0; dx < 2; dx++) {
          const wx = dx ? tx : 1 - tx;
          if (!(wx > 0)) continue;
          const v = arr[(R0 + dy) * cC + C0 + dx];
          if (v === SKYMAP_NONE) return NaN;
          acc += wx * wy * v;
        }
      }
      return acc * u;
    };
    for (let y = 0; y <= H; y++) {
      const R0 = ry.i0[y], ty = ry.t[y];
      for (let x = 0; x <= W; x++) {
        const k = y * G2 + x, C0 = cx.i0[x], tx = cx.t[x];
        if (R0 < 0 || C0 < 0) { latitude[k] = NaN; longitude[k] = NaN; continue; }
        const la = corner(sk.latOff, R0, ty, C0, tx), lo = corner(sk.lonOff, R0, ty, C0, tx);
        if (Number.isNaN(la) || Number.isNaN(lo)) { latitude[k] = NaN; longitude[k] = NaN; continue; }
        latitude[k] = sk.siteLatDeg + la; longitude[k] = sk.siteLonDeg + lo;
      }
    }
    // One axis of the elevation grid: pixel k's block-center coordinate (k − (s − 1)/2) / s, clamped to the grid.
    const elevAxis = (n, coarse) => {
      const i0 = new Int32Array(n), t = new Float64Array(n);
      for (let k = 0; k < n; k++) {
        const g = clamp((k - (s - 1) / 2) / s, 0, coarse - 1);
        let r = Math.floor(g), f = g - r;
        if (r >= coarse - 1) { r = coarse - 1; f = 0; }
        i0[k] = r; t[k] = f;
      }
      return { i0, t };
    };
    const ey = elevAxis(H, eR), ex = elevAxis(W, eC);
    for (let y = 0; y < H; y++) {
      const R0 = ey.i0[y], ty = ey.t[y];
      for (let x = 0; x < W; x++) {
        const C0 = ex.i0[x], tx = ex.t[x];
        let acc = 0, wsum = 0;
        for (let dy = 0; dy < 2; dy++) {
          const wy = dy ? ty : 1 - ty;
          if (!(wy > 0)) continue;
          for (let dx = 0; dx < 2; dx++) {
            const wx = dx ? tx : 1 - tx;
            if (!(wx > 0)) continue;
            const v = sk.elev[(R0 + dy) * eC + C0 + dx];
            if (v === SKYMAP_NONE) continue;
            acc += wx * wy * v; wsum += wx * wy;
          }
        }
        elevation[y * W + x] = wsum >= 0.5 ? acc / wsum * 0.01 : NaN;
      }
    }
    return { siteLatDeg: sk.siteLatDeg, siteLonDeg: sk.siteLonDeg, width: W, height: H, altitudeKm: sk.altitudeKm,
      latitude, longitude, elevation };
  }

  // ───────────────────────── SkyMosaic.Lookup ─────────────────────────
  /** SkyMosaic.Lookup.none: a cell with no frame pixel. */
  const LOOKUP_NONE = 0xffff;

  /**
   * SkyMosaic.lookup: a skymap → the camera's lookup, or null.
   * `skymap` is either the app's Fields — {siteLatDeg, siteLonDeg, width, height, altitudeKm, latitude and longitude
   * ((h+1)·(w+1) corners, row-major, NaN = none), elevation (h·w, NaN off the sky)} — or a strided skymap from
   * `decodeSkymap`, which is brought to full resolution first (`upsampleSkymap`).
   * `opts` = {site, file, minElevationDeg (5), size (384)}; site and file default to the skymap's own.
   *
   * Each skymap pixel is the quad of its four corners at the emission altitude. The quad is projected on the
   * station's tangent plane, scaled so the `minElevationDeg` circle is the unit circle. Every table cell whose center
   * falls inside the quad gets the frame position given by inverse bilinear interpolation; the first quad to claim a
   * cell keeps it. A camera the skymap misplaces is carried to its real position by a rotation of the sphere.
   *
   * The returned Lookup is {id, site, file, altitudeKm, minElevationDeg, siteLatDeg, siteLonDeg, frameWidth,
   * frameHeight, size, uv, frameElevation, gammaMax}:
   * - uv is a Uint16Array of size × size cells, row 0 north, column 0 west, two values per cell: the frame position
   *   u (across) and v (down), × 65534. 0xFFFF in both means no frame pixel.
   * - frameElevation is a Uint8Array per frame pixel: the elevation [deg] rounded, 255 off the sky.
   * - gammaMax [rad] is the table's edge.
   */
  function lookup(skymap, opts = {}) {
    if (!skymap) return null;
    const f = skymap.stride ? upsampleSkymap(skymap) : skymap;
    const site = opts.site ?? skymap.site ?? "", file = opts.file ?? skymap.file ?? "";
    const minEl = opts.minElevationDeg ?? MIN_ELEVATION_DEG, size = opts.size ?? LOOKUP_SIZE;
    const H = f.height, W = f.width, G1 = H + 1, G2 = W + 1;
    if (!(H > 1 && W > 1 && size >= 16 && size <= 2048 && f.elevation && f.elevation.length === H * W
      && f.latitude && f.latitude.length === G1 * G2 && f.longitude && f.longitude.length === G1 * G2)) return null;
    let slat = f.siteLatDeg, slon = f.siteLonDeg;
    if (!Number.isFinite(slat) || !Number.isFinite(slon)) return null;
    if (slon > 180) slon -= 360;
    let move = null;
    const to = correctedSite(site, slat, slon);
    if (to) { move = sphereRotation([slat, slon], to); [slat, slon] = to; }
    const b = basis(slat, slon);
    const g = gammaMax(minEl, f.altitudeKm);
    const sinMax = Math.sin(g);
    const N = size;
    // Every corner on the table's pixel grid (NaN where the skymap has none).
    const gx = new Float64Array(G1 * G2).fill(NaN), gy = new Float64Array(G1 * G2).fill(NaN);
    const [sx, sy, sz] = b.s, [ex, ey, ez] = b.e, [nx, ny, nz] = b.n;
    for (let k = 0; k < G1 * G2; k++) {
      let la = f.latitude[k], lo = f.longitude[k];
      if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
      if (lo > 180) lo -= 360;
      if (move) [la, lo] = move(la, lo);
      const p = la * DEG, l = lo * DEG, cp = Math.cos(p);
      const vx = cp * Math.cos(l), vy = cp * Math.sin(l), vz = Math.sin(p);
      if (!(vx * sx + vy * sy + vz * sz > 0)) continue;
      const px = (vx * ex + vy * ey + vz * ez) / sinMax, py = (vx * nx + vy * ny + vz * nz) / sinMax;
      gx[k] = (px + 1) / 2 * N;
      gy[k] = (1 - (py + 1) / 2) * N;
    }
    const uv = new Uint16Array(2 * size * size).fill(LOOKUP_NONE);
    const lim = N / 10;
    for (let i = 0; i < H; i++) {
      for (let j = 0; j < W; j++) {
        const a = i * G2 + j, bb = a + 1, c = a + G2 + 1, d = a + G2;
        const x0 = gx[a], x1 = gx[bb], x2 = gx[c], x3 = gx[d], y0 = gy[a], y1 = gy[bb], y2 = gy[c], y3 = gy[d];
        // NaN fails every comparison: one test per coordinate stands for isFinite.
        if (!(x0 === x0 && x1 === x1 && x2 === x2 && x3 === x3 && y0 === y0 && y1 === y1 && y2 === y2 && y3 === y3)) continue;
        const minX = Math.min(x0, x1, x2, x3), maxX = Math.max(x0, x1, x2, x3);
        const minY = Math.min(y0, y1, y2, y3), maxY = Math.max(y0, y1, y2, y3);
        // A quad wider than a tenth of the table is a corner grid gone wrong (a pixel at the horizon), not sky.
        if (!(maxX - minX < lim && maxY - minY < lim)) continue;
        const j0 = Math.max(0, Math.ceil(minX - 0.5)), j1 = Math.min(size - 1, Math.floor(maxX - 0.5));
        const i0 = Math.max(0, Math.ceil(minY - 0.5)), i1 = Math.min(size - 1, Math.floor(maxY - 0.5));
        if (j1 < j0 || i1 < i0) continue;
        for (let ii = i0; ii <= i1; ii++) {
          for (let jj = j0; jj <= j1; jj++) {
            const k = 2 * (ii * size + jj);
            if (uv[k] !== LOOKUP_NONE || uv[k + 1] !== LOOKUP_NONE) continue;
            const st = inverseBilinear(jj + 0.5, ii + 0.5, x0, y0, x1, y1, x2, y2, x3, y3);
            if (!st) continue;
            const u = (j + st.s) / W, v = (i + st.t) / H;
            uv[k] = Math.round(Math.min(1, Math.max(0, u)) * 65534);
            uv[k + 1] = Math.round(Math.min(1, Math.max(0, v)) * 65534);
          }
        }
      }
    }
    const el = new Uint8Array(H * W);
    for (let k = 0; k < H * W; k++) {
      const e = f.elevation[k];
      el[k] = Number.isFinite(e) ? Math.min(90, Math.max(0, Math.round(e))) : 255;
    }
    const fix = move ? "|fix2" : "";                        // fix2: the two-turn move of 2026-12-16 (fix1 twisted MCGR)
    const strided = skymap.stride > 1 ? `|s${skymap.stride}` : "";
    const id = `${file}|${Math.trunc(f.altitudeKm)}km|el${swiftDouble(minEl)}|${size}${fix}${strided}`;
    return { id, site, file, altitudeKm: f.altitudeKm, minElevationDeg: minEl, siteLatDeg: slat, siteLonDeg: slon,
      frameWidth: W, frameHeight: H, size, uv, frameElevation: el, gammaMax: g };
  }

  /** SkyMosaic.Lookup.edge: cos γmax and sin γmax of the table's edge. */
  function lookupEdge(l) {
    const g = gammaMax(l.minElevationDeg, l.altitudeKm);
    return { cos: Math.cos(g), sin: Math.sin(g) };
  }

  /** SkyMosaic.Lookup.frameUV: the frame position {u, v} [0…1] at the table's fractional cell (x, y) (cell centers at
   *  +0.5). It is bilinear over the cells that have one, and null where under a quarter of the weight does (the GPU's
   *  rule). */
  function frameUV(l, x, y) {
    const size = l.size, uv = l.uv;
    const fx = x - 0.5, fy = y - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    let su = 0, sv = 0, sw = 0;
    for (let dy = 0; dy < 2; dy++) {
      const yy = y0 + dy, wy = dy ? ty : 1 - ty;
      if (!(yy >= 0 && yy < size && wy > 0)) continue;
      for (let dx = 0; dx < 2; dx++) {
        const xx = x0 + dx, wx = dx ? tx : 1 - tx;
        if (!(xx >= 0 && xx < size && wx > 0)) continue;
        const k = 2 * (yy * size + xx);
        const qu = uv[k], qv = uv[k + 1];
        if (qu === LOOKUP_NONE && qv === LOOKUP_NONE) continue;
        const w = wx * wy;
        su += w * qu; sv += w * qv; sw += w;
      }
    }
    if (!(sw > 0.25)) return null;
    return { u: su / sw / 65534, v: sv / sw / 65534 };
  }

  /** SkyMosaic.encode, without the LZFSE step: a lookup as bytes. The layout is "SKL1", the JSON's length (uint32
   *  LE), 8 zero bytes, the JSON, the table (uint16 LE) and the elevations. The JSON's key order and number spelling
   *  are JavaScript's, so the bytes are not the app's. */
  function encodeLookup(l) {
    const meta = new TextEncoder().encode(JSON.stringify({ id: l.id, site: l.site, file: l.file, altitudeKm: l.altitudeKm,
      minElevationDeg: l.minElevationDeg, siteLatDeg: l.siteLatDeg, siteLonDeg: l.siteLonDeg, frameWidth: l.frameWidth,
      frameHeight: l.frameHeight, size: l.size }));
    const out = new Uint8Array(16 + meta.length + 2 * l.uv.length + l.frameElevation.length);
    out.set([0x53, 0x4b, 0x4c, 0x31]);
    new DataView(out.buffer).setUint32(4, meta.length, true);
    out.set(meta, 16);
    const at = 16 + meta.length, dv = new DataView(out.buffer, at, 2 * l.uv.length);
    for (let k = 0; k < l.uv.length; k++) dv.setUint16(2 * k, l.uv[k], true);
    out.set(l.frameElevation, at + 2 * l.uv.length);
    return out;
  }

  /** SkyMosaic.decode, without the LZFSE step: the bytes of `encodeLookup` → the lookup, or null. */
  function decodeLookup(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : ArrayBuffer.isView(bytes)
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : null;
    if (!b || b.length <= 16 || b[0] !== 0x53 || b[1] !== 0x4b || b[2] !== 0x4c || b[3] !== 0x31) return null;
    const n = b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] * 16777216);
    if (!(n > 0 && 16 + n <= b.length)) return null;
    let m;
    try { m = JSON.parse(new TextDecoder().decode(b.subarray(16, 16 + n))); } catch (_) { return null; }
    if (!m || !(m.size >= 16 && m.size <= 2048 && m.frameWidth > 0 && m.frameHeight > 0 && m.frameWidth <= 4096
      && m.frameHeight <= 4096)) return null;
    const cells = 2 * m.size * m.size, px = m.frameWidth * m.frameHeight, at = 16 + n;
    if (b.length !== at + 2 * cells + px) return null;
    const uv = new Uint16Array(cells);
    for (let k = 0; k < cells; k++) uv[k] = b[at + 2 * k] | (b[at + 2 * k + 1] << 8);
    const el = b.slice(at + 2 * cells);
    return { id: m.id, site: m.site, file: m.file, altitudeKm: m.altitudeKm, minElevationDeg: m.minElevationDeg,
      siteLatDeg: m.siteLatDeg, siteLonDeg: m.siteLonDeg, frameWidth: m.frameWidth, frameHeight: m.frameHeight,
      size: m.size, uv, frameElevation: el, gammaMax: gammaMax(m.minElevationDeg, m.altitudeKm) };
  }

  // ───────────────────────── SkyMosaic.Image / Camera / Condition / layers ─────────────────────────
  let imageSerial = 0;
  /** SkyMosaic.Image: one camera's image, ready to draw. `rgba` is a Float32Array of 4·w·h values (a Float32Array is
   *  made from an array). `serial` is a number of its own for each image made; a copy keeps it. */
  function makeImage(width, height, rgba) {
    return { width, height, rgba: rgba instanceof Float32Array ? rgba : Float32Array.from(rgba), serial: ++imageSerial };
  }

  /** SkyMosaic.layer: the network's place among the layers (`cameraLayer` puts the sky first). TREx RGB and SMILE (0)
   *  come as 83-pixel montage tiles and fill only sky no THEMIS or REGO camera (1) sees. */
  const layer = (network) => (network === "trexRGB" || network === "smile" ? 0 : 1);

  /** SkyMosaic.Camera.layer: the layer a camera is drawn in, by its sky first (clear on top), then by its network:
   *  THEMIS and REGO clear 7, moonlit 5, cloudy 3, saturated 1; TREx RGB and SMILE 6, 4, 2, 0. */
  const cameraLayer = (network, condition) => (Condition.saturated - conditionOf(condition)) * 2 + layer(network);

  /**
   * SkyMosaic.Camera: one camera of a mosaic. `opts` holds:
   * - network, lookup and image;
   * - palette (0 gray, 1 heat, 2 color);
   * - fullScale: the value at the top of the palette;
   * - softening: the asinh stretch's softening in the image's units, 0 for linear;
   * - source: {kind: "raw", time, darkCounts, rayleighs} or {kind: "montage"};
   * - condition: 0 clear (the default), 1 moonlit, 2 cloudy.
   * A fullScale that is not a positive number is taken as 1, which shows the fault as a saturated camera. The derived
   * `layer` and `stretchQ` (fullScale ÷ softening, 0 for linear) are filled in.
   */
  function makeCamera(opts) {
    const fullScale = isNum(opts.fullScale) && opts.fullScale > 0 ? opts.fullScale : 1;
    const softening = opts.softening ?? 0;
    const condition = conditionOf(opts.condition);
    return { network: opts.network, lookup: opts.lookup, image: opts.image, palette: paletteOf(opts.palette), fullScale,
      softening, source: opts.source ?? { kind: "montage" }, condition,
      stretchQ: softening > 0 ? fullScale / softening : 0, layer: cameraLayer(opts.network, condition) };
  }

  /** SkyMosaic.stretchMask: which cameras set the automatic stretch. Those with the best sky among them: the clear
   *  ones, else the moonlit, else all. */
  function stretchMask(conditions) {
    if (!conditions.length) return [];
    const cs = conditions.map(conditionOf), best = Math.min(...cs);
    return cs.map((c) => c === best);
  }

  // ───────────────────────── blended seams and the display stretch ─────────────────────────
  /** SkyMosaic.blendWidthKm: the seam crossfade's width (10–90 %) along the line between two stations [km]. */
  const BLEND_WIDTH_KM = 100;
  /** SkyMosaic.edgeFadeKm: each camera fades out over this much before its disc's edge [km]. */
  const EDGE_FADE_KM = 50;
  /** SkyMosaic.blendTau: τ [rad] for cameras laid at `h` km (weight exp(−γ/τ)). */
  const blendTau = (h) => BLEND_WIDTH_KM / (Math.log(9) * (R_E + h));
  /** SkyMosaic.edgeFade: the edge fade [rad] for cameras laid at `h` km. */
  const edgeFade = (h) => EDGE_FADE_KM / (R_E + h);

  /** SkyMosaic.display: a value's place on the 0…1 ramp, asinh(x q) / asinh(q). `x` is the value ÷ the full scale and
   *  `q` the full scale ÷ the softening, 0 for linear. */
  const display = (x, q) => (q > 0 ? Math.asinh(x * q) / Math.asinh(q) : x);

  /** SkyMosaic.scaleSteps: the steps scales round up to. */
  const SCALE_STEPS = [1000, 1500, 2000, 3000, 4000, 5000, 6000, 8000, 10000, 12000, 16000, 20000, 25000, 30000, 40000];
  /** SkyMosaic.softeningSteps. */
  const SOFTENING_STEPS = [25, 50, 75, 100, 150, 200, 300, 400, 500, 600, 800, 1000, 1200, 1500, 2000, 2500, 3000, 4000,
    5000, 6000, 8000, 10000];
  /** SkyMosaic.themisSofteningFloor [counts above dark] and regoSofteningFloor [R]. */
  const THEMIS_SOFTENING_FLOOR = 300, REGO_SOFTENING_FLOOR = 100;
  /** SkyMosaic.cameraScaleFloor: the lowest top-of-scale `cameraScale` gives [counts above dark]. */
  const CAMERA_SCALE_FLOOR = 3000;
  /** SkyMosaic.regoRayleighsScale: UCalgary's (0, 5000) R. */
  const REGO_RAYLEIGHS_SCALE = 5000;

  /** SkyMosaic.stepped: `want` rounded up to a step, or `previous` while `want` is at most 10% above it and at least
   *  two-thirds of it. */
  function stepped(want, previous) {
    if (previous != null && want <= previous * 1.1 && want >= previous / 1.5) return previous;
    const s = SCALE_STEPS.find((x) => x >= want);
    return s ?? SCALE_STEPS[SCALE_STEPS.length - 1];
  }

  /** SkyMosaic.stretchTop: the top of the automatic stretch, the brightest camera's 99.5th percentile above 10°. It is
   *  at least `floor`, rounded up to a step, and the previous one is kept as `stepped` keeps one. */
  function stretchTop(highs, previous = null, floor) {
    const h = highs.filter((x) => isNum(x) && x > 0);
    if (!h.length) return previous ?? floor;
    return stepped(Math.max(floor, Math.max(...h)), previous);
  }
  /** SkyMosaic.easedTop: a stretch's top while tiles are played, `minutes` of data after one that had it at `held`: raised at once, and lowered
   *  by a tenth a minute (to the nearest `grain`). A tile's brightest grays stand for its counts only roughly, and a top that followed them
   *  minute by minute would flicker. Until 2026-12-22 it was held while it was not 1.8 times too high, and then let go in one step. */
  const easedTop = (top, held, minutes, grain = 100) => Math.max(top, Math.round(held * 0.9 ** Math.max(0, minutes) / grain) * grain);

  /** SkyMosaic.softening: the softening of the automatic stretch. It is the median over cameras of each one's median
   *  sky above 10° (element n/2 of the sorted list), at least `floor`, to the nearest step (in log). The previous one
   *  is kept while the new one is within 1.5× of it. */
  function softening(medians, previous = null, floor) {
    const h = medians.filter((x) => isNum(x) && x > 0).sort((a, b) => a - b);
    if (!h.length) return previous ?? floor;
    const want = Math.max(floor, h[Math.trunc(h.length / 2)]);
    if (previous != null && want <= previous * 1.5 && want >= previous / 1.5) return previous;
    let best = SOFTENING_STEPS[0];
    for (const s of SOFTENING_STEPS) if (Math.abs(Math.log(s / want)) < Math.abs(Math.log(best / want))) best = s;
    return best;
  }

  /** SkyMosaic.commonScale: one brightness scale for every camera of a network. It is the upper quartile over the
   *  cameras of each one's 99.5th percentile, rounded up to a step, and kept as `stepped` keeps one. */
  function commonScale(highs, previous = null, floor = 1000) {
    const h = highs.filter((x) => isNum(x) && x > 0).sort((a, b) => a - b);
    if (!h.length) return previous ?? floor;
    const x = 0.75 * (h.length - 1);
    const i = Math.trunc(x), f = x - i;
    const q = i + 1 < h.length ? h[i] * (1 - f) + h[i + 1] * f : h[i];
    return stepped(Math.max(floor, q), previous);
  }

  /** SkyMosaic.cameraScale: a THEMIS camera's own scale, its 99.5th percentile above dark rounded up to a step. It is
   *  never below 3000 counts, and kept as `commonScale` keeps one. */
  const cameraScale = (high, previous = null) => commonScale([high], previous, CAMERA_SCALE_FLOOR);

  /** SkyMosaic.regoScale: the automatic top of the calibrated REGO scale [R], one for every camera. It is UCalgary's
   *  5000 R, raised on a bright night to the brightest camera's 99.5th percentile, rounded up to a step. */
  const regoScale = (highs, previous = null) => stretchTop(highs, previous, REGO_RAYLEIGHS_SCALE);

  // ───────────────────────── raw frames ─────────────────────────
  /** SkyMosaic.darkLevel: the dark level [counts], the median of the means of the frame's four corner boxes (`box`
   *  pixels square), all outside the sky circle. UCalgary uses the top-left 5 × 5 box; the median of four is the same
   *  on a clean frame and is not lifted by one moonlit corner. null when the frame is too small. */
  function darkLevel(counts, w, h, box = 5) {
    if (!(w > 2 * box && h > 2 * box && counts.length === w * h)) return null;
    const mean = (y0, x0) => {
      let s = 0;
      for (let y = y0; y < y0 + box; y++) for (let x = x0; x < x0 + box; x++) s += counts[y * w + x];
      return s / (box * box);
    };
    const m = [mean(0, 0), mean(0, w - box), mean(h - box, 0), mean(h - box, w - box)].sort((a, b) => a - b);
    return (m[1] + m[2]) / 2;
  }

  /**
   * SkyMosaic.rawImage: a camera's raw frame → its image, or null.
   * - `raw` = {width, height, counts, exposureMs}, as from `parseFirstPGM`.
   * - `calibration` (REGO, optional) = {flat (w·h), rayleighsPerDNPerSecond}.
   * Each pixel is counts above the dark level, clamped at 0. With a calibration it is in rayleighs: × flat field
   * × R per DN per second ÷ exposure [s], UCalgary's steps. Pixels the flat field does not cover (zero there) are not
   * drawn.
   * Returns {image, dark, high, median, rayleighs, rim}: high and median are the 99.5th percentile and the median of the
   * sky above 10°; rim: the radius of the flat field's circle, as a share of the frame's width (0: without a calibration). null when the frame and the lookup are not the same size, or fewer than 64 sky pixels are above 10°.
   */
  function rawImage(raw, lookup, calibration = null) {
    const w = raw.width, h = raw.height;
    if (!(w === lookup.frameWidth && h === lookup.frameHeight && raw.counts.length === w * h
      && lookup.frameElevation.length === w * h)) return null;
    const dark = darkLevel(raw.counts, w, h);
    if (dark == null) return null;
    let gain = null, k = 1;
    const ms = raw.exposureMs;
    if (calibration && calibration.flat && calibration.flat.length === w * h && calibration.rayleighsPerDNPerSecond > 0
      && ms != null && ms > 0) {
      gain = calibration.flat;
      k = calibration.rayleighsPerDNPerSecond / (ms / 1000);
    }
    const rgba = new Float32Array(4 * w * h);
    const sky = new Float32Array(w * h);
    if (gain && calibration.rim === undefined) {
      let far = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (gain[y * w + x] > 0) far = Math.max(far, (x + 0.5 - w / 2) ** 2 + (y + 0.5 - h / 2) ** 2);
      calibration.rim = Math.sqrt(far) / w;
    }
    let n = 0;
    for (let i = 0; i < w * h; i++) {
      const e = lookup.frameElevation[i];
      if (e === 255) continue;
      let v = Math.max(0, raw.counts[i] - dark);
      if (gain) {
        // Outside the flat field's circle (zero there) the camera has no calibration: not drawn, rather than drawn as
        // 0 R (GILL's 2014 flat covers 208 px; its 2023 frames show sky to ~235 px).
        const g = Math.fround(gain[i]);
        if (!(g > 0 && Number.isFinite(g))) continue;
        v *= g * k;
      }
      rgba[4 * i] = v;
      rgba[4 * i + 3] = 1;
      if (e >= SCALE_ELEVATION_DEG) sky[n++] = v;
    }
    if (n < 64) return null;
    const s = sky.subarray(0, n).sort();
    const high = s[Math.min(n - 1, Math.trunc(n * 0.995))];
    return { image: makeImage(w, h, rgba), dark, high, median: s[Math.trunc(n / 2)], rayleighs: gain != null, rim: gain ? calibration.rim : 0 };
  }

  // ───────────────────────── montage tiles ─────────────────────────
  /** MontageLayout.tileRect: the pixel rect {x, y, width, height} (origin top-left) of `minute` in a montage
   *  `width` × `height` px: 60 tiles on a 10 × 6 grid, row-major, minute 0 first. null outside 0…59. */
  function tileRect(minute, width, height) {
    if (!(Number.isInteger(minute) && minute >= 0 && minute < 60 && width >= 10 && height >= 6)) return null;
    const tw = Math.trunc(width / 10), th = Math.trunc(height / 6);
    return { x: (minute % 10) * tw, y: Math.trunc(minute / 10) * th, width: tw, height: th };
  }

  /**
   * SkyImageFrame.Camera: the montage tiles' HH:MM stamp boxes, as fractions of the tile (from inclusive, to
   * exclusive), measured by the app:
   * - THEMIS: 64-px tiles, rows 50–63 × columns 12–47.
   * - SMILE: 83-px RGB tiles, the lit pixels with a 2-px margin.
   * - REGO: 64-px tiles. The stamp moved with UCalgary's 2025 pipeline; the two boxes are its candidates, and
   *   `resolvedCamera` picks the montage's own.
   * - TREx RGB: 83 × 72-px RGB tiles. The stamp is on rows 53–61, and on 54–63 in YKNF's montages of 2023 (its lowest row was
   *   left in until 2026-12-21, as white dots under the digits).
   * `greenChannel` means brightness is the green channel. The gray → counts curves of SkyImageFrame are not part of
   * the mosaic and are not here.
   */
  const MontageCamera = Object.freeze({
    themis: { stampRows: [50 / 64, 64 / 64], stampCols: [12 / 64, 48 / 64], greenChannel: false, stampCandidates: [] },
    smile: { stampRows: [62 / 83, 75 / 83], stampCols: [20 / 83, 58 / 83], greenChannel: true, stampCandidates: [] },
    rego: { stampRows: [44 / 64, 64 / 64], stampCols: [11 / 64, 43 / 64], greenChannel: false,
      stampCandidates: [{ rows: [55 / 64, 64 / 64], cols: [12 / 64, 40 / 64] }, { rows: [44 / 64, 55 / 64], cols: [11 / 64, 43 / 64] }] },
    trexRGB: { stampRows: [51 / 72, 64 / 72], stampCols: [19 / 83, 57 / 83], greenChannel: true, stampCandidates: [] },
  });

  /** The montage camera of `network` (MontageCamera), or null for a network with no montage. */
  const cameraSpec = (network) => MontageCamera[network] ?? null;

  /**
   * KeogramPixels.init(imageData:greenChannel:): a decoded montage's RGBA (a canvas's ImageData.data: Uint8Array or
   * Uint8ClampedArray, 4 per pixel, top row first) → the montage {width, height, gray, peak, rgb} the montage
   * functions take.
   * - For a network read by its green channel (TREx RGB, SMILE): gray is the green channel and rgb the R, G, B
   *   (3 per pixel). peak, the app's brightest channel, is null: nothing here reads it, and it was 0.4 MB a montage.
   * - Otherwise (THEMIS, REGO): gray is the luminance, and peak and rgb are null. Their montages are gray JPEGs, so
   *   R = G = B and gray is exact. The app draws into a CoreGraphics gray context; for a color image this uses
   *   Rec. 601 luma, which may differ from CoreGraphics by a level.
   * Returns null for an empty or oversized image or too few bytes.
   */
  function montagePixels(rgba, w, h, network) {
    if (!(w > 0 && h > 0 && w * h <= 4 << 20 && rgba && rgba.length >= 4 * w * h)) return null;
    const n = w * h, gray = new Uint8Array(n);
    const spec = cameraSpec(network);
    if (spec && spec.greenChannel) {
      const rgb = new Uint8Array(3 * n);
      for (let i = 0; i < n; i++) {
        const r = rgba[4 * i], g = rgba[4 * i + 1], b = rgba[4 * i + 2];
        gray[i] = g;
        rgb[3 * i] = r; rgb[3 * i + 1] = g; rgb[3 * i + 2] = b;
      }
      return { width: w, height: h, gray, peak: null, rgb };
    }
    for (let i = 0; i < n; i++) {
      const r = rgba[4 * i], g = rgba[4 * i + 1], b = rgba[4 * i + 2];
      gray[i] = r === g && g === b ? r : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    }
    return { width: w, height: h, gray: network === "themis" ? withoutEmpties(gray, w, h) : gray, peak: null, rgb: null };
  }
  /** The grays of a THEMIS montage as they would be without its empty minutes. A gray is a pixel's rank in the hour, the empty tiles ranked
   *  with the pictures: in an hour half written they held every rank from 113 to 245, the sky below and the Moon's glare at white
   *  (GAKO, 2026-12-22 05 UT, 31 of 60 empty). Their share is taken out of the ranks; the empty tiles stay as they are. */
  function withoutEmpties(gray, W, H) {
    const tiles = Array.from({ length: 60 }, (_, m) => tileRect(m, W, H)), empty = tiles.map(r => !!r && isFlatWhite(gray, W, r.x, r.y, r.width, r.height)), k = empty.filter(Boolean).length;
    if (!k || k === 60) return gray;
    const first = tiles[empty.indexOf(true)], own = gray[(first.y + (first.height >> 1)) * W + first.x + (first.width >> 1)], share = k / 60, top = 255 * (own / 255 - share) / (1 - share);
    if (!(top > 0)) return gray;                            // (not ranks)
    const table = Uint8Array.from({ length: 256 }, (_, g) => Math.round(g < own ? Math.min(top, g / (1 - share)) : Math.max(top, 255 * (g / 255 - share) / (1 - share)))), out = Uint8Array.from(gray);
    tiles.forEach((r, m) => { if (r && !empty[m]) for (let y = r.y; y < r.y + r.height; y++) for (let x = r.x; x < r.x + r.width; x++) out[y * W + x] = table[gray[y * W + x]]; });
    return out;
  }

  /** SkyImageFrame.Camera.isStamp: whether tile pixel (r, c) of a w × h tile is in the stamp's box. */
  function isStamp(camera, r, c, w, h) {
    const fr = r / h, fc = c / w;
    return fr >= camera.stampRows[0] && fr < camera.stampRows[1] && fc >= camera.stampCols[0] && fc < camera.stampCols[1];
  }

  /** SkyImageFrame.Camera.resolved(for:): `camera` with the stamp box `montage` actually has, for a camera whose
   *  montages have moved it. The stamp alternates white and black from minute to minute and the sky does not. Each
   *  candidate is scored by the mean over its pixels of |even-minute mean − odd-minute mean|. The best box is taken
   *  when it stands out (≥ 5 gray and 4× the next); otherwise the camera is used as it is. */
  function resolvedCamera(camera, montage) {
    const cands = camera.stampCandidates || [];
    const W = montage.width, H = montage.height;
    if (!(cands.length > 1 && montage.gray.length === W * H && W % 10 === 0 && H % 6 === 0)) return camera;
    const w = W / 10, h = H / 6;
    const scores = [];
    for (const box of cands) {
      const r0 = Math.ceil(box.rows[0] * h), r1 = Math.min(h, Math.ceil(box.rows[1] * h));
      const c0 = Math.ceil(box.cols[0] * w), c1 = Math.min(w, Math.ceil(box.cols[1] * w));
      if (!(r1 > r0 && c1 > c0)) { scores.push(0); continue; }
      const even = new Float64Array((r1 - r0) * (c1 - c0)), odd = new Float64Array(even.length);
      for (let m = 0; m < 60; m++) {
        const y0 = Math.trunc(m / 10) * h, x0 = (m % 10) * w;
        let k = 0;
        for (let r = r0; r < r1; r++) {
          for (let c = c0; c < c1; c++) {
            const v = montage.gray[(y0 + r) * W + x0 + c];
            if (m % 2 === 0) even[k] += v; else odd[k] += v;
            k++;
          }
        }
      }
      let sum = 0;
      for (let k = 0; k < even.length; k++) sum += Math.abs(even[k] - odd[k]) / 30;
      scores.push(sum / even.length);
    }
    const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
    const best = scores[order[0]], next = scores[order[1]];
    if (!(best >= 5 && best >= 4 * next)) return camera;
    const box = cands[order[0]];
    return { stampRows: box.rows, stampCols: box.cols, greenChannel: camera.greenChannel, stampCandidates: [] };
  }

  /** Whether a tile's `n` grays, of this sum and sum of squares, are those of a minute that was not imaged: flat and not dark. TREx and
   *  SMILE leave it white. In a THEMIS montage, whose grays are ranks within the hour, it was 252 to 255 in 2023 and 2024, and 240 and 245 in
   *  the hours being written on 2026-12-22 (until then the rule was 250 or more, and GAKO's empty minute was drawn as a sky full of light).
   *  It ranks as 32,767 counts, so under moonlit cloud it can fall below 128, which was the rule until later that day. No picture is that
   *  flat: outside the lens's circle it is black. */
  const isEmptyTile = (sum, sq, n) => sum / n >= 64 && sq / n - (sum / n) ** 2 < 4;
  function isFlatWhite(gray, W, x0, y0, w, h) {
    let sum = 0, sq = 0;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { const g = gray[(y0 + r) * W + x0 + c]; sum += g; sq += g * g; }
    return isEmptyTile(sum, sq, w * h);
  }

  /** SkyMosaic.stampStrokeThreshold: a stamp pixel is a digit stroke when it differs from the same pixel of the
   *  neighboring minute by more than this in any channel [gray]. */
  const STAMP_STROKE_THRESHOLD = 30;
  /** SkyMosaic.stampHaloThreshold: twice, the strokes grow into the box pixels beside them that differ by more than
   *  this [gray] (JPEG's halo). */
  const STAMP_HALO_THRESHOLD = 12;

  /**
   * SkyMosaic.stampStrokes: the time stamp's digit strokes in `minute`'s tile, per tile pixel, as a Uint8Array
   * (1 = a stroke; only the stamp's box is tested).
   * - The digits are white on even minutes and black on odd ones in all four networks' montages, and the sky changes
   *   little in a minute. A stroke is therefore a pixel that differs from the neighboring minute by more than 30 gray
   *   in any channel.
   * - Then two passes grow the strokes into their JPEG halo.
   * - `montage` = {width, height, gray: Uint8Array} and `rgb` (3 per pixel) or null.
   * - Returns null when neither neighboring minute was imaged.
   */
  function stampStrokes(montage, minute, camera, rgb) {
    const rect = tileRect(minute, montage.width, montage.height);
    if (!rect) return null;
    const w = rect.width, h = rect.height, x0 = rect.x, y0 = rect.y, W = montage.width, gray = montage.gray;
    for (const other of [minute - 1, minute + 1]) {
      if (!(other >= 0 && other < 60)) continue;
      const o = tileRect(other, W, montage.height);
      if (!o || o.width !== w || o.height !== h) continue;
      const ox = o.x, oy = o.y;
      if (isFlatWhite(gray, W, ox, oy, w, h)) continue;
      const diff = new Int32Array(w * h).fill(-1);         // -1: outside the box
      for (let r = 0; r < h; r++) {
        for (let c = 0; c < w; c++) {
          if (!isStamp(camera, r, c, w, h)) continue;
          const a = (y0 + r) * W + x0 + c, b = (oy + r) * W + ox + c;
          let d = Math.abs(gray[a] - gray[b]);
          if (rgb) for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(rgb[3 * a + k] - rgb[3 * b + k]));
          diff[r * w + c] = d;
        }
      }
      let out = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) out[i] = diff[i] > STAMP_STROKE_THRESHOLD ? 1 : 0;
      for (let pass = 0; pass < 2; pass++) {
        const grown = out.slice();
        for (let i = 0; i < w * h; i++) {
          if (out[i] || !(diff[i] > STAMP_HALO_THRESHOLD)) continue;
          const r = Math.trunc(i / w), c = i % w;
          outer: for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const rr = r + dr, cc = c + dc;
              if (rr >= 0 && rr < h && cc >= 0 && cc < w && out[rr * w + cc]) { grown[i] = 1; break outer; }
            }
          }
        }
        out = grown;
      }
      return out;
    }
    return null;
  }

  /** SkyMosaic.fillStrokes: fills `pixels` (alpha 0 in a w × h RGBA image) from the drawn pixels around them, a ring
   *  at a time. Each pass sets every pixel with a drawn neighbor to the mean of its drawn neighbors (sides weight 1,
   *  corners 0.7). A pixel with no drawn pixel within 16 passes stays out. In place; Float arithmetic as in Swift. */
  function fillStrokes(rgba, w, h, pixels) {
    const f = Math.fround, corner = f(0.7);
    let left = Array.from(pixels);
    for (let pass = 0; pass < 16; pass++) {
      if (!left.length) continue;
      const done = [], still = [];
      for (const i of left) {
        const r = Math.trunc(i / w), c = i % w;
        let a0 = 0, a1 = 0, a2 = 0, ws = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const rr = r + dr, cc = c + dc;
            if (!(rr >= 0 && rr < h && cc >= 0 && cc < w)) continue;
            const o = 4 * (rr * w + cc);
            if (!(rgba[o + 3] > 0.5)) continue;
            const k = dr === 0 || dc === 0 ? 1 : corner;
            a0 = f(a0 + f(k * rgba[o])); a1 = f(a1 + f(k * rgba[o + 1])); a2 = f(a2 + f(k * rgba[o + 2])); ws = f(ws + k);
          }
        }
        if (ws > 0) done.push([i, f(a0 / ws), f(a1 / ws), f(a2 / ws)]); else still.push(i);
      }
      if (!done.length) break;
      for (const [i, x, y, z] of done) { rgba[4 * i] = x; rgba[4 * i + 1] = y; rgba[4 * i + 2] = z; rgba[4 * i + 3] = 1; }
      left = still;
    }
  }

  /**
   * SkyMosaic.montageImage: `minute`'s montage tile → the camera's image, drawn as UCalgary rendered it (gray, or the
   * RGB the montage carries when `color`), or null.
   * - Pixels off the sky are not drawn.
   * - The stamp's digit strokes are filled from the sky around them. With no imaged neighboring minute to find them,
   *   the whole box is left out.
   * - `montage` = {width, height, gray: Uint8Array, rgb?: Uint8Array (3 per pixel)}; `camera` is from MontageCamera.
   * - null when the montage does not hold the minute, the minute was not imaged (a flat white tile), or fewer than 64
   *   pixels are drawn.
   */
  function montageImage(montage, minute, camera, lookup, color) {
    const W0 = montage.width, H0 = montage.height;
    const rect = tileRect(minute, W0, H0);
    if (!rect || montage.gray.length !== W0 * H0) return null;
    const w = rect.width, h = rect.height, x0 = rect.x, y0 = rect.y;
    if (!(w > 0 && h > 0)) return null;
    const cam = resolvedCamera(camera, montage);
    const rgb = color && montage.rgb && montage.rgb.length === 3 * W0 * H0 ? montage.rgb : null;
    const strokes = stampStrokes(montage, minute, cam, rgb);
    let sum = 0, sq = 0, drawn = 0;
    const rgba = new Float32Array(4 * w * h);
    const toFill = [];
    const W = lookup.frameWidth, H = lookup.frameHeight;
    for (let r = 0; r < h; r++) {
      // The frame row under the tile row's center.
      const fy = Math.min(H - 1, Math.trunc((r + 0.5) * H / h));
      for (let c = 0; c < w; c++) {
        const at = (y0 + r) * W0 + x0 + c;
        const g = montage.gray[at];
        sum += g; sq += g * g;
        const fx = Math.min(W - 1, Math.trunc((c + 0.5) * W / w));
        if (lookup.frameElevation[fy * W + fx] === 255) continue;
        if (isStamp(cam, r, c, w, h)) {
          if (!strokes) continue;
          if (strokes[r * w + c]) { toFill.push(r * w + c); continue; }
        }
        const o = 4 * (r * w + c);
        if (rgb) { rgba[o] = rgb[3 * at]; rgba[o + 1] = rgb[3 * at + 1]; rgba[o + 2] = rgb[3 * at + 2]; } else rgba[o] = g;
        rgba[o + 3] = 1;
        drawn++;
      }
    }
    if (isEmptyTile(sum, sq, w * h)) return null;
    if (drawn < 64) return null;
    fillStrokes(rgba, w, h, toFill);
    return makeImage(w, h, rgba);
  }

  /** The gray that 95 % of a THEMIS tile's sky (16° of elevation and up) lies under. A gray is a rank within the hour: under TILE_BOTTOM the whole
   *  sky is at the bottom of the scale, a few grays apart, and nothing can be read from it (RANK, 2026-12-25 01:00 UT: grays of 10 to 24, drawn
   *  as white patches). The lowest of 3779 skies of 50 nights near full Moon was 110. */
  const TILE_BOTTOM = 64;
  function tileTop(image, lookup) {
    const d = geometry(lookup, image.width, image.height, "directions"), high = Math.sin(16 * DEG), v = [];
    for (let i = 0; i < image.width * image.height; i++) if (image.rgba[4 * i + 3] > 0 && d[3 * i + 2] >= high) v.push(image.rgba[4 * i]);
    return v.length < 64 ? 255 : nth(v, 0, v.length, Math.trunc(0.95 * v.length));
  }

  /** What the grays of a THEMIS montage stand for, as counts over the sky's median: the middle of 83 camera-hours, 2008 to 2024.
   *  UCalgary equalizes each montage's histogram over its hour: a gray is a rank among the hour's counts (the tenths of every montage
   *  lie at 25, 51, 76 … 229), so every camera-hour has a curve of its own (`MontageScale`). This one is for the grays past those a
   *  curve was measured at, and for an hour with nothing to measure one by. Until 2026-12-21 every hour was read at 195.7 grays to
   *  a decade of counts, as Helios does: the brightest 3 % of a sky came out at 0.37 to 0.99 of what the full frames hold, and
   *  with each hour's own curve at 0.85 to 1.19 (484 pairs of frames of one hour). */
  const MONTAGE_SHAPE = Float64Array.from({ length: 257 }, (_, g) => {
    const at = [[0, 0.12], [20, 0.19], [40, 0.28], [60, 0.38], [80, 0.52], [100, 0.69], [120, 0.80], [140, 0.88], [160, 0.98], [180, 1.07], [200, 1.30], [220, 1.71], [240, 2.62], [250, 3.86], [256, 6.2]];
    let j = 1;
    while (at[j][0] < g) j++;
    const [a, x] = at[j - 1], [b, y] = at[j];
    return x * Math.pow(y / x, (g - a) / (b - a));
  });
  /** "Only the light": each camera's own dark sky is taken out before the stretch, and what is left is added to the globe.
   *  1. The tiles' own dark level (`montageDark`), pixel by pixel: the level under which DARK_SHARE of the minutes lie, in two
   *     windows of 35 minutes of the hour's montage. It holds what is fixed in a camera's picture: town lights, the lens's
   *     falloff, the rim, moonlight. A curve by angle alone (2026-12-21, the first version) left those as rings and fringes
   *     around every disc while the timeline played, and took broad arcs for sky (FSMI, 2024-03-24 06:16 UT).
   *  2. The Moon and twilight change within the hour, so each window's level is carried to the minute on show by a model of what
   *     they add to a clear sky (`skyModel`), as far as the camera's own picture followed it (`followed`). Held instead, the level
   *     left a crescent of light on moonlit skies in the first and last quarter hour (LUCK, 2024-01-25: a third of the sky).
   *  3. A curve of what is left, by angle (`skyLevels`): the level that SKY_FLOOR_QUANTILE of the sky lies under, at
   *     SKY_FLOOR_NODES angles from the Moon where it is up, and from the zenith where it is not. It takes at most `slack` of
   *     the tiles' dark level.
   *  Aurora can last too, so a dark level counts as sky only up to what the sky without aurora can be (`skyMost`). Past that it
   *  is a lamp or aurora that lasted. A lamp is steady and small; aurora is neither (quiet and storm nights, 2026-12-21: lamps
   *  flicker by 2–11 % within the half hour and move by 4 % between the two windows, aurora by 20–70 % and 10–75 %). So it is
   *  taken as far as the pixel's light was steady, and what half of the sky at that elevation holds as well is left
   *  (`capDark`). Under a sky UCalgary's classifier is sure is cloudy there is no such limit: town light on cloud can be anything.
   *  In twilight, what is left is drawn only where it stands well over what twilight can hold (`lessDusk`).
   *  The scale's top is never under LIGHT_TOP, so a quiet night's noise is not drawn as light. Cloudy cameras are drawn at
   *  CLOUDY_GAIN of their brightness: what is left of them is cloud. */
  const LIGHT_TOP = Object.freeze({ counts: 4000, rayleighs: 1500, color: 60, regoTile: 60 }), CLOUDY_GAIN = 0.4;
  /** Light that UCalgary's classifier has no verdict on stays under this share of full brightness: with the veil that marks a camera's sky and the night
   *  map under it, under 100 of 255. All of a white-light camera's (gray pictures do not tell cloud from aurora for certain: moonlit cloud over SNKQ was the brightest light on the
   *  globe on 2026-12-25 at 07:48 UT), all of a REGO camera's (one red line has no color to tell them by: the Moon in RESU's lens was drawn at full
   *  brightness on 2026-12-24 at 07:30 UT), and what of a color camera's has not aurora's color (`auroraSpots`). The shader holds it, for each pixel
   *  before anything is blended (js/leo-sky-gl.js `judged`), so that nothing that comes before can break it. */
  const UNJUDGED_TOP = 0.3;
  /** REGO's palette, gist_heat, draws a brightness x at a red of HEAT_RED · x. So the cap on the brightness that keeps that red under UNJUDGED_TOP. */
  const HEAT_RED = 1.5, UNJUDGED_RED = UNJUDGED_TOP / HEAT_RED;
  /** A brightness of 0 to 1 pressed under `cap`: x / (1 + x (1/cap − 1)). Faint light stays as it is, and brighter light is still brighter: an arc
   *  keeps its form, where one cut off at the cap would be an even patch. */
  const underCap = (x, cap = UNJUDGED_TOP) => x / (1 + x * (1 / cap - 1));
  const SKY_FLOOR_QUANTILE = Object.freeze({ dark: 0.35, moonlit: 0.5 }), SKY_FLOOR_NODES = 12;
  /** The sky without aurora, in each unit the pictures come in (a color tile's three channels in turn). Measured 2026-12-21 on
   *  tiles and frames of camera-hours UCalgary's classifier calls clear.
   *  `dark`: the most it holds overhead with no Moon, twilight or cloud. Nine in ten pixels above 40° lie under 340–670 counts
   *  (THEMIS, six sites), 0–25 of 255 (TREx RGB, seven; the 25 is snow on FSMI's dome), 0–17 (SMILE, seven), 8–25 (REGO's
   *  tiles, five) and 8–275 R in the median.
   *  `far`, `near`, `fall`: what a full Moon overhead adds, in the middle of the cameras measured, θ degrees from it:
   *  far · (1 + cos² θ) + near · exp(−θ / fall), over LunarSky.moonlight. From 46 camera-hours of five full Moons (2023-02-05 to
   *  2024-02-24); the brightest cameras hold 1.5 times as much, GILL's TREx RGB 1.6. SMILE's is from one, GILL 2025-03-13.
   *  `dusk`, `duskMost`: what twilight adds overhead with the Sun 12° down, in the middle and at most; `duskOf` is how it fades, and
   *  `duskShape` how it lies over the sky. From 65 clear dusks and dawns without a Moon (THEMIS, nine sites) and 46 of TREx RGB (seven),
   *  2022-02 to 2024-01, each less the same night's sky with the Sun 20.5° down; REGO's from 36.
   *  `cap`: a tile's level is never allowed up to its white. */
  const SKY = Object.freeze({
    counts:    { dark: [800], far: [7000], near: [150000], fall: 13, dusk: [600], duskMost: [1300], cap: Infinity },
    rayleighs: { dark: [400], far: [3200], near: [58000], fall: 9.5, dusk: [120], duskMost: [220], cap: Infinity },
    color:     { dark: [14, 14, 14], far: [72, 158, 270], near: [484, 400, 0], fall: 12, dusk: [3, 8, 32], duskMost: [7, 20, 60], cap: 240 },
    smile:     { dark: [14, 14, 14], far: [115, 135, 135], near: [2600, 2600, 2600], fall: 12.5, dusk: [3, 8, 32], duskMost: [7, 20, 60], cap: 240 },
    regoTile:  { dark: [25], far: [102], near: [1000], fall: 15.5, dusk: [5], duskMost: [10], cap: 240 },
  });
  /** How many times the middle camera's moonlit sky a camera's may be. */
  const MOON_MOST = 1.6;
  /** The Moon's own glare: nothing is drawn within MOON_GLARE[0]° of it, everything past MOON_GLARE[1]°, and the levels
   *  leave it out. (It moves 9° in a window of the tiles' dark level, so its glare is not wholly in that level.) Low in the sky
   *  cloud and haze near it are lit as well: at 10° of elevation the glare reaches MOON_LOW° farther, from 30° up no farther
   *  (LUCK, 2024-03-24 06:10 UT: a bank of cloud on the horizon, 35° from the Moon, was the brightest thing drawn). */
  const MOON_GLARE = Object.freeze([12, 35]), MOON_LOW = 25;
  /** Where a camera's lens and dome show the Moon again, on the line through the Moon and the zenith: [the zenith angle there over the
   *  Moon's own (negative: across from the Moon), the radius left out in degrees, everything drawn GHOST_FADE° farther]. THEMIS's is a
   *  disc with a bright rim across from the Moon, 10–14° in radius (ATHA, FSIM, GILL, INUV, KIAN, TALO and TPAS, 2022 to 2024): the brightest
   *  white light of a moonlit night until 2026-12-21. REGO's at LUCK are two (2023-12-27 and 2024-01-25); its other cameras, TREx RGB
   *  and SMILE show none. */
  const GHOSTS = Object.freeze({ themis: [[-1.04, 14]], "rego:luck": [[-1.65, 12], [2.4, 16]] }), GHOST_FADE = 6;
  /** Those places in the station's sky with the Moon at `moon` (east, north, up): [east, north, up, radius in degrees] each, two at most. */
  function ghosts(network, site, moon) {
    const list = moon && (GHOSTS[`${network}:${site}`] || GHOSTS[network]) || [], z = moon ? Math.acos(clamp(moon[2], -1, 1)) : 0, h = moon ? Math.hypot(moon[0], moon[1]) || 1 : 1;
    return list.filter(([k, r]) => Math.abs(k * z) < 90 * DEG + r * DEG).map(([k, r]) => [moon[0] / h * Math.sin(k * z), moon[1] / h * Math.sin(k * z), Math.cos(k * z), r]);
  }
  /** How much of the light toward `dir` is drawn beside those places (`list`), with a glare of the strength `w` (the shader's `spared`). */
  const spared = (dir, list, w) => list.reduce((f, g) => f * (1 - w * (1 - rise(g[3], g[3] + GHOST_FADE, Math.acos(clamp(dir[0] * g[0] + dir[1] * g[1] + dir[2] * g[2], -1, 1)) / DEG))), 1);
  /** The strength of the Moon's glare, 0 to 1: nothing under a tenth lit, all from 40 %; and it comes in as the Moon climbs from −1° to
   *  5° (`up`: the sine of its elevation; until 2026-12-21 a sector of the sky went blank in the minute it rose). */
  const glareOf = (lit, up) => Math.max(0, Math.min(1, (lit - 0.1) / 0.3)) * rise(-1, 5, Math.asin(clamp(up, -1, 1)) / DEG);
  /** How gray a color camera's moonlit sky is (`dark`, its dark level) beside a clear one: its red over blue against `most`'s, which four
   *  fifths of the sky exceed. The Moon lights a clear sky blue, and cloud, haze and snow on the dome gray. Of 13 camera-hours with a
   *  verdict of clear, the storm of 2024-03-24 among them, none was over 1.10; PINA under a snowed-in dome, 2026-12-22 04–06 UT, 1.45 to
   *  1.75. null with fewer than 64 pixels above 20° and 15° from the Moon. */
  const MOONLIT_GRAY = Object.freeze([1.15, 1.45]);                                  // from not cloud to cloud, by that measure
  function moonlitGray(dark, most, at) {
    const v = [], d = dark.rgba, near = 256 * Math.sin(15 * DEG / 2);
    for (let i = 0; i < dark.width * dark.height; i++) if (dark.elevation[i] >= 20 && d[4 * i + 3] > 0 && at.half[i] > near) v.push((d[4 * i] / most[3 * i]) / Math.max(1e-3, d[4 * i + 2] / most[3 * i + 2]));
    return v.length < 64 ? null : nth(v, 0, v.length, Math.trunc(v.length / 5));
  }
  /** How surely a moonlit color sky is cloud or haze, 0 to 1, by its tile alone: its middle (above 20° and 20° from the Moon) is brighter than
   *  a clear sky can be (`most`) in all three channels at once, where aurora leaves one of them low; or a good part of it is at white
   *  (`white`: tileSky's `saturated`). Beside UCalgary's verdicts, every five minutes of 12 moonlit hours of 2023 to 2026, it is a half or
   *  more for 350 of 442 cloudy tiles and 3 of 251 clear ones. (Until 2026-12-22 only 30 % at white counted: 257 and 1, and RANK's overcast went
   *  from dark to a bright orange when its share fell to 29 %.) */
  const CLOUD_OVER = Object.freeze([0.95, 1.05]), CLOUD_WHITE = Object.freeze([0.2, 0.35]);
  function moonlitCloud(image, elevation, most, at, white) {
    const n = image.width * image.height, px = image.rgba, near = 256 * Math.sin(20 * DEG / 2), v = [0, 1, 2].map(() => new Float32Array(n));
    let m = 0;
    if (elevation.length === n) for (let i = 0; i < n; i++) if (elevation[i] >= 20 && px[4 * i + 3] > 0 && at.half[i] > near) { for (let q = 0; q < 3; q++) v[q][m] = px[4 * i + q] / most[3 * i + q]; m++; }
    const over = m < 64 ? 0 : rise(...CLOUD_OVER, Math.min(...v.map(a => nth(a, 0, m, m >> 1))));
    return Math.max(over, rise(...CLOUD_WHITE, white));
  }
  /** How surely aurora, and not cloud, fills a moonlit color sky, 0 to 1: the share of it (20° above the horizon and from the Moon) that holds more
   *  green than red over a clear moonlit sky, by a tenth, and `moved`, how much the hour's tiles changed. Moonlit cloud adds as much red as
   *  green or more. Three storms laid over seven moonlit nights: 75 of 325 camera-minutes in clear air were taken for cloud, and with this
   *  22; of 363 cloudy ones 32 fewer are told. Or as much of it holds green light that its `dark` level does not: aurora of ten minutes over a sky
   *  that did not move else (GILL, 2026-04-02 06:16 UT). (Until 2026-12-22 a storm under a full Moon came out gray at 2 to 11 % of its brightness where
   *  no verdict said that the sky was clear.) */
  const AURORA_GREEN = Object.freeze([0.2, 0.4]), AURORA_MOVED = Object.freeze([0.1, 0.25]);
  function moonlitAurora(image, elevation, most, at, moved, dark = null) {
    const n = image.width * image.height, px = image.rgba, near = 256 * Math.sin(20 * DEG / 2), was = dark && dark.rgba.length === 4 * n ? dark.rgba : null;
    let m = 0, green = 0, lit = 0;
    if (elevation.length === n) for (let i = 0; i < n; i++) {
      if (!(elevation[i] >= 20 && px[4 * i + 3] > 0 && at.half[i] > near)) continue;
      const over = (q) => px[4 * i + q] - 7 - (Math.min(239, most[3 * i + q]) - 14 * at.low[i]) / MOON_MOST, g = over(1);
      m++; if (g > 6 && g > 1.12 * over(0)) green++;
      // (light that came within the hour: over the sky's own dark level, cloud that comes in is gray, and aurora of a few minutes is green; nothing is
      // told where red or blue is at white, and has no room to show it)
      if (was && px[4 * i] < 248 && px[4 * i + 2] < 248) { const e = (q) => px[4 * i + q] - was[4 * i + q], x = e(1); if (x > 8 && x > 1.12 * e(0) && x > 1.1 * e(2)) lit++; }
    }
    return m < 64 ? 0 : Math.max(rise(...AURORA_GREEN, green / m) * rise(...AURORA_MOVED, moved), rise(...AURORA_GREEN, lit / m));
  }
  /** How much a sky moved in all, above 20°: the mean of its dark level's `moved` (`steadied`), 0 to 1. */
  function movedMean(dark) {
    let sum = 0, m = 0;
    for (let i = 0; i < dark.width * dark.height; i++) if (dark.elevation[i] >= 20 && dark.rgba[4 * i + 3] > 0) { sum += dark.rgba[4 * i + 3] - 1; m++; }
    return m > 0 ? sum / m : 0;
  }
  /** 20 bright stars over northern North America: [right ascension in hours, declination in degrees, magnitude], J2000. */
  const STARS = Object.freeze([[6.7525, -16.716, -1.46], [14.261, 19.182, -0.05], [18.6156, 38.784, 0.03], [5.2782, 45.998, 0.08], [5.2423, -8.202, 0.13], [7.655, 5.225, 0.34], [5.9195, 7.407, 0.42], [19.8464, 8.868, 0.76], [4.5987, 16.509, 0.86], [13.4199, -11.161, 0.97],
    [7.7553, 28.026, 1.14], [20.6905, 45.28, 1.25], [10.1395, 11.967, 1.4], [7.5767, 31.888, 1.58], [5.4189, 6.35, 1.64], [5.4382, 28.608, 1.65], [12.9005, 55.96, 1.77], [11.0621, 61.751, 1.79], [3.4054, 49.861, 1.79], [13.7923, 49.313, 1.86]]);
  // the places each star is held against: this far beside its own, along its parallel and in declination [°]
  const STARS_BESIDE = Object.freeze([-14, -9, 9, 14].flatMap(a => [-9, 0, 9].map(b => [a, b])));
  /** How far a point stands over its surroundings, every other minute of an hour, where the stars are and beside them: the brightest of 3 × 3 pixels less
   *  the middle one of the 16 around them. `tiles`: 60 pictures of S.montageImage or null. → 30 lists, a place a star and STARS_BESIDE; NaN where
   *  nothing is seen or the star stands under 25°. 5 ms. */
  function starPoints(tiles, lookup, hour) {
    const n = STARS.length, la = lookup.siteLatDeg * DEG, sl = Math.sin(la), cl = Math.cos(la), ring = new Float32Array(16), places = [[0, 0], ...STARS_BESIDE].flatMap(([a, b]) => STARS.map(([h, dec]) => {
      let ra = h * 15 + a / Math.max(0.3, Math.cos(dec * DEG)), de = dec + b;
      if (de > 89.9) { de = 180 - de; ra += 180; }
      return [ra * DEG, Math.sin(de * DEG), Math.cos(de * DEG)];
    }));
    return Array.from({ length: 30 }, (_, j) => {
      const image = tiles[2 * j], out = new Float32Array(places.length).fill(NaN);
      if (!image) return out;
      const w = image.width, h = image.height, px = image.rgba, turn = gmst(hour + 2 * j * 60e3) + lookup.siteLonDeg * DEG;
      places.forEach(([ra, sd, cd], k) => {
        const ha = turn - ra, up = sl * sd + cl * cd * Math.cos(ha), at = up > 0.42262 ? frameAt(lookup, [-cd * Math.sin(ha), sd * cl - cd * Math.cos(ha) * sl, up]) : null;
        if (!at) return;
        const x = Math.floor(at.u * w), y = Math.floor(at.v * h);
        if (x < 2 || y < 2 || x > w - 3 || y > h - 3) return;
        let core = 0, m = 0;
        for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const o = 4 * ((y + b) * w + x + a); if (!(px[o + 3] > 0)) return; if (Math.max(Math.abs(a), Math.abs(b)) === 2) ring[m++] = px[o]; else core = Math.max(core, px[o]); }
        ring.sort(); out[k] = core - (ring[7] + ring[8]) / 2;
      });
      return out;
    });
  }
  /** Whether stars are seen, from `points` (starPoints) between two minutes: the share of the places beside the stars that the stars' own stand over, the
   *  brighter ones counting more. 0.5 is chance, as under cloud; 0.65 and more, stars. (Against UCalgary's verdicts of 1,350 THEMIS camera-hours of 2011
   *  to 2026, it stands higher in a clear one than in a cloudy one 92 times in 100 with no Moon or a low one, and 78 with a high one.) */
  function starsSeen(points, from, to) {
    const n = STARS.length, v = [], mid = new Float32Array(points[0].length).fill(NaN);
    for (let k = 0; k < mid.length; k++) { v.length = 0; for (let j = Math.ceil(from / 2); j <= Math.min(29, to / 2); j++) if (points[j][k] === points[j][k]) v.push(points[j][k]); if (v.length >= 4) { v.sort((a, b) => a - b); mid[k] = (v[v.length >> 1] + v[(v.length - 1) >> 1]) / 2; } }
    const beside = mid.slice(n).filter(x => x === x);
    let sum = 0, all = 0, seen = 0;
    if (beside.length >= 20) for (let k = 0; k < n; k++) if (mid[k] === mid[k]) { let under = 0; for (const x of beside) under += x < mid[k] ? 1 : x === mid[k] ? 0.5 : 0; const weight = 10 ** (-0.4 * STARS[k][2]); sum += weight * under / beside.length; all += weight; seen++; }
    return seen >= 3 ? sum / all : 0.5;
  }
  /** What the tiles of a THEMIS camera's half hour say of aurora or cloud. A THEMIS picture is gray, and cloud under the Moon, over a town or in the
   *  light of the aurora itself is as bright in it, so what tells them apart is its form, how it moves, and whether the sky behind it is clear. Over the sky
   *  above 20°, and with the Moon up farther than 30° from it and off the places where the lens shows it again:
   *  - `fast`: how much its liveliest twentieth changed against the pictures two minutes before and after (gray(m−2) + gray(m+2) − 2·gray(m)),
   *    in the livelier minutes. Aurora flickers and jumps, cloud drifts.
   *  - `turns`: twice how much turned back within those minutes, up and down again or down and up. `fast` counts for TURNS times that at most: a sky that
   *    brightens once and stays bright does not flicker (cloud under the Moon over SNKQ, 2026-12-25 07:36 to 07:59 UT).
   *  - `slow`: how much the middle of the sky changed in a minute. Where all of it changes, cloud passes.
   *  - `nearMoon`: how the change in each spot goes with how near the Moon it is (a rank correlation, −1 to 1; 0 without one). Cloud changes most by the
   *    Moon.
   *  - `along`: whether what came lies along the magnetic east and west (1), as arcs do, or across (−1).
   *  - `ridges`: [minute, how sharp the ridges of what came are], every third minute. Arcs and rays are sharp, cloud is soft.
   *  - `rough`: how much a pixel differs from those around it: the grain of a dark sky, whose grays are ranks within the hour.
   *  - `low`: the gray the sky's middle goes back to. Cloud keeps the whole sky up.
   *  Takes `tiles`, 60 pictures of S.montageImage or null, and the window's first minute; `moon`: the Moon's direction in it, null when it is down.
   *  → those, `n`: the pictures it had, or null with fewer than DARK_MINUTES of them or too little sky. 5 ms. */
  const SIGNS_CENTERS = Object.freeze([15, 25, 35, 44]), AURORA_POLE = Object.freeze([80.7, -72.7]);           // (the geomagnetic pole, 2020 to 2025)
  function auroraSigns(tiles, first, lookup, network, moon) {
    const at = [];
    for (let m = first; m <= first + 30 && m < 60; m++) if (tiles[m]) at.push(m);
    if (at.length < DARK_MINUTES) return null;
    const last = at[at.length - 1], w = tiles[at[0]].width, h = tiles[at[0]].height, n = w * h, d = geometry(lookup, w, h, "directions"), around = moon ? ghosts(network[0], network[1], moon) : [], px = [], on = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (!(d[3 * i + 2] >= Math.sin(20 * DEG)) || !at.every(m => tiles[m].rgba[4 * i + 3] > 0)) continue;
      const to = (z) => d[3 * i] * z[0] + d[3 * i + 1] * z[1] + d[3 * i + 2] * z[2];
      if (moon && (to(moon) > Math.cos(30 * DEG) || around.some(z => to(z) > Math.cos((z[3] + 3) * DEG)))) continue;
      px.push(i); on[i] = 1;
    }
    const N = px.length;
    if (N < 150) return null;
    const gray = (m, i) => tiles[m].rgba[4 * i], part = (a, count, p) => nth(a, 0, count, Math.min(count - 1, Math.trunc(p * count))), of = (list, p) => (list.length ? part(Float32Array.from(list), list.length, p) : 0);
    const v = new Float32Array(N), fast = [], turns = [], slow = [];
    for (const m of at) {
      if (m < last && tiles[m + 1]) { px.forEach((i, j) => { v[j] = Math.abs(gray(m + 1, i) - gray(m, i)); }); slow.push(part(v, N, 0.5)); }
      if (m - 2 >= at[0] && m + 2 <= last && tiles[m - 2] && tiles[m + 2]) { px.forEach((i, j) => { v[j] = Math.abs(gray(m - 2, i) + gray(m + 2, i) - 2 * gray(m, i)); }); fast.push(part(v, N, 0.95));
        px.forEach((i, j) => { const x = gray(m - 2, i), y = gray(m, i), z = gray(m + 2, i); v[j] = 2 * Math.max(0, Math.min(y - x, y - z), Math.min(x - y, z - y)); }); turns.push(part(v, N, 0.95)); }
    }
    if (!fast.length) return null;
    // each spot's low level, and how far it goes up from it
    const base = new Float32Array(n), spread = new Float32Array(N), lows = new Float32Array(N), t = new Float32Array(at.length);
    px.forEach((i, j) => { for (let k = 0; k < at.length; k++) t[k] = gray(at[k], i); lows[j] = part(t, at.length, 0.1); base[i] = part(t, at.length, 0.3); spread[j] = part(t, at.length, 0.9) - lows[j]; });
    const ranks = (a) => { const id = Uint32Array.from({ length: N }, (_, j) => j).sort((x, y) => a[x] - a[y]), r = new Float32Array(N); for (let i = 0, j; i < N; i = j) { for (j = i; j < N && a[id[j]] === a[id[i]];) j++; for (let k = i; k < j; k++) r[id[k]] = (i + j) / 2; } return r; };
    let xy = 0, xx = 0, yy = 0;
    if (moon) { const ra = ranks(spread), rb = ranks(Float32Array.from(px, i => d[3 * i] * moon[0] + d[3 * i + 1] * moon[1] + d[3 * i + 2] * moon[2])); for (let j = 0; j < N; j++) { const a = ra[j] - N / 2, b = rb[j] - N / 2; xy += a * b; xx += a * a; yy += b * b; } }
    // the picture's own axes in zenith angle toward east and north, by least squares
    const east = new Float32Array(N), north = new Float32Array(N), mean = [0, 0, 0, 0], s = new Float64Array(7);
    px.forEach((i, j) => { const f = Math.acos(clamp(d[3 * i + 2], -1, 1)) / DEG / (Math.hypot(d[3 * i], d[3 * i + 1]) || 1); east[j] = f * d[3 * i]; north[j] = f * d[3 * i + 1]; [i % w, Math.trunc(i / w), east[j], north[j]].forEach((x, k) => { mean[k] += x / N; }); });
    px.forEach((i, j) => { const x = i % w - mean[0], y = Math.trunc(i / w) - mean[1], e = east[j] - mean[2], o = north[j] - mean[3]; [x * x, x * y, y * y, x * e, y * e, x * o, y * o].forEach((q, k) => { s[k] += q; }); });
    const det = s[0] * s[2] - s[1] * s[1], ex = (s[3] * s[2] - s[4] * s[1]) / det, ey = (s[4] * s[0] - s[3] * s[1]) / det, nx = (s[5] * s[2] - s[6] * s[1]) / det, ny = (s[6] * s[0] - s[5] * s[1]) / det;
    // the azimuth of the magnetic pole there, doubled: a line has no direction along itself
    const pole = 2 * magneticNorth(lookup), cp = Math.cos(pole), sp = Math.sin(pole);
    // the ridges of what came, every third minute, in the picture smoothed by 1 4 6 4 1 over the sky alone
    const K = [1, 4, 6, 4, 1], a = new Float32Array(n), b = new Float32Array(n), wa = new Float32Array(n), ridges = [], rough = [];
    const inner = px.filter(i => on[i - 1] && on[i + 1] && on[i - w] && on[i + w] && on[i - w - 1] && on[i - w + 1] && on[i + w - 1] && on[i + w + 1]), M = inner.length, sharp = new Float32Array(M), grain = new Float32Array(M);
    let lies = 0, all = 0;
    if (M < 100) return null;
    for (const m of at) {
      if ((m - at[0]) % 3) continue;
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { let q = 0, u = 0; for (let k = -2; k <= 2; k++) if (x + k >= 0 && x + k < w && on[i + k]) { q += K[k + 2] * (gray(m, i + k) - base[i + k]); u += K[k + 2]; } a[i] = q; wa[i] = u; }
      for (const i of px) { let q = 0, u = 0; for (let k = -2; k <= 2; k++) { const j = i + k * w; if (j >= 0 && j < n) { q += K[k + 2] * a[j]; u += K[k + 2] * wa[j]; } } b[i] = q / u; }
      inner.forEach((i, j) => {
        const p = b[i + 1] + b[i - 1] - 2 * b[i], c = b[i + w] + b[i - w] - 2 * b[i], e = (b[i + w + 1] - b[i + w - 1] - b[i - w + 1] + b[i - w - 1]) / 4, half = (p + c) / 2, u = Math.hypot((p - c) / 2, e), ridge = Math.max(0, u - half - Math.abs(half + u));
        sharp[j] = ridge; grain[j] = Math.abs(gray(m, i) - (gray(m, i - 1) + gray(m, i + 1) + gray(m, i - w) + gray(m, i + w) + gray(m, i - w - 1) + gray(m, i - w + 1) + gray(m, i + w - 1) + gray(m, i + w + 1)) / 8);
        if (!(ridge > 0)) return;
        let vx = e, vy = half + u - p;
        if (Math.hypot(vx, vy) < 1e-6) { vx = half + u - c; vy = e; }
        const E = ex * vx + ey * vy, O = nx * vx + ny * vy, q = E * E + O * O;
        if (q > 0) { lies -= ridge * ridge * ((O * O - E * E) * cp + 2 * E * O * sp) / q; all += ridge * ridge; }
      });
      ridges.push([m, part(sharp, M, 0.95)]); rough.push(part(grain, M, 0.5));
    }
    return { fast: of(fast, 0.85), turns: of(turns, 0.85), slow: of(slow, 0.5), nearMoon: xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : 0, along: all > 0 ? lies / all : 0, low: part(lows, N, 0.5), rough: of(rough, 0.5), ridges, n: at.length };
  }
  /** How surely those signs are aurora's, 0 to 1 (SIGNS_KEEP), by a weighted sum, with one set of weights for a dark sky and one for moonlight (all of it
   *  from SIGNS_MOON on): under the Moon cloud is bright and sharp, and its gray says more. `s`: the signs, with `ridge`, one number, for `ridges`. */
  const SIGNS = Object.freeze({ dark: Object.freeze({ none: -10.2, fast: 1.23, slow: 0, nearMoon: 0, along: 3.95, stars: 6.65, low: -0.017, rough: -2.94, ridge: 6.74 }),
                                moon: Object.freeze({ none: -3.4, fast: 2.15, slow: -2.18, nearMoon: -2.1, along: 1.1, stars: 6.8, low: -0.038, rough: -3.78, ridge: 3.42 }) });
  const SIGNS_KEEP = Object.freeze([0.5, 2.5]), SIGNS_MOON = 0.15, RIDGES_NEAR = 7, TURNS = 2;
  function signsSum(s, shine) {
    const by = (w) => w.none + w.fast * Math.log(1 + Math.min(s.fast, TURNS * (s.turns ?? Infinity))) + w.slow * Math.log(1 + s.slow) + w.nearMoon * s.nearMoon + w.along * s.along + w.stars * clamp(s.stars - 0.5, -0.1, 0.35) + w.low * s.low + w.rough * Math.log(1 + s.rough) + w.ridge * Math.log(1 + s.ridge);
    const dark = by(SIGNS.dark);
    return dark + (by(SIGNS.moon) - dark) * clamp(shine / SIGNS_MOON, 0, 1);
  }
  /** The signs of a THEMIS camera-hour, at SIGNS_CENTERS: [auroraSigns' and `stars`, or null, …]. `sky`: the minute → { moon } (LunarSky), `hour` [ms]. */
  function hourSigns(montage, camera, lookup, network, site, sky, hour) {
    const tiles = Array.from({ length: 60 }, (_, m) => montageImage(montage, m, camera, lookup, false)), some = SIGNS_CENTERS.map((c) => auroraSigns(tiles, c - 15, lookup, [network, site], sky(c).moon));
    const points = some.some(Boolean) ? starPoints(tiles, lookup, hour) : null;
    some.forEach((s, j) => { if (s) s.stars = starsSeen(points, SIGNS_CENTERS[j] - 15, SIGNS_CENTERS[j] + 15); });
    if (points) {                                          // for `overcastAt`: where the stars are, and the darkest and the brightest gray of the hour
      const g = [], d = geometry(lookup, tiles.find(Boolean).width, tiles.find(Boolean).height, "directions");
      for (const t of tiles) if (t) for (let i = 0; i < t.width * t.height; i += 7) if (d[3 * i + 2] >= Math.sin(20 * DEG) && t.rgba[4 * i + 3] > 0) g.push(t.rgba[4 * i]);
      g.sort((a, b) => a - b); some.points = points; some.span = [g[Math.trunc(0.02 * g.length)], g[Math.trunc(0.98 * g.length)]];
    }
    return some;
  }
  /** How surely the sky of a THEMIS picture is cloud by the minute itself, 0 to 1, whatever its half hour says: bright all over (its darkest tenth, 0.3 to 0.45
   *  of the hour's grays up from the darkest), even (a tenth of it at most stands 0.08 to 0.05 of them off a smooth surface), and without stars in the 8
   *  minutes around it (`starsSeen` 0.7 to 0.6). (SNKQ, 2026-12-25 07:44 to 07:59 UT: white all over, after a half hour of aurora. Of 516 pictures
   *  of aurora, told by eye, that reach the map without a verdict, 5 are: arcs that fill the sky evenly.) `image`: the minute's tile. */
  const OVERCAST = Object.freeze({ bright: [0.3, 0.45], even: [0.05, 0.08], stars: [0.6, 0.7] });
  function overcastAt(signs, image, minute, lookup, network, moon) {
    if (!signs || !signs.points || !image) return 0;
    const w = image.width, h = image.height, n = w * h, d = geometry(lookup, w, h, "directions"), around = moon ? ghosts(network[0], network[1], moon) : [], px = [], on = new Uint8Array(n), all = Math.max(20, signs.span[1] - signs.span[0]);
    for (let i = 0; i < n; i++) {
      if (!(d[3 * i + 2] >= Math.sin(20 * DEG)) || !(image.rgba[4 * i + 3] > 0)) continue;
      const to = (z) => d[3 * i] * z[0] + d[3 * i + 1] * z[1] + d[3 * i + 2] * z[2];
      if (moon && (to(moon) > Math.cos(30 * DEG) || around.some(z => to(z) > Math.cos((z[3] + 3) * DEG)))) continue;
      px.push(i); on[i] = 1;
    }
    const N = px.length;
    if (N < 150) return 0;
    const part = (v, p) => nth(v, 0, N, Math.min(N - 1, Math.trunc(p * N))), bright = rise(...OVERCAST.bright, (part(Float32Array.from(px, i => image.rgba[4 * i]), 0.1) - signs.span[0]) / all);
    if (!(bright > 0)) return 0;
    // the picture smoothed by 1 4 6 4 1, and a surface of second order laid through it by least squares
    const K = [1, 4, 6, 4, 1], v = new Float32Array(N), A = Array.from({ length: 6 }, () => new Float64Array(7)), at = (i) => { const x = (i % w) / w - 0.5, y = Math.trunc(i / w) / h - 0.5; return [1, x, y, x * x, x * y, y * y]; };
    px.forEach((i, j) => { let q = 0, u = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const k = i + b * w + a; if (k >= 0 && k < n && on[k]) { q += K[a + 2] * K[b + 2] * image.rgba[4 * k]; u += K[a + 2] * K[b + 2]; } } v[j] = q / u; const f = at(i); for (let a = 0; a < 6; a++) { for (let b = 0; b < 6; b++) A[a][b] += f[a] * f[b]; A[a][6] += f[a] * v[j]; } });
    for (let c = 0; c < 6; c++) { let p = c; for (let r = c + 1; r < 6; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; if (!(Math.abs(A[c][c]) > 1e-9)) return 0; for (let r = 0; r < 6; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 7; k++) A[r][k] -= f * A[c][k]; } }
    const even = 1 - rise(...OVERCAST.even, part(Float32Array.from(px, (i, j) => { const f = at(i); let s = 0; for (let a = 0; a < 6; a++) s += f[a] * A[a][6] / A[a][a]; return Math.abs(v[j] - s); }), 0.9) / all);
    if (!(even > 0)) return 0;
    const seen = signs.points.map((p, j) => (p.some(x => x === x) ? 2 * j : -1)).filter(m => m >= 0), end = Math.max(8, ...seen), from = Math.max(0, Math.min(minute - 4, end - 8));      // (at the hour's edge, and at the newest picture, the 8 minutes to one side)
    return bright * even * (1 - rise(...OVERCAST.stars, starsSeen(signs.points, from, from + 8)));
  }
  /** Their sum at a minute, with the ridges of RIDGES_NEAR minutes to both sides and that minute's moonlight (`shine`): between the two nearest half
   *  hours that have half of their pictures, else by the one that has the most. null: none. */
  function signsAt(signs, minute, shine) {
    const all = SIGNS_CENTERS.map((c, j) => ({ c, s: signs[j] })).filter(x => x.s), good = all.filter(x => x.s.n >= 15);
    const of = (s) => { const by = s.ridges.map(([m, r]) => [Math.abs(m - minute), r]).sort((a, b) => a[0] - b[0]), near = by.filter(x => x[0] <= RIDGES_NEAR), v = (near.length > 2 ? near : by.slice(0, 3)).map(x => x[1]).sort((a, b) => a - b); return signsSum(Object.assign({}, s, { ridge: v[v.length >> 1] }), shine); };
    if (!good.length) return all.length ? of(all.reduce((a, b) => (b.s.n > a.s.n ? b : a)).s) : null;
    const k = good.findIndex(x => x.c >= minute);
    if (k <= 0) return of(good[k < 0 ? good.length - 1 : 0].s);
    const a = good[k - 1], b = good[k], x = of(a.s);
    return x + (of(b.s) - x) * (minute - a.c) / (b.c - a.c);
  }
  /** Below this elevation nothing is drawn, and above the second everything: one pixel covers a hundred km of the map there. */
  const LOW_FADE = Object.freeze([6, 16]);
  /** The angle [deg] of the curve's last node: from the Moon, and from the zenith. */
  const skyFloorSpan = (moon) => (moon ? 150 : 84);
  const rise = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  /** How much of a camera's light is drawn at elevation `e` and `a` degrees from a Moon whose glare has the strength `w` (0–1):
   *  the shader's `worth`, but for the camera's own gain. */
  const worth = (e, a, w) => (1 - w * (1 - rise(MOON_GLARE[0], MOON_GLARE[1], a - MOON_LOW * (1 - rise(10, 30, e))))) * rise(LOW_FADE[0], LOW_FADE[1], e);

  /** How much brighter than overhead a dark sky may be at elevation `e` [deg]: 1.5 times by 10° (the airglow's longer path there, less
   *  what the air and the lens take: 1.1 to 1.7). At 2.5 times, until 2026-12-21, aurora low between two stations was taken for sky. */
  const lowSky = (e) => 1 + 0.5 * rise(0, 1, (30 - e) / 20);
  const LOW_SKY = Float32Array.from({ length: 91 }, (_, e) => lowSky(e));
  /** Twilight with the Sun at `sun` degrees, as a share of what it is at −12°. It falls to 0.4 in the degree under −12° and to a half in
   *  the one under −15° (65 dusks and dawns; the same in every direction). */
  const duskOf = (sun) => { const x = -12 - Math.min(0, sun), y = Math.min(x, 6); return Math.pow(2, -(1.43 * y - (y > 0 ? 0.08 * y * y : 0) + 0.47 * (x - y))); };
  /** How twilight lies over the sky, 1 overhead: over the Sun it stands 4.4 times as high at 13° of elevation and 2.5 times at 32°, and
   *  across from it as overhead. (Taken for the same all around, until 2026-12-21, the glow over the Sun was left as light: TPAS,
   *  2022-12-22 23:57 UT, 640 counts on the western horizon.) By elevation [°]: [e, a, b] for exp(a + b · ((1 + cos A) / 2)³), A the
   *  angle in azimuth from the Sun; in the mean over azimuth (`duskRing`) for the curves. */
  const DUSK_SHAPE = Object.freeze([[0, 0.05, 1.42], [13, 0.05, 1.42], [20, 0.08, 1.2], [32, 0.1, 0.83], [50, 0, 0.46], [75, -0.07, 0.15], [90, 0, 0]]), DUSK_STEPS = 32;
  const DUSK_TABLE = (() => {
    const out = new Float32Array(91 * (DUSK_STEPS + 1));
    for (let e = 0; e <= 90; e++) {
      const j = Math.max(1, DUSK_SHAPE.findIndex(r => r[0] >= e)), [e0, a0, b0] = DUSK_SHAPE[j - 1], [e1, a1, b1] = DUSK_SHAPE[j], t = (e - e0) / (e1 - e0);
      for (let k = 0; k <= DUSK_STEPS; k++) out[(DUSK_STEPS + 1) * e + k] = Math.exp(a0 + (a1 - a0) * t + (b0 + (b1 - b0) * t) * Math.pow(k / DUSK_STEPS, 3));
    }
    return out;
  })();
  /** … at elevation `e` and with (1 + cos A) / 2 = `c`. */
  const duskShape = (e, c) => DUSK_TABLE[(DUSK_STEPS + 1) * Math.max(0, Math.min(90, Math.round(e))) + Math.round(DUSK_STEPS * clamp(c, 0, 1))];
  const duskRing = (e) => { let s = 0; for (let k = 0; k < 36; k++) s += duskShape(e, (1 + Math.cos(k * 10 * DEG)) / 2) / 36; return s; };
  /** … toward `dir` (east, north, up), with the Sun over `west`: its [east, north], a unit vector. */
  const duskToward = (x, y, z, west) => { const r = Math.hypot(x, y); return duskShape(Math.asin(clamp(z, -1, 1)) / DEG, r > 1e-6 ? (1 + (x * west[0] + y * west[1]) / r) / 2 : 0.5); };
  const moonTables = new Map();
  /** What a full Moon overhead adds, by k = 256 · sin(θ/2), θ the angle from it. */
  function moonTable(unit, q) {
    const key = `${unit}${q}`, S = SKY[unit];
    if (!moonTables.has(key)) moonTables.set(key, Float32Array.from({ length: 257 }, (_, k) => { const s = k / 256, c = 1 - 2 * s * s; return S.far[q] * (1 + c * c) + S.near[q] * Math.exp(-2 * Math.asin(s) / DEG / S.fall); }));
    return moonTables.get(key);
  }
  /** Where each pixel of a w × h image of the camera looks: { n, low: `lowSky` there, half: 256 · sin(θ/2) with θ the angle from
   *  `moon` (its direction in the station's sky; 90° without one), dusk: how twilight lies over the sky there (`duskShape`) with the Sun over
   *  `west`, or null }. `elevation`: for pixels no cell of the lookup falls in. */
  function looks(lookup, w, h, moon = null, elevation = null, west = null) {
    const d = geometry(lookup, w, h, "directions"), n = w * h, by = perLookup.get(lookup), key = `low${w}x${h}`, half = new Uint16Array(n).fill(181);
    if (!by.has(key)) by.set(key, Float32Array.from({ length: n }, (_, i) => { const up = d[3 * i + 2]; return LOW_SKY[Math.max(0, Math.min(90, Math.round(up === up ? Math.asin(clamp(up, -1, 1)) / DEG : elevation ? elevation[i] : 0)))]; }));
    if (moon) for (let i = 0; i < n; i++) { const c = d[3 * i] * moon[0] + d[3 * i + 1] * moon[1] + d[3 * i + 2] * moon[2]; if (c === c) half[i] = Math.round(256 * Math.sqrt(Math.max(0, Math.min(1, (1 - c) / 2)))); }
    let dusk = null;
    if (west) {
      dusk = new Float32Array(n);
      for (let i = 0; i < n; i++) { const z = d[3 * i + 2]; dusk[i] = z === z ? duskToward(d[3 * i], d[3 * i + 1], z, west) : duskShape(elevation ? elevation[i] : 0, 0.5); }
    }
    return { n, low: by.get(key), half, dusk };
  }
  /** The nodes of a curve (`skyLevels`) as `looks`: by angle from the Moon at 60° of elevation, else from the zenith. */
  const nodeLooks = (moon) => {
    const step = skyFloorSpan(moon) / (SKY_FLOOR_NODES - 1), over = (f) => Array.from({ length: SKY_FLOOR_NODES }, (_, j) => f(j * step));
    return { n: SKY_FLOOR_NODES, low: Float32Array.from(over(a => (moon ? 1 : lowSky(90 - a)))), dusk: Float32Array.from(over(a => duskRing(moon ? 60 : 90 - a))), half: Uint16Array.from(over(a => (moon ? Math.round(256 * Math.sin(a / 2 * DEG)) : 181))) };
  };
  /** What the Moon and twilight add to a clear sky (`at`: `looks`), in `unit`, the channels in turn. `sun`: its elevation [deg];
   *  `shine`: LunarSky.moonlight. */
  function skyModel(unit, at, { sun = -90, shine = 0 } = {}) {
    const S = SKY[unit], chs = S.dark.length, out = new Float32Array(chs * at.n), E = duskOf(sun);
    const lie = at.dusk || at.low;
    for (let q = 0; q < chs; q++) { const T = moonTable(unit, q), dusk = S.dusk[q] * E; for (let i = 0; i < at.n; i++) out[chs * i + q] = dusk * lie[i] + shine * T[at.half[i]]; }
    return out;
  }
  /** What the Moon and twilight add to a clear sky above 10° [counts], in its middle (`now`: { sun, shine, moon }). */
  function skyAdds(lookup, now) {
    const w = 32, d = geometry(lookup, w, w, "directions"), m = skyModel("counts", looks(lookup, w, w, now.moon, null, now.west), now), v = new Float32Array(w * w), least = Math.sin(SCALE_ELEVATION_DEG * DEG);
    let n = 0;
    for (let i = 0; i < w * w; i++) if (d[3 * i + 2] >= least) v[n++] = m[i];
    return n ? nth(v, 0, n, n >> 1) : 0;
  }
  /** The most a camera's sky can hold without aurora or lamps there. */
  function skyMost(unit, at, { sun = -90, shine = 0 } = {}) {
    const S = SKY[unit], chs = S.dark.length, out = new Float32Array(chs * at.n), E = duskOf(sun);
    const lie = at.dusk || at.low;
    for (let q = 0; q < chs; q++) { const T = moonTable(unit, q), dusk = S.duskMost[q] * E; for (let i = 0; i < at.n; i++) out[chs * i + q] = Math.min(S.cap, S.dark[q] * at.low[i] + dusk * lie[i] + MOON_MOST * shine * T[at.half[i]]); }
    return out;
  }
  /** Twilight's most overhead as a share of the dark sky's, in the channel it lights most: over a fifth, faint light is left out. */
  const duskShare = (unit, sun) => duskOf(sun) * Math.max(...SKY[unit].dark.map((d, q) => SKY[unit].duskMost[q] / d));

  /** The k-th smallest of a[from … to) (Hoare's selection). Reorders it. */
  function nth(a, from, to, k) {
    let lo = from, hi = to - 1;
    const at = from + k;
    while (lo < hi) {
      const p = a[(lo + hi) >> 1];
      let i = lo, j = hi;
      while (i <= j) { while (a[i] < p) i++; while (a[j] > p) j--; if (i <= j) { const t = a[i]; a[i++] = a[j]; a[j--] = t; } }
      if (at <= j) hi = j; else if (at >= i) lo = i; else break;
    }
    return a[at];
  }

  const DARK_SHARE = 0.1, DARK_WINDOWS = Object.freeze([[0, 34], [25, 59]]), DARK_CENTERS = Object.freeze([17, 42]), DARK_MINUTES = 8;
  /** When a pixel's light was not steady: its mean over the dark level by this share (0 at the first, 1 at the second), or
   *  the two windows' levels apart by this share. The tiles' own noise is taken off first: at 5–20 of 255 it alone read as
   *  flicker (TREx RGB at GILL, 2024-02-10). */
  const FLICKER = Object.freeze([0.1, 0.3]), CHANGED = Object.freeze([0.1, 0.35]);
  const ramp = (x, [a, b]) => Math.max(0, Math.min(1, (x - a) / (b - a)));
  /** The tiles' own noise (JPEG's, mostly) is put on top of the level: NOISE_ABOVE standard deviations of the pixel's changes
   *  from minute to minute, 1.3 to the middle of a steady pixel's values and 1.5 past it. At most NOISE_MOST gray, and 2.5
   *  times what a quarter of the sky has, so that aurora that flickers all night is not taken for noise. */
  const NOISE_ABOVE = 2.8, NOISE_MOST = 8;
  /** The dark level of each pixel of a camera-hour's tiles, in the tiles' own gray: { width, height, windows: [rgba, rgba],
   *  spans: each window's first and last minute, white: the share of the sky above 20° whose level is the tiles' white, elevation,
   *  channels, noises: per window and channel }. One RGBA image per window: R, G, B the levels (`color`:
   *  the montage's; else gray in the first), and how much the pixel's light moved as the alpha, 1 not at all to 2. The stamp's
   *  strokes are left out, minute by minute. Off the sky, and under strokes that never move, the level is grown from the pixels
   *  beside it, so that it can be read between pixels up to the rim. A window with fewer than DARK_MINUTES imaged minutes takes
   *  the whole hour; null when the hour has fewer. How much a pixel moved is judged on the tiles' own gray here, and again by
   *  `steadied` for THEMIS, whose grays are ranks. 17 ms a camera-hour in color, 5 ms in gray (Chrome on a 2024 laptop). */
  function montageDark(montage, camera, lookup, color) {
    const W0 = montage.width, H0 = montage.height, first = tileRect(0, W0, H0);
    if (!first || montage.gray.length !== W0 * H0) return null;
    const w = first.width, h = first.height, n = w * h, W = lookup.frameWidth, H = lookup.frameHeight, cam = resolvedCamera(camera, montage);
    const rgb = color && montage.rgb && montage.rgb.length === 3 * W0 * H0 ? montage.rgb : null, ch = rgb ? 3 : 1, px = rgb || montage.gray;
    const at = [], minute = [], strokes = [], spans = [], noises = [];
    for (let m = 0; m < 60; m++) {
      const r = tileRect(m, W0, H0);
      if (isFlatWhite(montage.gray, W0, r.x, r.y, w, h)) continue;
      at.push(r.y * W0 + r.x); minute.push(m); strokes.push(stampStrokes(montage, m, cam, rgb));
    }
    if (at.length < DARK_MINUTES) return null;
    const low = new Uint8Array(16), elevation = new Uint8Array(n), tally = new Uint8Array(256), noise = new Float32Array(3 * n), two = () => [new Float32Array(n), new Float32Array(n)], means = two(), least = two(), owns = two(), sees = new Uint8Array(n);
    let left = [];
    const windows = DARK_WINDOWS.map(([from, to], win) => {
      let use = [];
      minute.forEach((m, k) => { if (m >= from && m <= to) use.push(k); });
      if (use.length < DARK_MINUTES) use = minute.map((_, k) => k);
      spans.push([minute[use[0]], minute[use[use.length - 1]]]);
      const out = new Float32Array(4 * n), sky = [];
      left = [];
      for (let r = 0; r < h; r++) {
        const fy = Math.min(H - 1, Math.trunc((r + 0.5) * H / h));
        for (let c = 0; c < w; c++) {
          const i = r * w + c, e = lookup.frameElevation[fy * W + Math.min(W - 1, Math.trunc((c + 0.5) * W / w))];
          if (e === 255) { left.push(i); continue; }
          elevation[i] = e;
          let mins = use;
          if (isStamp(cam, r, c, w, h)) { mins = use.filter(k => strokes[k] && !strokes[k][i]); if (mins.length < DARK_MINUTES) { left.push(i); continue; } }
          const rank = Math.trunc(DARK_SHARE * mins.length);     // the rank-th lowest: at most the seventh of 60, so a short list
          let sum = 0, dark = 0;
          for (let q = 0; q < ch; q++) {
            let held = 0, last = -1, total = 0;
            for (let k = 0; k < mins.length; k++) {
              const v = px[ch * (at[mins[k]] + r * W0 + c) + q];
              sum += v;
              if (last >= 0) { tally[v > last ? v - last : last - v]++; total++; }
              last = v;
              if (held > rank) { if (v >= low[rank]) continue; held = rank; }
              let j = held++;
              while (j > 0 && low[j - 1] > v) { low[j] = low[j - 1]; j--; }
              low[j] = v;
            }
            out[4 * i + q] = low[rank]; dark += low[rank];
            let half = total >> 1, x = 0;
            while (x < 255 && (half -= tally[x]) >= 0) x++;
            tally.fill(0);
            noise[3 * i + q] = x / 0.954;                        // the median change of a steady pixel is 0.954 of its deviation
          }
          sky.push(i); least[win][i] = dark; means[win][i] = sum / mins.length; out[4 * i + 3] = 1; sees[i] = 1;
        }
      }
      const own = owns[win], least3 = new Float32Array(3 * n);
      for (let q = 0; q < ch; q++) {
        const all = Float32Array.from(sky, i => noise[3 * i + q]), most = Math.min(NOISE_MOST, 2.5 * Math.max(1, all.length ? nth(all, 0, all.length, all.length >> 2) : 0));
        for (const i of sky) { const x = Math.min(most, noise[3 * i + q]); out[4 * i + q] += NOISE_ABOVE * x; own[i] += x; least3[3 * i + q] = x; }
      }
      noises.push(least3);
      fillStrokes(out, w, h, left);
      return out;
    });
    let sky = 0, white = 0;
    for (let i = 0; i < n; i++) if (elevation[i] >= 20) { sky++; if (windows.some(o => Math.max(o[4 * i], o[4 * i + 1], o[4 * i + 2]) >= 248)) white++; }
    return steadied({ width: w, height: h, windows, noises, spans, white: sky ? white / sky : 0, elevation, channels: ch, means, least, owns, sees, left, judged: null });
  }
  /** Judges how much each pixel of a camera-hour's tiles moved (`dark`, from `montageDark`), in place: the alpha of its windows, 1 not at
   *  all to 2. Each window goes by its own minutes. That its level is higher than the other window's counts too: a glow that came and stayed is
   *  light. In color tiles that is as far as what came is greener or redder than it is blue (STAYED), or its own light changed (over a tenth of it:
   *  all): moonlit frost and cloud come and stay as well. (Taken for both windows, in any color, until 2026-12-22, a patch of frost that had
   *  crossed the dome came out as blue light in the half hour it stood still: FSMI, 2024-02-10 06:19 to 06:58 UT.) `scale`: THEMIS's gray → counts (MontageScale); a ratio of its grays means nothing. Once per scale; 1 ms. */
  const STAYED = Object.freeze([0.3, 0.6]);                                         // (gray cloud adds a little more red than blue to a blue sky: 0.2)
  function steadied(dark, scale = null) {
    const id = scale ? scale.id : 0;
    if (dark.judged === id || !dark.means) return dark;
    const { width: w, height: h, means, least, owns, sees, elevation, windows } = dark, n = w * h, moving = new Float32Array(4 * n);
    const val = scale ? (g) => MontageScale.counts(scale, g) : (g) => g, past = (a, b) => (a - b) / Math.max(1, b), over = (a, b) => past(val(a), val(b));
    for (let i = 0; i < n; i++) {
      if (!sees[i]) continue;
      const changed = ramp(over(Math.max(least[0][i], least[1][i]) - Math.max(owns[0][i], owns[1][i]), Math.min(least[0][i], least[1][i])), CHANGED);
      for (const q of [0, 1]) {
        const x = over(means[q][i] - 2 * owns[q][i], least[q][i]); let came = least[q][i] > least[1 - q][i] ? 1 : 0;
        if (came && changed > 0 && dark.channels === 3) { const [r, g, b] = [0, 1, 2].map(c => windows[q][4 * i + c] - windows[1 - q][4 * i + c]); came = ramp((Math.max(r, g) - b) / Math.max(1, r, g, b), STAYED); }
        moving[4 * i + q] = Math.max(ramp(x, FLICKER), changed * Math.max(came, Math.min(1, x / 0.1)));
      }
      moving[4 * i + 3] = 1;
    }
    fillStrokes(moving, w, h, dark.left);
    // How much a pixel moved, over the pixels within two of it that are as bright (within a third): the test alone is noisy from
    // pixel to pixel, and a storm's colors came out speckled (LUCK, 2024-05-11 06:10 UT). A lamp has only its own to go by.
    const level = Float32Array.from(least[0], (x, i) => val(Math.max(x, least[1][i]))), moved = [new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) {
      moved[0][i] = moving[4 * i]; moved[1][i] = moving[4 * i + 1];
      if (!elevation[i]) continue;
      const c = i % w, r = (i - c) / w;
      let sum = 0, late = 0, k = 0;
      for (let y = Math.max(0, r - 2); y <= Math.min(h - 1, r + 2); y++) for (let x = Math.max(0, c - 2); x <= Math.min(w - 1, c + 2); x++) {
        const j = y * w + x;
        if (elevation[j] && past(Math.max(level[i], level[j]), Math.min(level[i], level[j])) < 0.35) { sum += moving[4 * j]; late += moving[4 * j + 1]; k++; }
      }
      moved[0][i] = sum / k; moved[1][i] = late / k;
    }
    windows.forEach((out, q) => { for (let i = 0; i < n; i++) if (out[4 * i + 3] > 0) out[4 * i + 3] = 1 + moved[q][i]; });
    dark.judged = id;
    return dark;
  }
  /** The model's own dark level in each window of a camera-hour (`dark`, from `montageDark`), in `unit`: what a tenth of the
   *  window's minutes lie under, from five of them. `sky`: the minute → { moon: its direction or null, sun, west, shine }. */
  function modelDark(dark, unit, lookup, sky) {
    const five = new Float32Array(5);
    return dark.spans.map(([a, b]) => {
      const all = [0, 1, 2, 3, 4].map(j => { const s = sky(a + (b - a) * j / 4); return skyModel(unit, looks(lookup, dark.width, dark.height, s.moon, dark.elevation, s.west), s); }), out = new Float32Array(all[0].length);
      for (let i = 0; i < out.length; i++) { for (let j = 0; j < 5; j++) five[j] = all[j][i]; const x = nth(five, 0, 5, 0), y = nth(five, 1, 5, 0); out[i] = x + 0.4 * (y - x); }
      return out;
    });
  }
  /** How far the sky has followed the model since window `win`'s dark level, per channel, 0 to 1.5: `tile` is the minute's own
   *  picture, `now` and `level` the model at that minute and in that window, all in `unit` (`u`: the dark level's gray → `unit`).
   *  The slope through the origin that leaves the least absolute difference over the sky above 20°, so that aurora over less than
   *  half of it does not set it. 1 where the model hardly changed. (From window to window it was half of that: the glow around
   *  the Moon falls off faster than the model.) */
  function followed(dark, win, level, now, tile, unit, u = null) {
    const n = dark.width * dark.height, chs = level.length / n, as = u || ((x) => x), D = dark.windows[win], N = dark.noises[win], BINS = 125, bins = new Float64Array(BINS);
    return SKY[unit].dark.map((_, q) => {
      let count = 0, reach = 0;
      bins.fill(0);
      for (let i = 0; i < n; i++) {
        const g = D[4 * i + q], x = now[chs * i + q] - level[chs * i + q];
        if (!x || !(D[4 * i + 3] > 0 && tile.rgba[4 * i + 3] > 0) || dark.elevation[i] < 20 || g >= 248) continue;
        const r = (tile.rgba[4 * i + q] - as(g - (NOISE_ABOVE - 1.3) * N[3 * i + q])) / x, w = Math.abs(x);     // (the level is that much over the middle of a steady pixel's values)
        bins[Math.max(0, Math.min(BINS - 1, Math.trunc((r + 0.5) * 50)))] += w; reach += w; count++;            // −0.5 to 2 in steps of 0.02
      }
      if (count < 64 || reach < 0.03 * SKY[unit].dark[q] * count) return 1;
      let run = 0, k = 0;
      while (k < BINS - 1 && (run += bins[k]) < reach / 2) k++;
      return Math.max(0, Math.min(1.5, (k + 0.5) / 50 - 0.5));
    });
  }
  /** `minute`'s dark level from the windows: between their centers (:17 and :42) in proportion, and beyond them toward the
   *  neighboring hour's nearest window where `before` or `after` is given (its montageDark, in the same units), else held.
   *  `unit`: gray → the image's units (one function, or { now, before, after }). `from`: the minute from which :42's window gives
   *  way to the next hour's (`before.from` for the hour before), later than :42 when its tiles came in late.
   *  `model`: { unit, level: the model at this minute, tile: the minute's picture, now, before, after: the hours' `modelDark` }, in
   *  the image's units: each window's level is first carried to the minute by how the model changed since (`followed`).
   *  → { width, height, rgba (alpha as in montageDark), elevation }, not to be written to. */
  function darkAt(dark, minute, { before = null, after = null, unit = null, from = DARK_CENTERS[1], fromBefore = DARK_CENTERS[1], model = null } = {}) {
    const [c0, c1] = DARK_CENTERS, u = typeof unit === "function" || !unit ? { now: unit, before: unit, after: unit } : unit, as = (f) => f || ((x) => x), M = model || {};
    let a = dark.windows[0], b = dark.windows[1], ua = as(u.now), ub = ua, t = (minute - c0) / (c1 - c0), pa = [M.now, 0], pb = [M.now, 1];
    if (t < 0) { b = a; pb = pa; if (before) { a = before.windows[1]; ua = as(u.before); pa = [M.before, 1]; t = (minute + 60 - fromBefore) / (c0 + 60 - fromBefore); } else t = 0; }
    else if (t > 1) { a = b; pa = pb; if (after && minute >= from) { b = after.windows[0]; ub = as(u.after); pb = [M.after, 0]; t = (minute - from) / (c0 + 60 - from); } else t = 0; }
    const n = a.length, out = new Float32Array(n), chs = M.level ? M.level.length / (n / 4) : 0;
    const La = pa[0] && pa[0][pa[1]], Lb = pb[0] && pb[0][pb[1]], hourOf = (x) => (x === M.before ? before : x === M.after ? after : dark);
    const sa = La && followed(hourOf(pa[0]), pa[1], La, M.level, M.tile, M.unit, ua), sb = !Lb ? null : t > 0 ? followed(hourOf(pb[0]), pb[1], Lb, M.level, M.tile, M.unit, ub) : sa;
    for (let k = 0, i = 0; k < n; k += 4, i++) {
      if (!(a[k + 3] > 0 && b[k + 3] > 0)) continue;
      for (let q = 0; q < 3; q++) { const x = ua(a[k + q]); out[k + q] = x + (ub(b[k + q]) - x) * t; }
      for (let q = 0; q < chs; q++) {
        const now = M.level[chs * i + q];
        out[k + q] = Math.max(0, out[k + q] + (1 - t) * (La ? sa[q] * (now - La[chs * i + q]) : 0) + t * (Lb ? sb[q] * (now - Lb[chs * i + q]) : 0));
      }
      out[k + 3] = a[k + 3] + (b[k + 3] - a[k + 3]) * t;
    }
    return { width: dark.width, height: dark.height, rgba: out, elevation: dark.elevation };
  }
  /** A full frame's dark level on the tiles' grid, in the frame's own units: its mean over each tile pixel, times how the tile's
   *  dark level (`dark`, from `darkAt`) stands to the tile of that same minute (`now`), both on one linear scale (THEMIS's
   *  grays put in counts by the frame itself: MontageScale). The tiles' white does not matter. The ratio itself is kept in the
   *  second channel, for `lessDark`. */
  function frameDark(image, dark, now) {
    const w = dark.width, h = dark.height, n = w * h, sum = new Float32Array(n), count = new Uint16Array(n), out = new Float32Array(4 * n), left = [];
    for (let y = 0; y < image.height; y++) {
      const r = Math.min(h - 1, Math.trunc((y + 0.5) / image.height * h)) * w;
      for (let x = 0; x < image.width; x++) {
        const o = 4 * (y * image.width + x);
        if (image.rgba[o + 3] > 0) { const i = r + Math.min(w - 1, Math.trunc((x + 0.5) / image.width * w)); sum[i] += image.rgba[o]; count[i]++; }
      }
    }
    for (let i = 0; i < n; i++) {
      if (!(count[i] > 0 && now.rgba[4 * i + 3] > 0 && dark.rgba[4 * i + 3] > 0)) { left.push(i); continue; }
      const k = Math.min(2, dark.rgba[4 * i] / Math.max(1, now.rgba[4 * i]));
      out[4 * i] = sum[i] / count[i] * k; out[4 * i + 1] = k; out[4 * i + 2] = dark.rgba[4 * i + 3]; out[4 * i + 3] = 1;
    }
    fillStrokes(out, w, h, left);
    for (let i = 0; i < n; i++) if (out[4 * i + 3] > 0) { out[4 * i + 3] = out[4 * i + 2]; out[4 * i + 2] = 0; }
    return { width: w, height: h, rgba: out, elevation: dark.elevation, ratio: true };
  }
  /** Haze, snow on the dome, or cloud lit from below the horizon: a sky past the limit by over a quarter in four to six tenths of it
   *  (none of it to all), five to seven tenths of that steady, and three to four and a half times the limit in the middle (all of it to none:
   *  no haze is that bright). (GILL, 2024-01-11 13:08 UT, cloud at dawn: all of it still. In the storms of 2023 and 2024 at most four
   *  tenths was.) By degrees, for a camera that crossed one limit lit up whole within a minute (FSMI, 2022-12-23 07:02 UT). Not where a
   *  fifth of the sky is at the tiles' white, where nothing seems to move (REGO at LUCK, 2024-05-11). */
  const GLOW = Object.freeze({ past: 1.25, lit: [0.4, 0.6], still: [0.5, 0.7], most: [3, 4.5], white: 0.2 });
  /** Light that stands still for the hour is in its own dark level, and past the limit it was a lamp's until 2026-12-26: an arc that kept its place for half
   *  an hour was gone from the picture (PINA, 2025-10-02 06:12 UT). So what `capDark` takes out is looked through for light that a lamp cannot be, and that is
   *  put back over the picture (`stillLight`, `withStill`). Nothing else changes: how the camera is judged, its curves and its scale come from the light that
   *  is left without it, so that no pixel is darker for it. Two signs tell such light, `held` = { by: how surely, 0 to 1 per pixel, least: the most that a sky
   *  without any light holds there }:
   *  - its color (`colorHeld`): green over red and over blue, or deep red. A town's light is amber or white; frost and moonlit cloud are gray or blue.
   *    Of 152 clear hours without a Moon the middle of the sky held no green at all in TREx RGB's montages, and in SMILE's no green or blue and up to 14
   *    codes of red: past HELD_DARK, where a dark sky's limit is 14, it is all light.
   *    Where nothing else than aurora lights the sky (BLACK_SKY), under a clear verdict and without a Moon, light of any color is aurora: red over green in one
   *    picture is orange, and that is a town's color too.
   *  - its shape (`arcHeld`, for the gray pictures of THEMIS and REGO): an arc has dark sky on both sides. A lamp is a spot. In THEMIS an arc also has to run along
   *    magnetic east and west past the station to both sides of it: the glow of a town stands at one side of the sky. (REGO's filter lets only the red line through.)
   *  HELD_HUE: `from`: how bright (of 255), `red`, `blue`: green over red and over blue, `deep`: red over green, `base`: taken off SMILE's red.
   *  Under the Moon and in twilight what is left over their own light has a chance color: the model is off by a third and more from camera to camera, and a sky close to white
   *  has none to read (blue, orange, red and white patches: GILL, 2025-03-13 07:10 UT, before these limits). So there the light has to be green twice, over what they add by the
   *  model and over the most that such a sky holds, and it counts less where the darkest of the level's three channels nears `white`.
   *  And the minute has to hold it. An arc that has left, or is still to come, is in the level all the same, and in its place the sky's own dim light was drawn, in the arc's shape
   *  (a made-up arc in FSMI's hour of 2021-11-04 06 UT: 92 of 255 at minute 57, and 2 without the arc). So where the minute's own tile has less of that color than `there` of the
   *  level's, what it has must be aurora's color itself. `own` is taken off SMILE's red there, and is more than `base`: in black skies its cameras hold 0 to 11 codes of red, by site
   *  and night, and with `base` dim aurora of the minute itself passed for red and went (RABB, 2026-10-12 06:18 UT: 12/7/1). */
  const HELD_DARK = Object.freeze({ color: Object.freeze([4, 4, 4]), smile: Object.freeze([14, 4, 4]) });
  const HELD_HUE = Object.freeze({ from: [2, 6], red: [1.1, 1.4], blue: [1.05, 1.3], deep: [1.8, 2.4], base: 5, white: [140, 200], there: [0.7, 0.9], own: 9 });
  /** The color cameras that are black on a clear night without a Moon: 0 codes of red, green and blue in the middle of their sky. (The others stand in or near
   *  a town. None of SMILE's: its cameras at LUCK and PINA hold 6 to 18 codes of red of their own where TREx RGB beside them holds 0 to 4, and the whole sky was drawn
   *  red: LUCK, 2026-01-20 08:43 UT.) `FILLED`: the share of the sky above 20° that has to be over half a dark sky's limit; a lamp and its glow on the horizon are less. */
  const BLACK_SKY = Object.freeze({ trexRGB: Object.freeze(["atha", "luck", "pina", "rabb"]) }), FILLED = Object.freeze([0.1, 0.25]);
  const blackSky = (net, site) => !!BLACK_SKY[net] && BLACK_SKY[net].includes(site);
  const ARC = Object.freeze({ from: 8, along: 6, across: [8, 11, 14], on: [0.4, 0.65], off: [0.5, 0.75], sky: 0.35, over: 1.12, row: 25, parts: [75, 150, 225, 300], tilts: [-10, 0, 10], sides: [0.4, 0.6], own: [0.25, 0.45] });
  /** (a, chs, times) → `a` (n × chs) smoothed `times` times by 1 4 6 4 1 both ways, over the pixels that `sees` (0 or 1 for each) tells. */
  function smoother(w, h, sees) {
    const n = w * h, b = new Float32Array(n), all = new Float32Array(n), inner = (x) => x >= 2 && x + 2 < w;
    const down = (v, i) => 6 * v[i] + (i >= w ? 4 * v[i - w] : 0) + (i + w < n ? 4 * v[i + w] : 0) + (i >= 2 * w ? v[i - 2 * w] : 0) + (i + 2 * w < n ? v[i + 2 * w] : 0);
    const across = (v) => {
      for (let i = 0, x = 0; i < n; i++, x = x + 1 < w ? x + 1 : 0) b[i] = inner(x) ? 6 * v[i] + 4 * (v[i - 1] + v[i + 1]) + v[i - 2] + v[i + 2]
        : 6 * v[i] + (x > 0 ? 4 * v[i - 1] : 0) + (x + 1 < w ? 4 * v[i + 1] : 0) + (x > 1 ? v[i - 2] : 0) + (x + 2 < w ? v[i + 2] : 0);
    };
    across(sees); for (let i = 0; i < n; i++) all[i] = down(b, i);
    return (a, chs, times = 2) => {
      const out = new Float32Array(chs * n), v = new Float32Array(n);
      for (let q = 0; q < chs; q++) {
        for (let i = 0; i < n; i++) v[i] = sees[i] ? a[chs * i + q] : 0;
        for (let pass = 0; pass < times; pass++) { across(v); for (let i = 0; i < n; i++) v[i] = all[i] > 0 && (sees[i] || pass === times - 1) ? down(b, i) / all[i] : 0; }
        for (let i = 0; i < n; i++) out[chs * i + q] = v[i];
      }
      return out;
    };
  }
  /** `held` of a color level (`unit`: "color" or "smile"; `most`: its `skyMost` at `at`, its `looks`). `added`: what moonlight and twilight add (`skyModel`),
   *  or null. `deep`: how far deep red counts too (no Moon, and red light that is not a town's: `redHeld`). `black`: how far any color counts (`blackSky`, a
   *  verdict of clear, no Moon and no twilight). `tile`: the minute's own picture, which has to hold the light too. */
  function colorHeld(dark, unit, most, at, { added = null, deep = 0, black = 0, tile = null } = {}) {
    const w = dark.width, h = dark.height, n = w * h, d = dark.rgba, own = SKY[unit].dark, low = HELD_DARK[unit], v = new Float32Array(3 * n), least = new Float32Array(3 * n);
    const sees = Uint8Array.from({ length: n }, (_, j) => (d[4 * j + 3] > 0 ? 1 : 0)), twice = smoother(w, h, sees), over = (a, b) => (b > 1e-6 ? a / b : a > 0 ? 9 : 0);
    let any = false;
    for (let p = 0; p < n; p++) if (sees[p]) for (let q = 0; q < 3; q++) {
      const i = 3 * p + q;
      v[i] = Math.max(0, d[4 * p + q] - (added ? added[i] : 0) - (low[q] > 4 ? HELD_HUE.base : 0)); least[i] = most[i] - (own[q] - low[q]) * at.low[p];
      if (d[4 * p + q] > least[i]) any = true;
    }
    if (!any && !(black > 0)) return null;                   // (nothing to put back)
    const s = twice(v, 3), by = new Float32Array(n), past = () => { const a = new Float32Array(3 * n); for (let p = 0; p < n; p++) for (let q = 0; q < 3; q++) a[3 * p + q] = Math.max(0, d[4 * p + q] - least[3 * p + q]); return twice(a, 3); };
    let u = null;                                            // (what is over the most such a sky holds: worked out where there is a green over the model only)
    let t = null; const shown = tile && tile.width === w && tile.height === h ? tile.rgba : null;       // (the minute's tile, taken as the level is: only where there is light to put back)
    const minuteHas = () => { const a = new Float32Array(3 * n); for (let p = 0; p < n; p++) for (let q = 0; q < 3; q++) a[3 * p + q] = Math.max(0, shown[4 * p + q] - (added ? added[3 * p + q] : 0) - (low[q] > 4 ? HELD_HUE.own : 0)); return twice(a, 3); };
    let red1 = typeof deep === "function" ? null : deep;     // (asked for where there is deep red light only)
    const [f0, f1] = HELD_HUE.from, [r0, r1] = HELD_HUE.red, [b0, b1] = HELD_HUE.blue, [d0, d1] = HELD_HUE.deep, [w0, w1] = HELD_HUE.white, [h0, h1] = HELD_HUE.there;
    const hue = (a, i) => { const g = a[3 * i + 1], x = rise(r0, r1, over(g, a[3 * i])); return x > 0 ? x * rise(b0, b1, over(g, a[3 * i + 2])) : 0; };
    for (let i = 0; i < n; i++) {
      const r = s[3 * i], g = s[3 * i + 1], most = Math.max(r, g); if (most <= f0) continue;
      let green = hue(s, i); if (green > 0 && added) green *= hue(u || (u = past()), i);
      const crimson = rise(d0, d1, over(r, g)), red = crimson > 0 ? (red1 ?? (red1 = deep())) * crimson : 0; let sign = Math.max(green, red);
      if (sign > 0 && shown) {
        const c = 3 * i + (green >= red ? 1 : 0), there = rise(h0, h1, ((t || (t = minuteHas()))[c] + (green >= red || low[0] <= 4 ? 0 : HELD_HUE.own - HELD_HUE.base)) / s[c]);      // (SMILE's red: as much off both)
        if (there < 1) sign = Math.min(sign, Math.max(there, rise(f0, f1, Math.max(t[3 * i], t[3 * i + 1])) * (green >= red ? hue(t, i) : rise(d0, d1, over(t[3 * i], t[3 * i + 1])))));
      }
      if (sign > 0) by[i] = rise(f0, f1, most) * sign * (added ? 1 - rise(w0, w1, Math.min(d[4 * i], d[4 * i + 1], d[4 * i + 2])) : 1);
    }
    const held = twice(by, 1);                               // (no hard edge where the color turns)
    if (black > 0) {
      let sky = 0, lit = 0;
      for (let i = 0; i < n; i++) if (dark.elevation[i] >= 20 && sees[i]) { sky++; if (Math.max(d[4 * i] / most[3 * i], d[4 * i + 1] / most[3 * i + 1], d[4 * i + 2] / most[3 * i + 2]) > 0.5) lit++; }
      const all = sky > 0 ? black * rise(...FILLED, lit / sky) : 0;
      if (all > 0) for (let i = 0; i < n; i++) { held[i] = Math.max(held[i], all); for (let q = 0; q < 3; q++) least[3 * i + q] -= all * (low[q] - HELD_DARK.color[q]) * at.low[i]; }
    }
    return { by: held, least };
  }
  /** The azimuth of the magnetic pole from the station [rad], east of north. */
  const magneticNorth = (lookup) => { const la = lookup.siteLatDeg * DEG, lo = lookup.siteLonDeg * DEG, pa = AURORA_POLE[0] * DEG, pl = AURORA_POLE[1] * DEG; return Math.atan2(Math.sin(pl - lo) * Math.cos(pa), Math.cos(la) * Math.sin(pa) - Math.sin(la) * Math.cos(pa) * Math.cos(pl - lo)); };
  /** How far the light `s` at each pixel goes on along magnetic east and west on both sides of the station, 0 to 1. On each line along it, ARC.row km from the next, the
   *  light is taken on either side in three stretches (ARC.parts, in km from the magnetic meridian), and the middle one counts. The dimmer side has to have 0.4 to 0.6 of the brighter
   *  one's, and 0.25 to 0.45 of the pixel's own. ARC.tilts: how far off that line an arc may lie [°]. (A town's glow stands at one side of the sky, as smooth and as steady as an arc: GBAY's on
   *  every clear night looked at, 2010 to 2017, ATHA's on 2012-12-13 07 UT, TPAS's on 2011-03-03 06 UT. All were drawn as white arcs before this. In 317 pictures of THEMIS
   *  the arcs told by eye keep 0.67 of their still light and those glows 0.03. The worst keeps a quarter: KAPU, 2024-12-26 08:28 UT.) */
  function runsAlong(s, seen, lookup, w, h) {
    const n = w * h, out = new Float32Array(n), d = geometry(lookup, w, h, "directions"), N = 97, mid = (N - 1) / 2, P = ARC.parts, put = [], pole = magneticNorth(lookup), rows = new Float32Array(n), sum = new Float64Array(6 * N), count = new Uint16Array(6 * N), west = new Float32Array(N), east = new Float32Array(N), lo = new Float32Array(N), hi = new Float32Array(N);
    const far = Float32Array.from({ length: 91 }, (_, e) => R_E * DEG * centralAngleDeg(e, lookup.altitudeKm));        // (km along the ground, by elevation)
    for (let i = 0; i < n; i++) if (seen[i] && d[3 * i + 2] > 0) put.push(i);
    for (const tilt of ARC.tilts) {
      const c = Math.cos(pole + tilt * DEG), q = Math.sin(pole + tilt * DEG); sum.fill(0); count.fill(0);
      for (const i of put) {
        const x = d[3 * i], y = d[3 * i + 1], e = Math.min(89.999, Math.asin(Math.min(1, d[3 * i + 2])) / DEG), j = Math.trunc(e), r = (far[j] + (far[j + 1] - far[j]) * (e - j)) / (Math.hypot(x, y) || 1), to = r * (x * c - y * q), row = rows[i] = clamp(r * (y * c + x * q) / ARC.row + mid, 0, N - 1.001), at = Math.abs(to);
        const part = at < P[0] || at >= P[3] ? -1 : at < P[1] ? 0 : at < P[2] ? 1 : 2; if (part < 0) continue;
        for (let k = Math.ceil(row - 0.75); k <= row + 0.75; k++) if (k >= 0 && k < N) { const o = 6 * k + (to < 0 ? 0 : 3) + part; sum[o] += s[i]; count[o]++; }
      }
      const side = (o) => { const m = [0, 1, 2].filter((k) => count[o + k] >= 3).map((k) => sum[o + k] / count[o + k]).sort((a, b) => a - b); return m.length === 3 ? m[1] : m.length === 2 ? m[0] : -1; };
      for (let k = 0; k < N; k++) { west[k] = side(6 * k); east[k] = side(6 * k + 3); }
      const about = (a, k) => Math.max(a[Math.max(0, k - 1)], a[k], a[Math.min(N - 1, k + 1)]);                            // (an arc bends: the lines beside count too)
      for (let k = 0; k < N; k++) { const a = about(west, k), b = about(east, k); lo[k] = Math.max(0, Math.min(a, b)); hi[k] = Math.max(a, b); }
      for (const i of put) { const k = Math.trunc(rows[i]), t = rows[i] - k, a = lo[k] * (1 - t) + lo[k + 1] * t, b = hi[k] * (1 - t) + hi[k + 1] * t; if (a > 0) out[i] = Math.max(out[i], rise(...ARC.sides, a / b) * rise(...ARC.own, a / s[i])); }
    }
    return out;
  }
  /** `held` of a gray level: how far each pixel belongs to an arc. What the sky itself holds is what a third of it lies under, as a share of `most`.
   *  Over that, an arc is as bright ARC.along tile pixels away on two opposite sides (some 13°), and darker within ARC.across (17° to 30°) on both of the sides
   *  between. What is not seen, or lies under ARC.from degrees, is not dark. With a `lookup` it has to run past the station too (`runsAlong`). */
  function arcHeld(dark, most, lookup) {
    const w = dark.width, h = dark.height, n = w * h, d = dark.rgba, el = dark.elevation, v = new Float32Array(n), by = new Float32Array(n), sees = Uint8Array.from({ length: n }, (_, j) => (d[4 * j + 3] > 0 ? 1 : 0)), seen = sees.map((x, j) => (x && el[j] >= ARC.from ? 1 : 0));
    let k = 0;
    for (let i = 0; i < n; i++) if (el[i] >= 20 && sees[i]) v[k++] = d[4 * i] / most[i];
    if (k < 64) return null;
    const sky = ARC.over * nth(v, 0, k, Math.trunc(ARC.sky * k)), least = Float32Array.from(most, (x) => sky * x);
    for (let i = 0; i < n; i++) v[i] = sees[i] ? Math.max(0, d[4 * i] - least[i]) : 0;
    const s = smoother(w, h, sees)(v, 1, 1), runs = lookup ? runsAlong(s, seen, lookup, w, h) : null, at = (x, y) => { const j = y * w + x; return x < 0 || y < 0 || x >= w || y >= h || !seen[j] ? -1 : s[j]; };
    const spokes = Array.from({ length: 24 }, (_, a) => [ARC.along, ...ARC.across].map(R => [Math.round(R * Math.cos(a * Math.PI / 12)), Math.round(R * Math.sin(a * Math.PI / 12))])), near = new Float32Array(24), far = new Float32Array(24);
    for (let i = 0; i < n; i++) {
      if (!(v[i] > 0) || !seen[i] || runs && !(runs[i] > 0)) continue;
      const x = i % w, y = (i - x) / w; let best = 0;
      for (let a = 0; a < 24; a++) {
        const q = spokes[a]; near[a] = at(x + q[0][0], y + q[0][1]); far[a] = Infinity;
        for (let r = 1; r < q.length; r++) { const u = at(x + q[r][0], y + q[r][1]); if (u < 0) break; far[a] = Math.min(far[a], u); }
      }
      for (let a = 0; a < 12; a++) {
        const both = Math.min(Math.max(near[(a + 23) % 24], near[a], near[a + 1]), Math.max(near[a + 11], near[a + 12], near[(a + 13) % 24])), ends = Math.max(far[a + 6], far[(a + 18) % 24]);
        best = Math.max(best, rise(...ARC.on, both / s[i]) * (1 - rise(...ARC.off, ends / s[i])));
      }
      by[i] = runs ? best * runs[i] : best;
    }
    return { by: smoother(w, h, seen)(by, 1), least };
  }
  /** The light that stands still and that `capDark` took out of the picture with the lamps: of what is over `held.least` as much as `share` (0 to 1) · `held.by` says,
   *  less what was let go already. `capped`: what `capDark` gave for `dark`. `blue`: how much of aurora's blue the moonlight hides (`lessMoonlit`).
   *  → { width, height, chs, light: chs per pixel in the level's units, part: how much of the sky above 20° has it, fills: how much of that sky has over half of its
   *  brightest twentieth }, or null when there is none. */
  function stillLight(dark, capped, held, share = 1, blue = 0) {
    if (!held || !capped || !(share > 0)) return null;
    const n = dark.width * dark.height, d = dark.rgba, c = capped.rgba, el = dark.elevation, chs = held.least.length / n, light = new Float32Array(chs * n);
    let any = false, sky = 0, part = 0;
    for (let i = 0; i < n; i++) {
      if (!(d[4 * i + 3] > 0)) continue;
      const s = share * held.by[i]; if (el[i] >= 20) { sky++; part += s; }
      if (s > 0) for (let q = 0; q < chs; q++) { const x = d[4 * i + q], y = c[4 * i + q] - x + s * Math.max(0, x - held.least[chs * i + q]); if (y > 0) { light[chs * i + q] = y; any = true; } }
    }
    if (!any) return null;
    if (blue > 0) for (let o = 0; o < 3 * n; o += 3) { const g = light[o + 1]; if (g > light[o + 2]) light[o + 2] += blue * Math.max(0, Math.min(light[o], AURORA_BLUE * g) - light[o + 2]); }
    const v = new Float32Array(sky), most = (i) => (chs === 3 ? Math.max(light[3 * i], light[3 * i + 1], light[3 * i + 2]) : light[i]); let m = 0, fills = 0;
    for (let i = 0; i < n; i++) if (el[i] >= 20 && d[4 * i + 3] > 0) v[m++] = most(i);
    const half = m > 0 ? nth(v, 0, m, Math.trunc(0.95 * (m - 1))) / 2 : 0; for (let j = 0; j < m; j++) if (v[j] > half) fills++;
    return { width: dark.width, height: dark.height, chs, light, part: sky > 0 ? part / sky : 0, fills: m > 0 ? fills / m : 0 };
  }
  /** How much of a color camera's still light is drawn while its sky has no verdict, 0 to 1. Cloud lit from above by aurora is green as well, and lies evenly over much
   *  of the sky without stars. An arc has darker sky beside it, and stars are seen beside it and through it. So still light over much of the sky (`fills`, WIDE.fills) is
   *  drawn at WIDE.gain, unless `stars` (`starsAbout`, asked for only then) are seen. (Drawn as at the present, 153 camera-hours without a Moon that turned out cloudy
   *  all through keep two fifths of such light, and the worst of them, RABB on 2026-03-08 at 07:20 UT, is drawn at 27 of 255 instead of 120. The still aurora of 197
   *  clear hours keeps four fifths. Fill alone or stars alone cost more aurora for the same cloud.) */
  const WIDE = Object.freeze({ fills: [0.25, 0.45], stars: [0.6, 0.7], gain: 0.2 });
  const wideShare = (still, stars) => { const wide = rise(...WIDE.fills, still.fills); return wide > 0 ? 1 - (1 - WIDE.gain) * wide * (1 - rise(...WIDE.stars, stars())) : 1; };
  /** Whether stars are seen in a color camera's tiles about a minute (`starsSeen`, by the red channel): in the half hour around it, or the last one there is. 0.5: no. A montage is read once, 8 ms. */
  const starred = new WeakMap();
  function starsAbout(montage, minute, camera, lookup, hour) {
    let had = starred.get(montage);
    if (!had || had.lookup !== lookup) {
      const points = starPoints(Array.from({ length: 60 }, (_, m) => (m % 2 ? null : montageImage(montage, m, camera, lookup, true))), lookup, hour);
      starred.set(montage, had = { lookup, points, last: points.reduce((a, p, j) => (p.some(x => x === x) ? 2 * j : a), 0) });
    }
    const to = Math.min(had.last, minute + 15); return starsSeen(had.points, Math.max(0, to - 30), to);
  }
  /** `image` (what is left over the dark level) with the light that stands still (`still`: `stillLight`) put over it, for a picture drawn from its curves `floors` up to `full`.
   *  It fills the room that is left under `full` and never passes it (h / √(1 + h²/room²), by the strongest channel, so the hue stays): a storm's own light keeps its place on the scale, and
   *  a green arc does not go white. In a picture with `free` it is light of aurora's color. `still.under`: the picture before `grayed`, which lifts what lies under the curves
   *  to them. A minute without the light is as far under them as the light is over what a dark sky holds, and what is put back has to fill that first (an arc that left at
   *  minute 57 of an hour without a verdict was drawn to its end: a made-up one in RABB's hour of 2025-11-20 04 UT). */
  function withStill(image, still, lookup, moon, floors, full) {
    if (!still) return image;
    const w = image.width, h = image.height, src = image.rgba, out = Float32Array.from(src), free = image.free ? Float32Array.from(image.free) : null, read = curvesAt(lookup, moon, floors, w, h), at = new Float32Array(1 + floors.length), chs = still.chs, a = still.light;
    const same = still.width === w && still.height === h, under = still.under && still.under.width === w && still.under.height === h ? still.under.rgba : null, across = Array.from({ length: w }, (_, x) => between(x, w, still.width)), over = [0, 0, 0], more = [0, 0, 0];
    for (let y = 0; y < h; y++) {
      const [y0, y1, ty] = between(y, h, still.height);
      for (let x = 0; x < w; x++) {
        const i = y * w + x, o = 4 * i;
        if (!(src[o + 3] > 0)) continue;
        const [x0, x1, tx] = across[x], A = chs * (y0 * still.width + x0), B = chs * (y0 * still.width + x1), C = chs * (y1 * still.width + x0), D = chs * (y1 * still.width + x1);
        let any = false;
        for (let q = 0; q < chs; q++) { more[q] = same ? a[chs * i + q] : (a[A + q] * (1 - tx) + a[B + q] * tx) * (1 - ty) + (a[C + q] * (1 - tx) + a[D + q] * tx) * ty; if (more[q] > 0) any = true; }
        if (!any) continue;
        read(x, y, at);
        let top = 0, most = 0;
        for (let q = 0; q < chs; q++) { const v = src[o + q] - at[1 + q], own = under && v <= 0 ? Math.min(v, under[o + q] - at[1 + q]) : v; over[q] = Math.max(0, v); more[q] = Math.max(0, own + more[q]) - over[q]; top = Math.max(top, over[q]); most = Math.max(most, more[q]); }
        const room = full - top;
        if (!(room > 0) || !(most > 0)) continue;
        const k = 1 / Math.sqrt(1 + (most / room) ** 2); let now = 0;
        for (let q = 0; q < chs; q++) if (more[q] > 0) { const v = over[q] + k * more[q]; out[o + q] = at[1 + q] + v; now = Math.max(now, v); }
        if (free && now > top) free[i] += (1 - free[i]) * (now - top) / now;
      }
    }
    return Object.assign(makeImage(w, h, out), free ? { free } : null);
  }
  /** `dark` (`darkAt` or `frameDark`) held to what the sky without aurora can be (`most`, per pixel and channel: `skyMost`). What a
   *  pixel holds over it is in two parts, and each is let go as far as the pixel's light moved. As much as half of the sky at
   *  its elevation holds as well is no lamp: it is let go too in proportion to how far that is over the limit, all of it at
   *  twice. The rest is a lamp's, unless half of the sky stands at two to four times the limit: then the sky is full of aurora,
   *  and its brightest parts are no lamps (at the tiles' white nothing moves: REGO at LUCK, 2024-05-11).
   *  - `white`: `montageDark`'s. `haze`: whether a steady glow over the whole sky may be taken for haze (GLOW): then only what moved
   *    is let go, and `glow` says how surely, 0 to 1. Not for REGO, whose steady red skies are light (GILL, 2022-12-23 11 UT).
   *  - `unit`, `at` (its `looks`): for a color tile. Where half the sky stands over the limit in one channel, all three limits come down
   *    together, to 0.4 of a dark sky's: each channel losing as much as it may turned a storm's green to a deeper one (GILL,
   *    2024-05-11 06:10 UT: 1.4 of red to green became 1.9).
   *  - `open`, 0 to 1: how surely the sky is cloudy, when there is no limit (town light on cloud can be anything).
   *  A frame's level keeps its ratio, and what was let go goes to the third channel: scaled down instead, a lamp's edge came back
   *  wherever the sky stood over the limit. */
  function capDark(dark, most, { white = 0, haze = true, unit = null, at = null, open = 0 } = {}) {
    const n = dark.width * dark.height, d = dark.rgba, el = dark.elevation, chs = most.length / n, RINGS = 9;
    const counts = new Uint32Array(RINGS + 1), ringOf = (e) => Math.min(RINGS - 1, Math.trunc(e / 10));
    for (let i = 0; i < n; i++) if (el[i] > 0 && d[4 * i + 3] > 0) counts[ringOf(el[i]) + 1]++;
    for (let j = 0; j < RINGS; j++) counts[j + 1] += counts[j];
    const half = new Float32Array(RINGS * chs), v = new Float32Array(counts[RINGS]), put = new Uint32Array(RINGS), past = new Float32Array(n);
    for (let q = 0; q < chs; q++) {
      put.set(counts.subarray(0, RINGS));
      for (let i = 0; i < n; i++) if (el[i] > 0 && d[4 * i + 3] > 0) { const x = d[4 * i + q] / most[chs * i + q]; v[put[ringOf(el[i])]++] = x; past[i] = Math.max(past[i], x); }
      for (let j = 0; j < RINGS; j++) { const from = counts[j], to = counts[j + 1]; half[j * chs + q] = to > from ? Math.max(1, nth(v, from, to, (to - from) >> 1)) : 1; }
    }
    const own = chs === 3 && unit && at ? SKY[unit].dark : null, down = Float32Array.from({ length: RINGS }, (_, j) => (own ? 0.6 * ramp(Math.max(half[3 * j], half[3 * j + 1], half[3 * j + 2]), [1, 2]) : 0));
    let sky = 0, lit = 0, still = 0;
    for (let i = 0; i < n; i++) if (el[i] >= 20 && d[4 * i + 3] > 0) { v[sky++] = past[i]; if (past[i] > GLOW.past) { lit++; still += 2 - d[4 * i + 3]; } }
    const glow = haze && lit > 0 && white < GLOW.white ? rise(...GLOW.lit, lit / sky) * rise(...GLOW.still, still / lit) * (1 - rise(...GLOW.most, nth(v, 0, sky, sky >> 1))) : 0;
    const out = Float32Array.from(d), ring = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      if (!(d[4 * i + 3] > 0)) continue;
      const f = Math.max(0, Math.min(RINGS - 1, (el[i] - 5) / 10)), j = Math.min(RINGS - 2, Math.trunc(f)), g = f - j, moving = d[4 * i + 3] - 1;
      const lower = own ? (down[j] * (1 - g) + down[j + 1] * g) * at.low[i] : 0;
      let top = 0;
      for (let q = 0; q < chs; q++) top = Math.max(top, ring[q] = half[j * chs + q] * (1 - g) + half[(j + 1) * chs + q] * g);
      // (one share for the three colors: channel by channel, the green of a town's white light went and its red and blue stayed)
      const all = Math.max(moving, Math.min(1, top - 1)), rest = Math.max(moving, Math.min(1, Math.max(0, top / 2 - 1)));
      for (let q = 0; q < chs; q++) {
        const x = d[4 * i + q], m0 = most[chs * i + q], m = own ? m0 - lower * own[q] : m0;
        if (!(x > m)) continue;
        const shared = Math.min(x, m0 * ring[q]);
        let keep = x - all * (shared - m) - rest * (x - shared);
        if (glow > 0) keep += glow * (x - Math.max(0, 2 * moving - 1) * (x - m) - keep);
        out[4 * i + q] = keep + open * (x - keep);
      }
      if (dark.ratio) out[4 * i + 2] = d[4 * i] - out[4 * i];
      out[4 * i + 3] = 1;
    }
    return { width: dark.width, height: dark.height, rgba: out, elevation: el, ratio: dark.ratio, glow };
  }
  /** Where a w × h image's pixel lies among a dw × dh one's: [y0, y1, ty] of its row, or of its column. */
  const between = (k, size, dsize) => { const f = (k + 0.5) / size * dsize - 0.5, a = Math.max(0, Math.min(dsize - 1, Math.floor(f))); return [a, Math.min(dsize - 1, a + 1), Math.max(0, Math.min(1, f - a))]; };
  /** `image` less `dark`, read between its pixels when the image is a full frame. What is left can be negative. In a frame, where
   *  the tile says there is nothing over the dark level (`frameDark`'s ratio at 1), each pixel's own value goes, not the tile
   *  pixel's mean: a lamp's sharp edge would stay as a fringe. */
  function lessDark(image, dark) {
    const w = image.width, h = image.height, dw = dark.width, dh = dark.height, d = dark.rgba, src = image.rgba, out = new Float32Array(src.length);
    const same = dw === w && dh === h, across = Array.from({ length: w }, (_, x) => between(x, w, dw));
    for (let y = 0; y < h; y++) {
      const [y0, y1, ty] = between(y, h, dh);
      for (let x = 0; x < w; x++) {
        const o = 4 * (y * w + x);
        if (!(src[o + 3] > 0)) continue;
        out[o + 3] = src[o + 3];
        if (same && !dark.ratio) { for (let q = 0; q < 3; q++) out[o + q] = src[o + q] - d[o + q]; continue; }
        const [x0, x1, tx] = across[x], a = 4 * (y0 * dw + x0), b = 4 * (y0 * dw + x1), r = 4 * (y1 * dw + x0), s = 4 * (y1 * dw + x1);
        const read = (q) => (d[a + q] * (1 - tx) + d[b + q] * tx) * (1 - ty) + (d[r + q] * (1 - tx) + d[s + q] * tx) * ty;
        if (dark.ratio) {
          const k = read(1), own = rise(0.9, 1, k), v = src[o], kept = read(2);
          out[o] = v - ((read(0) + kept) * (1 - own) + v * k * own) + kept;
        } else for (let q = 0; q < 3; q++) out[o + q] = src[o + q] - read(q);
      }
    }
    return makeImage(w, h, out);
  }
  /** What is `left` of a color tile over its dark level, with a channel that had no room for more raised to the smallest of those that had:
   *  at the tiles' white, less than 20 of 255 above the dark level, a channel cannot show light (from 50 on it can). A full Moon puts
   *  a sky's blue there, and its green over cloud, and what was left of white cloud was yellow or red (LUCK, 2024-01-25 07:10 UT;
   *  GILL, 2024-03-24 06:30 UT). Aurora keeps its hue: the smallest is the red of a green arc, or the green of a red one.
   *  With the `picture` itself, a channel counts as short of room up to 90 over the dark level, and where the picture has it at white: what was over the
   *  level of a bright arc that is white in the picture was orange (RABB, 2024-03-24 06:10 UT: 202, 254, 241 over 80, 142, 205). White is the color of
   *  moonlit cloud too, so this is for a sky known to be clear. */
  const ROOM = Object.freeze([20, 50]), ROOM_CLEAR = Object.freeze([20, 90]), AT_WHITE = Object.freeze([246, 254]);
  function withRoom(left, dark, picture = null) {
    const n = left.width * left.height, src = left.rgba, d = dark.rgba, px = picture && picture.rgba, span = px ? ROOM_CLEAR : ROOM, room = [0, 0, 0];
    let out = null;
    for (let i = 0; i < n; i++) {
      const o = 4 * i;
      if (!(src[o + 3] > 0) || (255 - Math.max(d[o], d[o + 1], d[o + 2]) >= span[1] && !(px && Math.max(px[o], px[o + 1], px[o + 2]) > AT_WHITE[0]))) continue;
      for (let q = 0; q < 3; q++) room[q] = Math.min(rise(...span, 255 - d[o + q]), px ? 1 - rise(...AT_WHITE, px[o + q]) : 1);
      for (let q = 0; q < 3; q++) {
        const a = (q + 1) % 3, b = (q + 2) % 3, u = room[a], v = room[b], x = src[o + a], y = src[o + b], both = Math.min(u, v);
        if (room[q] === 1 || !(u + v > 0)) continue;
        const least = both * Math.min(x, y) + (1 - both) * (u * x + v * y) / (u + v);
        if (src[o + q] < least) { out = out || Float32Array.from(src); out[o + q] += (1 - room[q]) * Math.max(u, v) * (least - src[o + q]); }
      }
    }
    return out ? makeImage(left.width, left.height, out) : left;
  }
  /** Reads the curves `floors` (one per channel: `skyLevels`) at a w × h image's pixels → (x, y, out): out[0] is how twilight lies over the
   *  sky there with the Sun over `west` (`duskShape`), out[1 + q] channel q's curve. By way of a coarse grid: they change slowly. The
   *  reader is kept with its `floors`: a picture's steps read the same curves one after the other. */
  const readers = new WeakMap();
  function curvesAt(lookup, moon, floors, w, h, west = null) {
    const had = readers.get(floors);
    if (had && had.lookup === lookup && had.moon === moon && had.w === w && had.h === h && had.west === west) return had.read;
    const N = 64, d = geometry(lookup, N, N, "directions"), ax = moon || [0, 0, 1], M = SKY_FLOOR_NODES - 1, chs = floors.length, span = skyFloorSpan(moon);
    const maps = Array.from({ length: Math.ceil((chs + 1) / 3) }, () => new Float32Array(4 * N * N)), left = [];
    for (let i = 0; i < N * N; i++) {
      const c = d[3 * i] * ax[0] + d[3 * i + 1] * ax[1] + d[3 * i + 2] * ax[2];
      if (c !== c) { left.push(i); continue; }
      const a = Math.min(M - 1e-3, Math.acos(clamp(c, -1, 1)) / DEG / span * M), j = Math.trunc(a), t = a - j;
      maps[0][4 * i] = west ? duskToward(d[3 * i], d[3 * i + 1], d[3 * i + 2], west) : 1;
      for (let q = 1; q <= chs; q++) { const f = floors[q - 1]; maps[q < 3 ? 0 : 1][4 * i + q % 3] = f[j] * (1 - t) + f[j + 1] * t; }
      for (const m of maps) m[4 * i + 3] = 1;
    }
    for (const m of maps) fillStrokes(m, N, N, left);          // (grown past the rim)
    const across = Array.from({ length: w }, (_, x) => between(x, w, N)), down = Array.from({ length: h }, (_, y) => between(y, h, N));
    const read = (x, y, out) => {
      const X = across[x], Y = down[y], tx = X[2], ty = Y[2], a = 4 * (Y[0] * N + X[0]), b = 4 * (Y[0] * N + X[1]), r = 4 * (Y[1] * N + X[0]), s = 4 * (Y[1] * N + X[1]);
      for (let q = 0; q <= chs; q++) { const m = maps[q < 3 ? 0 : 1], p = q % 3; out[q] = (m[a + p] * (1 - tx) + m[b + p] * tx) * (1 - ty) + (m[r + p] * (1 - tx) + m[s + p] * tx) * ty; }
      return out;
    };
    readers.set(floors, { lookup, moon, w, h, west, read });
    return read;
  }
  /** In twilight a camera's sky changes by the minute, and cloud and haze are lit from below the horizon, so what is left of
   *  `image` over its curves (`floors`, one per channel) is drawn only where it stands `times` over what twilight itself can hold
   *  there, in any one channel: the middle camera's twilight for THEMIS's counts, the most for the rest. (FSMI, 2024-05-11 07:10 UT, the
   *  Sun 12° down: at 1.5 to 3 times the most, until 2026-12-21, a third of the sky's storm aurora was left out.) The rule comes in
   *  as twilight's most grows from a twentieth to three tenths of a dark sky.
   *  → { image, out: the share of the light above 16° of elevation, and over the noise, that was left out }. */
  const DUSK_GATE = Object.freeze({ counts: { of: "dusk", times: [1, 2] }, other: { of: "duskMost", times: [1.5, 3] } }), DUSK_IN = Object.freeze([0.05, 0.3]);
  function lessDusk(image, lookup, moon, floors, unit, { sun, west = null }) {
    const E = duskOf(sun) * rise(...DUSK_IN, duskShare(unit, sun)), S = SKY[unit], gate = DUSK_GATE[unit] || DUSK_GATE.other, chs = S.dark.length;
    if (!(E > 0)) return { image, out: 0 };
    const w = image.width, h = image.height, src = image.rgba, out = Float32Array.from(src), read = curvesAt(lookup, moon, floors, w, h, west), at = new Float32Array(chs + 1), least = 0.02 * LIGHT_TOP[unit === "smile" ? "color" : unit];
    const d = geometry(lookup, w, h, "directions"), high = Math.sin(LOW_FADE[1] * DEG);
    let all = 0, gone = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, o = 4 * i;
      if (!(src[o + 3] > 0)) continue;
      read(x, y, at);
      let k = 0, most = 0;
      for (let q = 0; q < chs; q++) { const t = S[gate.of][q] * at[0] * E, v = src[o + q] - at[1 + q]; most = Math.max(most, v); k = Math.max(k, rise(gate.times[0] * t, gate.times[1] * t, v)); }
      if (most > least && d[3 * i + 2] > high) { all += most; gone += (1 - k) * most; }
      if (k < 1) for (let q = 0; q < chs; q++) { const f = at[1 + q], v = src[o + q] - f; out[o + q] = f + Math.min(0, v) + k * Math.max(0, v); }
    }
    return { image: makeImage(w, h, out), out: all > 0 ? gone / all : 0 };
  }
  /** A color picture's light over its curves (`floors`), its color told by the three channels together. Each channel's level is put over
   *  its own noise, and where the light is faint one channel or another passed it alone, pixel by pixel: a moonlit sky with a little haze
   *  was drawn in streaks of red, green and blue (PFRR and RESU, 2026-12-22 06:29 UT). So, with the 5 × 5 mean of what is over the
   *  curves (before anything is cut off at zero):
   *    - no light where no channel's mean is over its curve;
   *    - faint light has the color of the mean, each channel counted from the middle of the steady sky's values (as far under the curves as
   *      half the sky is), and as much of it as the pixel's own three channels have of that color, or the mean has where it is within the grain;
   *    - from six times the grain on, the picture as it is, faint to bright from two. */
  function trueHue(image, lookup, moon, floors) {
    const w = image.width, h = image.height, n = w * h, src = image.rgba, out = Float32Array.from(src), read = curvesAt(lookup, moon, floors, w, h), at = new Float32Array(4);
    const v = new Float32Array(4 * n), a = new Float32Array(4 * n), mean = new Float32Array(3 * n), off = [0, 0, 0];                       // (v's and a's fourth: the weight)
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (src[4 * i + 3] > 0) { const o = 4 * i; read(x, y, at); v[o] = src[o] - at[1]; v[o + 1] = src[o + 1] - at[2]; v[o + 2] = src[o + 2] - at[3]; v[o + 3] = 1; }
    for (let y = 0; y < h; y++) for (let o = 4 * y * w, first = o, end = o + 4 * w; o < end; o++) {                                      // 1 4 6 4 1 across, then down
      let s = 6 * v[o];
      if (o - 4 >= first) { s += 4 * v[o - 4]; if (o - 8 >= first) s += v[o - 8]; }
      if (o + 4 < end) { s += 4 * v[o + 4]; if (o + 8 < end) s += v[o + 8]; }
      a[o] = s;
    }
    for (let i = 0, W4 = 4 * w; i < n; i++) {
      const o = 4 * i;
      if (!(v[o + 3] > 0)) continue;
      const u1 = o - W4 >= 0, u2 = o - 2 * W4 >= 0, d1 = o + W4 < 4 * n, d2 = o + 2 * W4 < 4 * n;
      let ws = 0;
      for (let q = 3; q >= 0; q--) {
        const j = o + q, s = 6 * a[j] + (u1 ? 4 * a[j - W4] : 0) + (u2 ? a[j - 2 * W4] : 0) + (d1 ? 4 * a[j + W4] : 0) + (d2 ? a[j + 2 * W4] : 0);
        if (q === 3) ws = s; else mean[3 * i + q] = s / ws;
      }
    }
    const some = new Float32Array(n), rest = new Float32Array(n);
    let grain = 1e-6;
    for (let q = 0; q < 3; q++) {
      let m = 0;
      for (let i = 0; i < n; i += 3) if (src[4 * i + 3] > 0) { some[m] = v[4 * i + q]; rest[m++] = Math.abs(v[4 * i + q] - mean[3 * i + q]); }
      if (m < 64) return image;
      off[q] = Math.max(0, -nth(some, 0, m, m >> 1)); grain = Math.max(grain, nth(rest, 0, m, m >> 1) / 0.6745);
    }
    for (let i = 0; i < n; i++) {
      const o = 4 * i;
      if (!(src[o + 3] > 0)) continue;
      const m = Math.max(mean[3 * i], mean[3 * i + 1], mean[3 * i + 2]), t = rise(2, 6, m / grain);
      if (t >= 1) continue;
      let top = 1e-9, along = 0, all = 0;
      for (let q = 0; q < 3; q++) top = Math.max(top, mean[3 * i + q] + off[q]);
      for (let q = 0; q < 3; q++) { const c = Math.max(0, mean[3 * i + q] + off[q]) / top; along += c * v[o + q]; all += c * c; }
      const own = rise(1, 3, m / grain), much = m > 0 && all > 0 ? own * Math.max(0, along / all) + (1 - own) * m : 0;
      for (let q = 0; q < 3; q++) { const x = v[o + q], l = (1 - t) * much * Math.max(0, mean[3 * i + q] + off[q]) / top + t * Math.max(0, x); out[o + q] = src[o + q] - x + (l > 0 ? l : Math.min(0, x)); }
    }
    return makeImage(w, h, out);
  }
  /** Light with the color of lamps: red over green over blue, as sodium light has on cloud and haze, and what is left of moonlit cloud
   *  once a tile's blue is at white. Aurora's red has little green, and its green little red. */
  const lampLit = (r, g, b) => r > 1.25 * g && g > 1.3 * b && g > 0.25 * r;
  /** A paler yellow, as town light has in clear air (IOWA: 110, 97, 60): red about as strong as green, and both over blue. Some aurora has it, where
   *  red lies over green, so it counts only where it fills the sky. */
  const PALE_FILLS = Object.freeze({ sky: Object.freeze([0.85, 0.95]), light: Object.freeze([0.6, 0.9]) }), LAMPS_MOST = Object.freeze([0.5, 0.75]), paleLit = (r, g, b) => r > 0.95 * g && r < 1.6 * g && g > 1.25 * b;
  /** What of a color picture's light over its curves (above 16° of elevation, over a tenth of the top as drawn) is town light: { share: the
   *  part that is lamp-colored, pale: that or a paler yellow, both 0 to 1, and 0 when that light covers under a twentieth of the sky, town: how surely it is
   *  town light on cloud or haze, by its share, and fills: how surely a pale yellow light fills the sky (PALE_FILLS), both 0 to 1 }. By degrees: at one
   *  threshold RANK's aurora went out for the two minutes that its share stood at 0.51 (2026-02-17 04:41 UT). (IOWA, 7 minutes of
   *  four nights from September to December 2026: the light covers the whole sky, and 98 % of it or more is pale. In six storms from 2023 to 2026, with
   *  light over 90 % of the sky and no lamps near, 56 camera-minutes: 43 % at most.) */
  function lampShare(image, lookup, moon, floors) {
    const w = image.width, h = image.height, src = image.rgba, read = curvesAt(lookup, moon, floors, w, h), at = new Float32Array(4), d = geometry(lookup, w, h, "directions"), high = Math.sin(LOW_FADE[1] * DEG), least = 0.06 * LIGHT_TOP.color;
    let sky = 0, over = 0, all = 0, lamp = 0, pale = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!(src[4 * i + 3] > 0) || !(d[3 * i + 2] > high)) continue;
      read(x, y, at); sky++;
      const r = Math.max(0, src[4 * i] - at[1]), g = Math.max(0, src[4 * i + 1] - at[2]), b = Math.max(0, src[4 * i + 2] - at[3]), m = Math.max(r, g, b);
      if (!(m > least)) continue;
      over++; all += m; if (lampLit(r, g, b)) lamp += m; else if (paleLit(r, g, b)) pale += m;
    }
    if (!(over > 0.05 * sky)) return { share: 0, pale: 0, town: 0, fills: 0 };
    return { share: lamp / all, pale: (lamp + pale) / all, town: rise(...LAMPS_MOST, lamp / all), fills: rise(...PALE_FILLS.sky, over / sky) * rise(...PALE_FILLS.light, (lamp + pale) / all) };
  }
  /** A color picture whose light over its curves is gray, the least of its three channels: all of it as far as `every` says (0 to 1), and where it is
   *  lamp-colored (`pale`: or a paler yellow) as far as `share` says. For cloud: its hue is that of whatever lights it, less the channels at the tiles' white (under a full Moon GILL's and PINA's
   *  drew as red aurora, 2024-03-24 and 2024-02-24).
   *  - `other`, 0 to 1: how far all that is not green goes gray, and dim: what is left over the dark level of a moonlit sky with little green in it,
   *    in small patches by a mast, a tree or the Moon. `picture`: the sky's own (`auroraHue`). */
  function grayed(image, lookup, moon, floors, { every = 0, share = 1, pale = false, other = 0, picture = null } = {}) {
    const w = image.width, h = image.height, src = image.rgba, out = Float32Array.from(src), read = curvesAt(lookup, moon, floors, w, h), at = new Float32Array(4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = 4 * (y * w + x);
      if (!(src[o + 3] > 0)) continue;
      read(x, y, at);
      const r = Math.max(0, src[o] - at[1]), g = Math.max(0, src[o + 1] - at[2]), b = Math.max(0, src[o + 2] - at[3]);
      const k = lampLit(r, g, b) || (pale && paleLit(r, g, b)) ? Math.max(every, share, other) : other > every && (!greenLit(r, g, b) || redder(picture, o)) ? other : every;
      if (k > 0) { const m = Math.min(r, g, b), dim = 1 - (1 - CLOUDY_GAIN) * (k > every && k === other ? k - every : 0); for (let q = 0; q < 3; q++) out[o + q] = at[1 + q] + dim * (m + (1 - k) * ([r, g, b][q] - m)); }
    }
    return makeImage(w, h, out);
  }
  /** A color picture's light over its curves, with what has the Moon's color drawn in gray at CLOUDY_GAIN, as far as `share` (0 to 1) says: gray, as cloud
   *  and haze are under the Moon, and blue, as the clear sky is. Aurora is green over blue, or red over green with little blue, or violet over both.
   *  (Red over green alone counted until 2026-12-22, and broken cloud drew bright pink: its red stands out most over a moonlit sky. LUCK,
   *  2024-03-24 06:59 UT. And green over blue alone, with red as strong: cloud whose blue the moonlight hides, drawn pale yellow. RABB, 2024-02-24 06:52 UT.) { image, part: how much of the light above 16° that is }. (In the moonlit hours of `moonlitCloud` a tenth or less of the
   *  light was that in 17 of the 25 clear skies that drew any, with every bright aurora among them, and over half in 5 of the 11 cloudy ones not
   *  dimmed as a whole.)
   *  - `dim`, 0 to 1: how much of that dimming is still to do (a camera under a verdict of cloud is drawn dim already).
   *  - `blue`, 0 to 1: how much of aurora's blue the moonlight hides. A full Moon puts a clear sky's blue at half of the tiles' range and more, and
   *    green light came out olive (ATHA with a storm laid over it: 25, 28, 5). Green light is given back the blue it has in dark skies, 0.7 of its green
   *    (0.66 to 0.78 in the storm of 2024-10-11), and never more than its red. */
  const MOON_HUE = Object.freeze([0.1, 0.3]), AURORA_BLUE = 0.7;
  function lessMoonlit(image, lookup, moon, floors, share, { dim = 1, blue = 0 } = {}) {
    const w = image.width, h = image.height, src = image.rgba, out = Float32Array.from(src), read = curvesAt(lookup, moon, floors, w, h), at = new Float32Array(4), d = geometry(lookup, w, h, "directions"), high = Math.sin(LOW_FADE[1] * DEG);
    let all = 0, part = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, o = 4 * i;
      if (!(src[o + 3] > 0)) continue;
      read(x, y, at);
      const r = Math.max(0, src[o] - at[1]), g = Math.max(0, src[o + 1] - at[2]), b = Math.max(0, src[o + 2] - at[3]), m = Math.max(r, g, b);
      if (!(m > 0)) continue;
      const by = Math.max(1e-6, r), beside = rise(0.4, 0.6, b / by), pink = beside * (1 - rise(1, 1.2, b / by)), pale = beside * (1 - rise(1, 1.12, g / by));
      const moonlit = 1 - rise(...MOON_HUE, Math.max((g - b) * (1 - pale), (r - g) * (1 - pink)) / m), k = share * moonlit, gray = Math.min(r, g, b) * (1 - (1 - CLOUDY_GAIN) * dim);
      const light = [r, g, g >= r && g > b && !lampLit(r, g, b) ? b + blue * Math.max(0, Math.min(r, AURORA_BLUE * g) - b) : b];
      for (let q = 0; q < 3; q++) if (light[q] > 0) out[o + q] = at[1 + q] + (1 - k) * light[q] + k * gray;
      if (d[3 * i + 2] > high) { all += m; part += m * moonlit; }
    }
    return { image: makeImage(w, h, out), part: all > 0 ? share * part / all : 0 };
  }
  /** What of a color picture's light over its curves (above 16° of elevation) has aurora's color: { hued: by how bright it is, lit: the share of the sky
   *  that has light, over a tenth of the lowest top, gray: the picture has no color at all }. That color is green, and as far as `dark` (0 to 1: no Moon)
   *  says violet and deep red, as in storms: what is left of moonlit cloud can be red. Cloud is gray, brown, white or a pale blue, whatever
   *  lights it. (HUE_KEEP is set by the TREx RGB and SMILE cameras' nights with verdicts, SKY-RULES has the numbers.) `picture`: the sky's own picture.
   *  Where that has more red than green the light is not green, whatever is left over the dark level: town light on cloud is brown, and its level can be
   *  redder still (WASH, 2026-12-25 03:29 UT). Where it has the color of lamps, deep red over its level counts only with green in the same sky: without
   *  it, it is town light that changed (TOOL, 2025-12-20 05:48 UT). Nor does a small red or violet patch alone (TOOL, 2026-03-05 05:48 UT). */
  const HUE_KEEP = Object.freeze([0.3, 0.6]), HUE_LIT = Object.freeze([0.01, 0.03]), NO_COLOR = Object.freeze([6, 0.01]);     // (NO_COLOR: channels that differ by more, of 255, in over this share of the sky)
  const greenLit = (r, g, b) => g > 1.15 * r && g > 1.1 * b;
  const violetLit = (r, g, b) => r > 1.1 * g && b > 1.1 * g, deepRedLit = (r, g, b) => r > 2.2 * g;
  const warmLit = (r, g, b) => Math.max(r, g) > 1.25 * b;                          // red, orange and yellow: aurora's where red lies over green, in a sky with the red line
  const redder = (picture, o) => !!picture && picture.rgba[o] > picture.rgba[o + 1];
  /** How surely a color picture shows the red line of oxygen, 0 to 1: the share of its sky above 30° that is deep red itself (over 2.2 times its green, 60 of
   *  255 and more, with 0.42 of its green or more in blue). Town light is amber, with little blue, and its red under 2.1 times its green: of 14,288
   *  color pictures of 230 hours, those of two storms had more than 3 % (PFRR 3 to 26 % and TOOL 3 to 22 %, 2025-11-12 06 UT), and with the Moon
   *  up a cloudy RABB. PFRR's red arcs were called town light, and drawn almost black, until 2026-12-24. */
  const RED_LINE = Object.freeze([0.01, 0.03]);
  function redLine(picture, lookup) {
    const w = picture.width, h = picture.height, px = picture.rgba, d = geometry(lookup, w, h, "directions");
    let sky = 0, red = 0;
    for (let i = 0; i < w * h; i++) {
      const o = 4 * i;
      if (!(px[o + 3] > 0) || !(d[3 * i + 2] > 0.5)) continue;
      sky++; if (px[o] >= 60 && px[o] > 2.2 * px[o + 1] && px[o + 2] > 0.42 * px[o + 1]) red++;
    }
    return sky > 0 ? rise(...RED_LINE, red / sky) : 0;
  }
  /** The same for a minute of a camera-hour's tiles, held over the minutes between: the most of any three minutes in a row that show it, up to RED_HELD minutes away.
   *  Red aurora flares and fades within minutes, and its share fell under the limit while green arcs and red were still over the sky (PFRR and TOOL, 2025-11-12 06:36
   *  to 06:54 UT, were drawn dim and gray). One minute alone does not count: a test pattern or a torn picture has red too. Each minute is read once. */
  const RED_HELD = 12, reds = new WeakMap();
  function redHeld(montage, minute, camera, lookup) {
    let had = reds.get(montage);
    if (!had || had.lookup !== lookup) reds.set(montage, had = { lookup, at: new Map() });
    const of = (m) => { if (m < 0 || m > 59) return 0; if (!had.at.has(m)) { const tile = montageImage(montage, m, camera, lookup, true); if (!tile) return 0; had.at.set(m, redLine(tile, lookup)); } return had.at.get(m); };
    let most = of(minute);
    for (let m = minute - RED_HELD; m <= minute + RED_HELD && most < 1; m++) most = Math.max(most, Math.min(of(m - 1), of(m), of(m + 1)));
    return most;
  }
  function auroraHue(image, lookup, moon, floors, { picture = image, dark = 0, red = 0 } = {}) {
    const w = image.width, h = image.height, src = image.rgba, px = picture.rgba, read = curvesAt(lookup, moon, floors, w, h), at = new Float32Array(4), d = geometry(lookup, w, h, "directions"), high = Math.sin(LOW_FADE[1] * DEG);
    let sky = 0, lit = 0, all = 0, hued = 0, colored = 0, green = 0, amber = 0, storm = 0, wide = 0, warm = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, o = 4 * i;
      if (!(src[o + 3] > 0) || !(d[3 * i + 2] > high)) continue;
      read(x, y, at); sky++;
      if (Math.max(px[o], px[o + 1], px[o + 2]) - Math.min(px[o], px[o + 1], px[o + 2]) > NO_COLOR[0]) colored++;
      const r = src[o] - at[1], g = src[o + 1] - at[2], b = src[o + 2] - at[3], m = Math.max(r, g, b);
      if (!(m > 0)) continue;
      if (m > 0.1 * LIGHT_TOP.color) lit++;
      all += m;
      if (greenLit(r, g, b)) { if (!redder(picture, o)) { hued += m; if (m > 0.1 * LIGHT_TOP.color) green++; } else warm += m; }
      else if (violetLit(r, g, b) || deepRedLit(r, g, b)) {
        if (!violetLit(r, g, b) && lampLit(px[o], px[o + 1], px[o + 2])) amber += m; else { storm += m; if (m > 0.1 * LIGHT_TOP.color) wide++; }
      } else if (warmLit(r, g, b)) warm += m;
    }
    const wideOf = sky > 0 ? dark * rise(...HUE_LIT, (green + wide) / sky) : 0, amberOf = sky > 0 ? Math.max(red, dark * rise(...HUE_LIT, green / sky)) : 0;
    hued += Math.max(red, wideOf) * storm + amberOf * amber + red * warm;
    return { hued: all > 0 ? hued / all : 0, lit: sky > 0 ? lit / sky : 0, gray: !(colored > NO_COLOR[1] * sky), storm: Math.max(red, wideOf), amber: amberOf, red };
  }
  /** Where a color picture's light over its curves has aurora's color, 0 to 1 for each pixel: the colors of `auroraHue`, by degrees, as far as `hue` (what it
   *  gave) says that they count in this sky. The color is that of the light within two pixels, by 1 4 6 4 1 both ways: the middle of a green
   *  arc that is white in the picture is aurora, and a wide white patch is not. Without `floors`: of the picture as it is. */
  const SPOT = Object.freeze({ green: [1.05, 1.2], blue: [1.02, 1.12], deep: [1.8, 2.2], warm: [1.05, 1.25] });
  function auroraSpots(image, lookup, moon, floors, { picture = image, hue = {} } = {}) {
    const w = image.width, h = image.height, n = w * h, src = image.rgba, px = picture.rgba, read = floors ? curvesAt(lookup, moon, floors, w, h) : null, at = new Float32Array(4), out = new Float32Array(n), K = [1, 4, 6, 4, 1], over = (a, b) => (b > 1e-6 ? a / b : a > 0 ? 9 : 0);
    const v = new Float32Array(6 * n), a = new Float32Array(6 * n);      // the light, and the picture's own color
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const o = 4 * i;
      if (!(src[o + 3] > 0)) continue;
      if (read) read(x, y, at);
      for (let q = 0; q < 3; q++) { v[6 * i + q] = Math.max(0, src[o + q] - (read ? at[1 + q] : 0)); v[6 * i + 3 + q] = px[o + q]; }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let q = 0; q < 6; q++) { let s = 0; for (let k = -2; k <= 2; k++) if (x + k >= 0 && x + k < w) s += K[k + 2] * v[6 * (y * w + x + k) + q]; a[6 * (y * w + x) + q] = s; }
    const c = new Float32Array(6);
    for (let i = 0; i < n; i++) {
      if (!(src[4 * i + 3] > 0)) continue;
      for (let q = 0; q < 6; q++) { let s = 0; for (let k = -2; k <= 2; k++) { const j = i + k * w; if (j >= 0 && j < n) s += K[k + 2] * a[6 * j + q]; } c[q] = s; }
      const [r, g, b] = c, brown = (1 - (hue.red || 0)) * rise(1, 1.05, over(c[3], c[4])), lamps = lampLit(c[3], c[4], c[5]);
      const green = (1 - brown) * rise(...SPOT.green, over(g, r)) * rise(...SPOT.blue, over(g, b)), violet = (hue.storm || 0) * rise(...SPOT.blue, over(Math.min(r, b), g));
      out[i] = Math.max(green, violet, (lamps ? hue.amber || 0 : hue.storm || 0) * rise(...SPOT.deep, over(r, g)), (hue.red || 0) * rise(...SPOT.warm, over(Math.max(r, g), b)));
    }
    return out;
  }
  /** Where the whole picture (`image`) of a color camera without a verdict goes past the cap, 0 to 1 for each pixel. The color of a whole picture does not tell: around
   *  the Moon, and low in a moonlit sky, the sky itself is green enough (PFRR, 2026-12-25 07:40 to 07:56 UT, was drawn at 183 to 246 of 255 where the light of that
   *  minute over its dark sky came to 38). So the light alone of the same minute decides, as "only the light" draws it: `light`, its picture with `free` (`auroraSpots`), or
   *  null where there is none, and what `drawnAt` needs (`moon`, `glare`, `around`, `floors`, `gain`). `full`: the top that picture is drawn at.
   *  - It counts where it has aurora's color and is bright itself in that picture, away from the Moon: BRIGHT. It starts where light passes the cap. (On the scale of the
   *    lowest top, moonlit haze of 55 counts beside an arc of 228 was bright: GILL, 2024-02-27 03:33 UT.)
   *  - There the light is drawn in full, and the sky under it stays under the cap: underCap(sky) + light. */
  const BRIGHT = Object.freeze([UNJUDGED_TOP, 1.5 * UNJUDGED_TOP]);
  function wholeSpots(image, light, lookup, { moon = null, glare = 0, around = [], floors = null, gain = 1, full = 0 } = {}) {
    const w = image.width, h = image.height, n = w * h, out = new Float32Array(n);
    if (!light || !light.free || !floors) return out;
    const px = image.rgba, at = drawnAt(light, lookup, { moon, glare, around, floors, gain, full: Math.max(LIGHT_TOP.color, full), low: false }), over = drawnAt(light, lookup, { floors, moon });
    for (let i = 0; i < n; i++) {
      const o = 4 * i, by = px[o + 3] > 0 && light.free[i] > 0 ? light.free[i] * rise(...BRIGHT, at(i)) : 0;
      if (!(by > 0)) continue;
      const all = Math.min(1, Math.max(px[o], px[o + 1], px[o + 2]) / 255), lit = by * Math.min(all, over(i)), held = underCap(all);
      if (all > held) out[i] = clamp((underCap(all - lit) + lit - held) / (all - held), 0, 1);
    }
    return out;
  }
  /** `image` (its first channel) with its faint parts smoothed: a frame's grain, seen at last once its dark sky is out. Where the
   *  5 × 5 mean is under two deviations of the grain, the mean; past five, the picture as it is; in between, between them. */
  function lessGrain(image) {
    const w = image.width, h = image.height, src = image.rgba, K = [1, 4, 6, 4, 1], a = new Float32Array(w * h), wa = new Float32Array(w * h), out = Float32Array.from(src);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, ws = 0;
      for (let k = -2; k <= 2; k++) { const u = x + k; if (u >= 0 && u < w && src[4 * (y * w + u) + 3] > 0) { s += K[k + 2] * src[4 * (y * w + u)]; ws += K[k + 2]; } }
      a[y * w + x] = s; wa[y * w + x] = ws;
    }
    const mean = new Float32Array(w * h), off = new Float32Array((w * h >> 3) + w);
    let m = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!(src[4 * i + 3] > 0)) continue;
      let s = 0, ws = 0;
      for (let k = -2; k <= 2; k++) { const v = y + k; if (v >= 0 && v < h) { s += K[k + 2] * a[v * w + x]; ws += K[k + 2] * wa[v * w + x]; } }
      mean[i] = s / ws;
      if (((x + y) & 7) === 0) off[m++] = Math.abs(src[4 * i] - mean[i]);
    }
    if (m < 64) return image;
    const grain = Math.max(1e-6, nth(off, 0, m, m >> 1) / 0.6745);
    for (let i = 0; i < w * h; i++) {
      if (!(src[4 * i + 3] > 0)) continue;
      const t = Math.max(0, Math.min(1, (mean[i] / grain - 2) / 3));
      out[4 * i] = mean[i] + (src[4 * i] - mean[i]) * t * t * (3 - 2 * t);
    }
    return makeImage(w, h, out);
  }

  /** The column the Moon at `dir` stands in, as a share of the frame's width, or null: below the lookup's rim, carried on in a straight
   *  line from 1° and 11° above it. (LUCK, 2023-12-01 02:36 UT: the Moon 6–8° up, where no lookup reaches, spilled as well.) */
  function moonColumn(lookup, dir) {
    const own = frameAt(lookup, dir);
    if (own) return own.u;
    const el = Math.asin(clamp(dir[2], -1, 1)) / DEG, h = Math.hypot(dir[0], dir[1]) || 1, [a, b] = [1, 11].map(x => { const e = (lookup.minElevationDeg + x) * DEG, p = frameAt(lookup, [dir[0] / h * Math.cos(e), dir[1] / h * Math.cos(e), Math.sin(e)]); return p && p.u; });
    return a == null || b == null || el < -1 ? null : a + (a - b) * (lookup.minElevationDeg + 1 - el) / 10;
  }
  /** Where a station's camera sees `dir` (east, north, up) in its frame, { u, v } as shares of its width and height, or null. */
  function frameAt(lookup, dir) {
    const k = R_E / (R_E + lookup.altitudeKm), el = Math.asin(clamp(dir[2], -1, 1)), g = Math.acos(clamp(k * Math.cos(el), -1, 1)) - el, az = Math.atan2(dir[0], dir[1]), s = Math.sin(g) / Math.sin(lookup.gammaMax);
    return g <= lookup.gammaMax ? frameUV(lookup, (s * Math.sin(az) + 1) / 2 * lookup.size, (1 - s * Math.cos(az)) / 2 * lookup.size) : null;
  }
  /** `image` (its first channel) without the columns the Moon overflowed into: REGO's sensor spills a saturated Moon along its
   *  own columns, two to five of 512, up to the frame's edge (LUCK and TALO, 2024-03-24). `x`: the Moon's column, as a share of the
   *  width. A column within 2 % of it that stands 8 % over the columns to both sides, row by row, in more than seven in ten of the
   *  rows, is filled between its neighbors; the image itself when there is none. (Row by row: near the disc's edge a whole
   *  column holds only low, bright sky, and stood over the ones farther in without any spill.) */
  function lessBloom(image, x) {
    const w = image.width, h = image.height, src = image.rgba, x0 = Math.round(x * w - 0.5), near = Math.max(1, Math.round(0.02 * w)), v = new Float32Array(Math.max(h, 2 * near + 4)), beside = new Float32Array(h);
    const has = (y, c) => c >= 0 && c < w && src[4 * (y * w + c) + 3] > 0;
    for (let y = 0; y < h; y++) {
      let n = 0, sides = 0;
      for (let k = near + 1; k <= 2 * near + 2; k++) { if (has(y, x0 - k)) { v[n++] = src[4 * (y * w + x0 - k)]; sides |= 1; } if (has(y, x0 + k)) { v[n++] = src[4 * (y * w + x0 + k)]; sides |= 2; } }
      beside[y] = sides === 3 ? Math.max(1, nth(v, 0, n, n >> 1)) : 0;
      if (w < 128 && beside[y] >= 235) beside[y] = 0;          // (a tile's rows at white show no column; three in ten of them hid it)
    }
    const over = (c) => { let n = 0; for (let y = 0; y < h; y++) if (beside[y] > 0 && has(y, c)) v[n++] = src[4 * (y * w + c)] / beside[y]; return n > 8 ? nth(v, 0, n, Math.trunc(0.3 * n)) : 0; };
    const bad = new Set();
    for (let c = x0 - near; c <= x0 + near; c++) if (over(c) > 1.08) bad.add(c);
    if (!bad.size) return image;
    // the columns next to a spilled one hold some of it too
    if (w >= 256) for (const c of [...bad]) { bad.add(c - 1); bad.add(c + 1); }
    const out = Float32Array.from(src);
    for (const c of bad) {
      if (c < 0 || c >= w) continue;
      let a = c, b = c;
      while (a >= 0 && bad.has(a)) a--;
      while (b < w && bad.has(b)) b++;
      for (let y = 0; y < h; y++) {
        const o = 4 * (y * w + c), p = 4 * (y * w + a), q = 4 * (y * w + b), A = a >= 0 && src[p + 3] > 0, B = b < w && src[q + 3] > 0;
        if (!(src[o + 3] > 0) || !(A || B)) continue;
        out[o] = A && B ? src[p] + (src[q] - src[p]) * (c - a) / (b - a) : A ? src[p] : src[q];
      }
    }
    return makeImage(w, h, out);
  }

  /** What is worked out once per lookup and image size: `samples`, the sky above SCALE_ELEVATION_DEG sampled through the lookup, so
   *  evenly over the ground (each sample's place in a w × h image and its direction in the station's sky: east, north, up); and
   *  `directions`, every image pixel's direction (NaN off the sky), made when first asked for. */
  const perLookup = new WeakMap();
  function geometry(lookup, w, h, what) {
    let by = perLookup.get(lookup);
    if (!by) perLookup.set(lookup, (by = new Map()));
    const key = `${what}${w}x${h}`;
    if (by.has(key)) return by.get(key);
    if (what === "high") {
      // the picture's own pixels at 16° or more (`skyHigh`), one in 1, 4 or 16: of each square the first with a direction (overhead
      // the lookup's cells are wider than a frame's pixels, and three in four have none)
      const d = geometry(lookup, w, h, "directions"), step = w > 300 ? 4 : w > 128 ? 2 : 1, least = Math.sin(LOW_FADE[1] * DEG), px = [], dir = [];
      for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) for (let q = 0; q < step * step; q++) {
        const p = (y + Math.trunc(q / step)) * w + x + q % step;
        if (d[3 * p + 2] >= least) { px.push(p); dir.push(d[3 * p], d[3 * p + 1], d[3 * p + 2]); break; }
      }
      const out = { n: px.length, px: Int32Array.from(px), dir: Float32Array.from(dir), step };
      by.set(key, out);
      return out;
    }
    const N = lookup.size, uv = lookup.uv, k = R_E / (R_E + lookup.altitudeKm), sg = Math.sin(lookup.gammaMax), all = what === "directions", sinMin = all ? -1 : Math.sin(SCALE_ELEVATION_DEG * DEG);
    const step = all ? 1 : w < 128 ? 8 : 4, max = all ? 0 : Math.ceil(N / step) ** 2, px = new Int32Array(max), dir = new Float32Array(3 * max), sum = all ? new Float32Array(3 * w * h) : null;   // (a montage tile has fewer pixels than cells)
    let n = 0;
    for (let j = step >> 1; j < N; j += step) for (let i = step >> 1; i < N; i += step) {
      const c = 2 * (j * N + i), u0 = uv[c], v0 = uv[c + 1];
      if (u0 === LOOKUP_NONE || v0 === LOOKUP_NONE) continue;
      const e = ((i + 0.5) / N * 2 - 1) * sg, no = (1 - (j + 0.5) / N * 2) * sg, s2 = e * e + no * no;
      if (s2 >= sg * sg || s2 < 1e-12) continue;
      const sn = Math.sqrt(s2), el = Math.atan2(Math.sqrt(1 - s2) - k, sn), ce = Math.cos(el), up = Math.sin(el);
      if (up < sinMin) continue;
      const at = Math.min(h - 1, Math.trunc(v0 / 65534 * h)) * w + Math.min(w - 1, Math.trunc(u0 / 65534 * w));
      if (all) { sum[3 * at] += ce * e / sn; sum[3 * at + 1] += ce * no / sn; sum[3 * at + 2] += up; continue; }
      px[n] = at; dir[3 * n] = ce * e / sn; dir[3 * n + 1] = ce * no / sn; dir[3 * n++ + 2] = up;
    }
    if (all) for (let i = 0; i < w * h; i++) { const l = Math.hypot(sum[3 * i], sum[3 * i + 1], sum[3 * i + 2]); for (let q = 0; q < 3; q++) sum[3 * i + q] = l > 0 ? sum[3 * i + q] / l : NaN; }
    const out = all ? sum : { n, px: px.slice(0, n), dir: dir.slice(0, 3 * n), step };
    by.set(key, out);
    return out;
  }
  /** Each sample's angle from the curve's axis, in nodes, and whether the light there is drawn at half or more (`worth`, `spared`). */
  function sampled(S, moon, glare, around = []) {
    const span = skyFloorSpan(moon), ax = moon || [0, 0, 1], M = SKY_FLOOR_NODES - 1, at = new Float32Array(S.n), seen = new Uint8Array(S.n);
    for (let q = 0; q < S.n; q++) {
      const a = Math.acos(clamp(S.dir[3 * q] * ax[0] + S.dir[3 * q + 1] * ax[1] + S.dir[3 * q + 2] * ax[2], -1, 1)) / DEG;
      at[q] = Math.min(M, a / span * M);
      seen[q] = worth(Math.asin(clamp(S.dir[3 * q + 2], -1, 1)) / DEG, moon ? a : 180, moon ? glare : 0) * (around.length ? spared([S.dir[3 * q], S.dir[3 * q + 1], S.dir[3 * q + 2]], around, glare) : 1) >= 0.5 ? 1 : 0;
    }
    return { at, seen };
  }
  /** The 99.5th percentile of what `image` holds above the curve `floor`, over its pixels at 16° or more (LOW_FADE: what is lower is
   *  drawn fainter) where the Moon and its ghosts leave its light at half or more; null with fewer than 64 there. Taken from 10° on
   *  and by ground covered, a lamp by the horizon set the scale of every camera: KUUJ, 2022-12-22 23:58 UT, 20,000 counts for a sky of
   *  1,500; PFRR, 2026-02-17 04:10 UT, 185 of 255 for a sky of 50. */
  function skyHigh(image, lookup, moon, ch, floor, glare = 1, around = []) {
    const S = geometry(lookup, image.width, image.height, "high"), { at, seen } = sampled(S, moon, glare, around), rgba = image.rgba, left = new Float32Array(S.n), M = SKY_FLOOR_NODES - 1;
    let m = 0;
    for (let q = 0; q < S.n; q++) {
      const o = 4 * S.px[q];
      if (!seen[q] || !(rgba[o + 3] > 0)) continue;
      const f = Math.min(M - 1, Math.floor(at[q])), t = at[q] - f;
      left[m++] = rgba[o + ch] - (floor[f] * (1 - t) + floor[f + 1] * t);
    }
    return m < 64 ? null : nth(left, 0, m, Math.min(m - 1, Math.trunc(m * 0.995)));
  }
  /** How bright a camera's light is drawn, 0 to 1, { wide: where only one in 300 of its pixels is brighter, spot: one in 1000, most: none }: as the shader draws it (js/leo-sky-gl.js), from 6° of
   *  elevation up. `floors`: its curves in the image's units (null: none taken out), `full`, `softening`, `gain`, `cap`: as `camera` in js/leo-sky.js
   *  has them, `unjudged`: only what the cap holds, `color`: all three channels (with curves, by how many there are), `heat`: in REGO's palette. */
  function brightestDrawn(image, lookup, how = {}) {
    const w = image.width, h = image.height, step = w > 128 ? 2 : 1, at = drawnAt(image, lookup, how), v = new Float32Array(Math.ceil(w / step) * Math.ceil(h / step));
    let m = 0, most = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const b = at(y * w + x); if (b > most) most = b; if (b === b && y % step === 0 && x % step === 0) v[m++] = b; }
    const over = (n) => (m < 64 ? 0 : nth(v, 0, m, Math.min(m - 1, Math.trunc(m * (1 - 1 / n)))));
    return { wide: over(300), spot: over(1000), most: m < 64 ? 0 : most };
  }
  /** How bright `image` is drawn at its pixel i, 0 to 1, as a function of i (NaN off the sky and under 6° of elevation): see `brightestDrawn`. `low`: fainter low in the sky (LOW_FADE). */
  function drawnAt(image, lookup, { moon = null, glare = 0, around = [], floors = null, full = 255, softening = 0, gain = 1, cap = 0, unjudged = false, color = !!floors && floors.length > 1, heat = false, low = true } = {}) {
    const px = image.rgba, d = geometry(lookup, image.width, image.height, "directions"), chs = color ? 3 : 1, ax = moon || [0, 0, 1], span = skyFloorSpan(moon), M = SKY_FLOOR_NODES - 1, q = softening > 0 ? full / softening : 0;
    return (i) => {
      const o = 4 * i, up = d[3 * i + 2];
      if (!(px[o + 3] > 0) || !(up > 0.1)) return NaN;
      const a = Math.acos(clamp(d[3 * i] * ax[0] + d[3 * i + 1] * ax[1] + up * ax[2], -1, 1)) / DEG, j = Math.min(M - 1, Math.trunc(a / span * M)), t = Math.min(1, a / span * M - j);
      let best = 0;
      for (let c = 0; c < chs; c++) { const f = floors && (floors[c] || floors[0]); best = Math.max(best, clamp(display((px[o + c] - (f ? f[j] * (1 - t) + f[j + 1] * t : 0)) / full, q), 0, 1)); }
      best *= gain;
      if (cap > 0) { const free = image.free ? image.free[i] : 0; best = unjudged && free >= 0.5 ? 0 : free * best + (1 - free) * underCap(best, cap); }
      if (!floors) return heat ? Math.min(1, HEAT_RED * best) : best;
      const e = Math.asin(clamp(up, -1, 1)) / DEG, red = heat ? (x) => Math.min(1, HEAT_RED * x) : (x) => x;
      return red(best * (low ? 1 : 1 / Math.max(1e-3, rise(...LOW_FADE, e))) * worth(e, moon ? a : 180, moon ? glare : 0) * (around.length ? spared([d[3 * i], d[3 * i + 1], up], around, glare) : 1));
    };
  }
  /** The dark-sky curve of `image` (channel `ch`) and its levels: { floor: the curve's nodes, median: of the sky as it was
   *  recorded, high: `skyHigh` }. `moon`: its direction in the station's sky (east, north, up), null when it does not light the
   *  sky, `glare` how strong its glare is (0–1), and `around` where the lens shows it again (`ghosts`). The Moon would otherwise set every camera's scale: it is the brightest
   *  half percent of ten of twelve cameras on 2024-03-24 06:10 UT (62,000 of 65,535 counts). `dark`: the dark level already taken
   *  out of `image`; the curve then takes at most `slack` of it, and at most `take` in all. With `most` (`skyMost` at `nodeLooks(moon)`), no more is taken in
   *  all than the sky without aurora can be. null with fewer than 64 samples. */
  function skyLevels(image, lookup, moon = null, ch = 0, most = null, { dark = null, slack = 0.35, take = Infinity, glare = 1, around = [] } = {}) {
    const w = image.width, h = image.height, rgba = image.rgba, S = geometry(lookup, w, h, "samples"), M = SKY_FLOOR_NODES - 1, chs = most ? most.length / SKY_FLOOR_NODES : 1;
    const where = sampled(S, moon, glare, around), v = new Float32Array(S.n), base = new Float32Array(S.n), at = new Float32Array(S.n), seen = new Uint8Array(S.n), counts = new Uint32Array(SKY_FLOOR_NODES + 1);
    let n = 0;
    for (let q = 0; q < S.n; q++) {
      const p = S.px[q], o = 4 * p;
      if (!(rgba[o + 3] > 0)) continue;
      v[n] = rgba[o + ch];
      if (dark) {
        const x = p % w, y = (p - x) / w, i = dark.width === w ? p : Math.min(dark.height - 1, Math.trunc((y + 0.5) / h * dark.height)) * dark.width + Math.min(dark.width - 1, Math.trunc((x + 0.5) / w * dark.width));
        base[n] = dark.rgba[4 * i + ch];
      }
      seen[n] = where.seen[q]; at[n] = where.at[q]; counts[Math.round(at[n++]) + 1]++;
    }
    if (n < 64) return null;
    for (let j = 0; j < SKY_FLOOR_NODES; j++) counts[j + 1] += counts[j];
    const least = S.step === 8 ? 5 : 12, share = moon ? SKY_FLOOR_QUANTILE.moonlit : SKY_FLOOR_QUANTILE.dark, box = new Float32Array(n);
    const curve = (val) => {
      const put = counts.slice(0, SKY_FLOOR_NODES);
      for (let q = 0; q < n; q++) box[put[Math.round(at[q])]++] = val[q];
      const raw = Array.from({ length: SKY_FLOOR_NODES }, (_, j) => { const from = counts[j], m = counts[j + 1] - from; return m < least ? null : nth(box, from, from + m, Math.trunc(m * share)); });
      const near = raw.map((x, q) => { if (x != null) return x; for (let d = 1; d <= M; d++) { if (raw[q - d] != null) return raw[q - d]; if (raw[q + d] != null) return raw[q + d]; } return 0; });
      return near.map((x, q) => (near[Math.max(0, q - 1)] + 2 * x + near[Math.min(M, q + 1)]) / 4);
    };
    const limit = (q) => (most ? most[chs * q + Math.min(ch, chs - 1)] : Infinity), own = dark ? curve(base) : null;
    const floor = Float32Array.from(curve(v), (x, q) => (own ? Math.max(0, Math.min(x, slack * own[q], take, limit(q) - own[q])) : Math.min(limit(q), x)));
    let m = 0;
    for (let q = 0; q < n; q++) if (seen[q]) box[m++] = v[q] + base[q];
    if (m < 64) return null;
    const high = skyHigh(image, lookup, moon, ch, floor, glare, around);
    return { floor, median: nth(box, 0, m, Math.trunc(m / 2)), high };
  }
  /** The median sky [counts above dark] a camera-hour's tiles are given when nothing has measured it: that much, and what the Moon and
   *  twilight add (`skyModel`). Half of 180 frames' skies held 0.5 to 1.7 times it. */
  const MONTAGE_ASSUMED_MEDIAN = 1000;
  /** The least median sky a carried scale is given, without a Moon [counts above dark]. The darkest of 234 full frames held 122 (WHIT,
   *  2015-10-16), of 168 others 165 (TPAS, 2024-02-10). At 225, the rule until 2026-12-22, their tiles were drawn 1.8 and 1.4 times too bright. */
  const MONTAGE_LEAST_MEDIAN = 100;
  /** A full frame whose sky has a median under this [counts above dark] is no picture of a sky (a frame of zeros): it measures nothing. */
  const FRAME_LEAST_MEDIAN = 10;
  /** How many minutes' full frames measure one camera-hour's scale (`MontageScale.joined`). */
  const SCALE_READINGS = 5;

  /** The table gray → counts at 0…256 through `nodes` ([gray, counts], in order), by MONTAGE_SHAPE past the first and the last (extending
   *  their own slopes was off by 1.27 times at the bright end, the shape by 1.17); null with fewer than 8. */
  function curveThrough(nodes) {
    if (nodes.length < 8) return null;
    const T = new Float32Array(257), [a, low] = nodes[0], [b, high] = nodes[nodes.length - 1];
    for (let k = 0, j = 1; k <= 256; k++) {
      if (k <= a) T[k] = low * MONTAGE_SHAPE[k] / MONTAGE_SHAPE[a];
      else if (k >= b) T[k] = high * MONTAGE_SHAPE[k] / MONTAGE_SHAPE[b];
      else { while (nodes[j][0] < k) j++; const [x0, y0] = nodes[j - 1], [x1, y1] = nodes[j]; T[k] = y0 + (y1 - y0) * (k - x0) / (x1 - x0); }
    }
    return T;
  }
  let scalesMade = 0;
  /** One THEMIS camera-hour's scale: { id, curve: counts above dark at gray 0…256, age: 0 from the hour's own full frames, 1 and more
   *  carried over from as many hours away, 100 assumed (and more, carried on from there), top: the brightest gray it was measured at,
   *  readings: what each full frame measured, { minute, curve, top } }.
   *  - counts(scale, gray): counts above dark.
   *  - measured(tile, image, lookup, minute): from a full frame (`rawImage`'s image) and the tile of its minute, over the sky above 10°.
   *  - joined(held, made): of two measured ones of an hour, the one from the frames of both.
   *  - kept(held, made): the one to keep: what the hour's own frames measured, all of them together, else the one measured nearer.
   *  - carried(scale, from, minutesFrom, to, minutesTo, camera, lookup, least): the hour beside it, whose minutes next to this one's show
   *    nearly the same sky: the grays of `to` are given the counts of the same ranks in `from`. Its median is not let under `least`.
   *  - assumed(gray, counts): MONTAGE_SHAPE with the sky's median, `gray` in the tiles, at `counts`. */
  const MontageScale = Object.freeze({
    make: (curve, age = 0, top = 255, readings = []) => (curve ? { id: ++scalesMade, curve, age, top, readings } : null),
    counts(scale, gray) { const x = Math.max(0, Math.min(256, gray)), j = Math.min(255, Math.trunc(x)), T = scale.curve; return T[j] + (T[j + 1] - T[j]) * (x - j); },
    measured(tile, image, lookup, minute = null) {
      const w = tile.width, h = tile.height, W = image.width, H = image.height, least = W * H / (w * h) / 2, sum = new Float64Array(w * h), num = new Uint16Array(w * h), g = [], v = [];
      if (lookup.frameElevation.length !== W * H) return null;
      for (let y = 0; y < H; y++) {
        const r = Math.min(h - 1, Math.trunc((y + 0.5) / H * h)) * w;
        for (let x = 0; x < W; x++) {
          const p = y * W + x, e = lookup.frameElevation[p];
          if (!(image.rgba[4 * p + 3] > 0) || e === 255 || e < SCALE_ELEVATION_DEG) continue;
          const i = r + Math.min(w - 1, Math.trunc((x + 0.5) / W * w));
          sum[i] += image.rgba[4 * p]; num[i]++;
        }
      }
      for (let i = 0; i < w * h; i++) if (num[i] >= least && tile.rgba[4 * i + 3] > 0) { g.push(tile.rgba[4 * i]); v.push(sum[i] / num[i]); }
      if (g.length < 256) return null;
      // both in order of brightness: a gray is given the mean of the counts at its ranks
      const G = Float64Array.from(g).sort(), V = Float64Array.from(v).sort(), all = new Float64Array(256), count = new Uint32Array(256), nodes = [];
      if (!(V[V.length >> 1] >= FRAME_LEAST_MEDIAN)) return null;
      for (let i = 0; i < G.length; i++) { const k = Math.max(0, Math.min(255, Math.round(G[i]))); all[k] += V[i]; count[k]++; }
      for (let k = 0; k < 256; k++) if (count[k]) nodes.push([k, Math.max(1, all[k] / count[k])]);
      const curve = curveThrough(nodes), top = nodes.length ? nodes[nodes.length - 1][0] : 0;
      return MontageScale.make(curve, 0, top, [{ minute, curve, top }]);
    },
    /** At each gray the middle of the curves measured (of two their geometric mean). A minute's full frame is its first and its tile is the
     *  minute's mean, so under fast, bright aurora one frame can put the hour's brightest counts wrong by up to 5 times (FSIM, 2026-04-06
     *  07 UT), and until 2026-12-22 the first one looked at set the hour for good. A curve whose tile did not reach the brightest grays goes
     *  on past its own as the one that reached the farthest. */
    joined(held, made) {
      const all = [...held.readings.filter(r => !made.readings.some(x => x.minute === r.minute)), ...made.readings].slice(-SCALE_READINGS), n = all.length;
      if (n < 2) return made;
      const far = all.reduce((x, y) => (y.top > x.top ? y : x)), curve = Float32Array.from({ length: 257 }, (_, g) => {
        const v = all.map(r => (g <= r.top ? r.curve[g] : r.curve[r.top] * far.curve[g] / far.curve[r.top])).sort((x, y) => x - y);
        return n % 2 ? v[n >> 1] : Math.sqrt(v[n / 2 - 1] * v[n / 2]);
      });
      return MontageScale.make(curve, 0, far.top, all);
    },
    kept(held, made) {
      if (!held || !made) return made || held || null;
      return held.age === 0 && made.age === 0 ? MontageScale.joined(held, made) : made.age < held.age ? made : held;
    },
    carried(scale, from, minutesFrom, to, minutesTo, camera, lookup, least = 0) {
      const A = skyTally(from, minutesFrom, camera, lookup), B = skyTally(to, minutesTo, camera, lookup), nodes = [];
      if (!A || !B) return null;
      for (let g = 0, i = 0, left = A.bins[0] / A.n; g < 256; g++) {
        if (!B.bins[g]) continue;
        const all = B.bins[g] / B.n;
        let need = all, sum = 0;
        while (need > 1e-12) { while (left <= 1e-12 && i < 255) left = A.bins[++i] / A.n; const k = i < 255 ? Math.min(need, left) : need; sum += k * MontageScale.counts(scale, i); need -= k; left -= k; }
        nodes.push([g, Math.max(1, sum / all)]);
      }
      const curve = curveThrough(nodes), gray = montageSkyMedian(to, minutesTo, camera, lookup);
      if (!curve || gray == null) return null;
      const k = Math.max(1, least / curve[gray]);
      if (k > 1) for (let g = 0; g < 257; g++) curve[g] *= k;
      return MontageScale.make(curve, scale.age + 1, nodes[nodes.length - 1][0]);
    },
    assumed(gray, counts) {
      if (!(Number.isFinite(gray) && gray >= 0 && Number.isFinite(counts) && counts > 0)) return null;
      return MontageScale.make(MONTAGE_SHAPE.map(x => counts * x / MONTAGE_SHAPE[Math.min(256, Math.round(gray))]), 100, 0);
    },
  });
  /** The pixels of a montage's tiles that show the sky above 10°, outside the stamp's box, as offsets in the first tile. */
  function skyPixels(montage, camera, lookup) {
    const first = tileRect(0, montage.width, montage.height), W = lookup.frameWidth, H = lookup.frameHeight, cam = resolvedCamera(camera, montage), at = [];
    if (first) for (let r = 0; r < first.height; r++) for (let c = 0; c < first.width; c++) {
      const e = lookup.frameElevation[Math.min(H - 1, Math.trunc((r + 0.5) * H / first.height)) * W + Math.min(W - 1, Math.trunc((c + 0.5) * W / first.width))];
      if (e !== 255 && e >= SCALE_ELEVATION_DEG && !isStamp(cam, r, c, first.width, first.height)) at.push(r * montage.width + c);
    }
    return at;
  }
  /** How many of those pixels hold each gray in the tiles of `minutes`: { bins, n }, or null with fewer than 256. */
  function skyTally(montage, minutes, camera, lookup) {
    const at = skyPixels(montage, camera, lookup), bins = new Uint32Array(256), W = montage.width, H = montage.height;
    let n = 0;
    for (const m of minutes) {
      const p = tileRect(m, W, H);
      if (!p || isFlatWhite(montage.gray, W, p.x, p.y, p.width, p.height)) continue;
      for (const i of at) bins[montage.gray[p.y * W + p.x + i]]++;
      n += at.length;
    }
    return n < 256 ? null : { bins, n };
  }
  /** The minutes of a THEMIS montage, the one with the brightest tenth of a sky first: a scale measured on that one covers the most of the
   *  hour's grays. */
  function brightestMinutes(montage, camera, lookup) {
    const at = skyPixels(montage, camera, lookup), out = [], bins = new Uint32Array(256);
    for (const m of at.length < 256 ? [] : imagedMinutes(montage)) {
      const p = tileRect(m, montage.width, montage.height), from = p.y * montage.width + p.x;
      bins.fill(0);
      for (const i of at) bins[montage.gray[from + i]]++;
      let left = Math.trunc(at.length / 10), sum = 0;
      for (let g = 255; g > 0 && left > 0; g--) { const k = Math.min(left, bins[g]); sum += k * g; left -= k; }
      out.push([m, sum]);
    }
    return out.sort((a, b) => b[1] - a[1]).map(x => x[0]);
  }
  /** The minutes of an hour's montage that were imaged. */
  function imagedMinutes(montage) {
    const out = [], W = montage.width, H = montage.height;
    for (let m = 0; m < 60; m++) { const r = tileRect(m, W, H); if (r && !isFlatWhite(montage.gray, W, r.x, r.y, r.width, r.height)) out.push(m); }
    return out;
  }

  /** SkyMosaic.montageSkyMedian: the median gray of the sky above 10° in the tiles of `minutes` (the sky `rawImage`
   *  takes its median from), leaving out the stamp's box. A minute that was not imaged is skipped. null with fewer
   *  than 64 pixels. */
  function montageSkyMedian(montage, minutes, camera, lookup) {
    const W0 = montage.width, H0 = montage.height;
    if (montage.gray.length !== W0 * H0) return null;
    const cam = resolvedCamera(camera, montage);
    const W = lookup.frameWidth, H = lookup.frameHeight;
    if (lookup.frameElevation.length !== W * H) return null;
    const sky = new Float64Array(256);
    let count = 0;
    for (const minute of minutes) {
      const rect = tileRect(minute, W0, H0);
      if (!rect) continue;
      const w = rect.width, h = rect.height, x0 = rect.x, y0 = rect.y;
      if (!(w > 0 && h > 0)) continue;
      const tile = new Float64Array(256);
      let inTile = 0, sum = 0, sq = 0;
      for (let r = 0; r < h; r++) {
        const fy = Math.min(H - 1, Math.trunc((r + 0.5) * H / h));
        for (let c = 0; c < w; c++) {
          const g = montage.gray[(y0 + r) * W0 + x0 + c];
          sum += g; sq += g * g;
          const fx = Math.min(W - 1, Math.trunc((c + 0.5) * W / w));
          const e = lookup.frameElevation[fy * W + fx];
          if (e === 255 || e < SCALE_ELEVATION_DEG || isStamp(cam, r, c, w, h)) continue;
          tile[g]++; inTile++;
        }
      }
      if (isEmptyTile(sum, sq, w * h)) continue;
      for (let g = 0; g < 256; g++) sky[g] += tile[g];
      count += inTile;
    }
    if (count < 64) return null;
    // The sorted pixels' element count / 2, as `rawImage` takes its median.
    let below = 0;
    for (let g = 0; g < 256; g++) { below += sky[g]; if (below > Math.trunc(count / 2)) return g; }
    return null;
  }

  /** SkyMosaic.montageCounts: a gray montage tile (`montageImage`) in counts above dark by its camera-hour's scale.
   *  Returns {image, high, median}: the 99.5th percentile and the median of its sky above 10°, as `rawImage` gives
   *  them for a frame. null when the tile and the lookup do not fit or fewer than 64 sky pixels are above 10°. */
  function montageCounts(tile, scale, lookup) {
    const w = tile.width, h = tile.height, W = lookup.frameWidth, H = lookup.frameHeight;
    if (!(w > 0 && h > 0 && tile.rgba.length === 4 * w * h && lookup.frameElevation.length === W * H)) return null;
    const rgba = Float32Array.from(tile.rgba);
    const sky = new Float32Array(w * h);
    let n = 0;
    for (let r = 0; r < h; r++) {
      const fy = Math.min(H - 1, Math.trunc((r + 0.5) * H / h));
      for (let c = 0; c < w; c++) {
        const o = 4 * (r * w + c);
        if (!(rgba[o + 3] > 0)) continue;
        const v = MontageScale.counts(scale, Math.min(255, rgba[o]));   // (a filled stroke is between two grays)
        rgba[o] = v;
        const fx = Math.min(W - 1, Math.trunc((c + 0.5) * W / w));
        const e = lookup.frameElevation[fy * W + fx];
        if (e !== 255 && e >= SCALE_ELEVATION_DEG) sky[n++] = v;
      }
    }
    if (n < 64) return null;
    const s = sky.subarray(0, n).sort();
    return { image: makeImage(w, h, rgba), high: s[Math.min(n - 1, Math.trunc(n * 0.995))], median: s[Math.trunc(n / 2)] };
  }

  // ───────────────────────── the viewing-angle correction (optional) ─────────────────────────
  /** SkyMosaic.extinction: [mag per air mass]. White light and RGB 0.20; REGO's 630.0 nm 0.11. */
  const extinction = (network) => (network === "rego" ? 0.11 : 0.20);

  /** SkyMosaic.themisLens: THEMIS lens-and-dome response against the angle off the optical axis, relative to on-axis
   *  (Harris et al. 2008, Space Sci. Rev. 141, 213, Fig. 21, 600 nm, read off the plot). */
  const THEMIS_LENS = [[0, 1.0], [40, 0.990], [60, 0.955], [80, 0.656]];

  /** SkyMosaic.themisLensResponse: `THEMIS_LENS` interpolated; beyond 80° it is extrapolated, not below 0.4. */
  function themisLensResponse(a) {
    const t = THEMIS_LENS;
    if (a <= t[0][0]) return t[0][1];
    for (let k = 1; k < t.length; k++) {
      if (a <= t[k][0]) {
        const f = (a - t[k - 1][0]) / (t[k][0] - t[k - 1][0]);
        return t[k - 1][1] + f * (t[k][1] - t[k - 1][1]);
      }
    }
    const s = (t[3][1] - t[2][1]) / (t[3][0] - t[2][0]);
    return Math.max(0.4, t[3][1] + s * (a - t[3][0]));
  }

  /** SkyMosaic.viewingFactor: how bright a uniform emitting layer at `h` km looks at elevation `el`, relative to the
   *  zenith, as the camera records it. It is the van Rhijn gain V = [1 − (R/(R+h))² cos² el]^(−1/2) (Kubota et al.
   *  2001, eq. 6), times extinction 10^(−0.4 k (X − 1)) with the Kasten & Young (1989) air mass X, times the lens
   *  falloff for THEMIS. The correction divides by this. */
  function viewingFactor(el, h, network) {
    const e = Math.max(0, Math.min(90, el));
    const k = R_E / (R_E + h);
    const ce = Math.cos(e * DEG);
    const v = 1 / Math.sqrt(Math.max(1e-6, 1 - k * k * ce * ce));
    const x = 1 / (Math.sin(e * DEG) + 0.50572 * Math.pow(e + 6.07995, -1.6364));
    let f = v * Math.pow(10, -0.4 * extinction(network) * (x - 1));
    if (network === "themis") f *= themisLensResponse(90 - e);
    return f;
  }

  /** SkyMosaic.viewingTable: `viewingFactor` every degree, 0…90 (91 values), and a guard value 1, as a Float32Array:
   *  the table the GPU interpolates. */
  function viewingTable(h, network) {
    const t = new Float32Array(92);
    for (let e = 0; e <= 90; e++) t[e] = viewingFactor(e, h, network);
    t[91] = 1;
    return t;
  }

  /** SkyMosaic.tableValue: `viewingTable` interpolated at elevation `e` [deg]. */
  function tableValue(t, e) {
    const x = Math.max(0, Math.min(90, e));
    const i = Math.min(89, Math.trunc(x)), f = x - i;
    return t[i] * (1 - f) + t[i + 1] * f;
  }

  // ───────────────────────── color ─────────────────────────
  /** SkyMosaic.heat: matplotlib's gist_heat at x ∈ [0, 1], (1.5 x, 2 x − 1, 4 x − 3) clipped, as {r, g, b}. */
  function heat(x) {
    const c = (v) => Math.max(0, Math.min(1, v));
    return { r: c(1.5 * x), g: c(2 * x - 1), b: c(4 * x - 3) };
  }

  // ───────────────────────── sampling (the GPU's rule, on the CPU) ─────────────────────────
  /** SkyMosaic.prepare: the cameras (an array, or a frame {cameras}) by layer, lowest first and in the frame's order
   *  within a layer, each with its basis, edge, correction table and blend constants. */
  function prepare(frame) {
    const cams = Array.isArray(frame) ? frame : frame.cameras;
    return cams.map((c, i) => ({ c, i })).sort((a, b) => a.c.layer - b.c.layer || a.i - b.i).map(({ c }) => {
      const b = basis(c.lookup.siteLatDeg, c.lookup.siteLonDeg);
      const edge = lookupEdge(c.lookup);
      const h = c.lookup.altitudeKm;
      return { camera: c, s: b.s, e: b.e, n: b.n, cosMax: edge.cos, invSinMax: 1 / edge.sin, k: R_E / (R_E + h),
        table: viewingTable(h, c.network), gMax: Math.acos(clamp(edge.cos, -1, 1)), tau: blendTau(h), fade: edgeFade(h) };
    });
  }

  /** SkyMosaic.smooth: 0 below 0, 1 above 1, smoothstep between. */
  function smooth(t) {
    const x = Math.max(0, Math.min(1, t));
    return x * x * (3 - 2 * x);
  }

  // ───────────────────────── SkyCoverage: which cameras to fetch, in what order (2026-12-19) ─────────────────────────
  /**
   * Helios's SkyCoverage.plan (MMSTrackerCore/Analysis/SkyCoverage.swift). The mosaic draws each spot with the clearest
   * camera that sees it highest; within one network the cameras overlap mostly in their low-elevation rims, so at rest
   * no camera on screen is left out. A camera is fetched only if the mosaic drawn with every candidate gives it at least
   * COVERAGE_MIN_SHARE of the covered sky on screen (zoomed in, cameras off screen are not fetched; one whose station is
   * past the globe's edge but whose sky reaches over it is). The order is a greedy cover: each next camera adds the most
   * good sky on screen, weighted by its sky (clear 1, moonlit 0.5, cloudy 0.2) and by sin(elevation). While playing,
   * the first `limit` are the set that covers the screen best.
   *
   * `cams`: [{ latDeg, lonDeg, altitudeKm, minElevationDeg, condition, networkLayer }]; `o`: { width, height, blend,
   * project(latDeg, lonDeg, altKm) → [x, y] on screen, or null where the globe hides it }.
   * → { order: indices to fetch, best first; share: each camera's share of the covered sky on screen }.
   */
  const COVERAGE_MIN_SHARE = 0.002, COVERAGE_RINGS = 8, COVERAGE_SPOKES = 24;
  const coverageValue = (c) => [1, 0.5, 0.2, 0.05][conditionOf(c)] ?? 1;
  function coveragePlan(cams, o) {
    const n = cams.length, share = new Array(n).fill(0);
    if (!n || !(o.width > 0) || !(o.height > 0)) return { order: [], share };
    const layerOf = (c) => (Condition.saturated - conditionOf(c.condition)) * 2 + (c.networkLayer ?? 1);
    const L = cams.map(layerOf);
    const discs = cams.map((c) => {
      const b = basis(c.latDeg, c.lonDeg), g = gammaMax(c.minElevationDeg, c.altitudeKm);
      return { s: b.s, e: b.e, nn: b.n, gMax: g, cosMax: Math.cos(g), k: R_E / (R_E + c.altitudeKm),
               tau: blendTau(c.altitudeKm), fade: edgeFade(c.altitudeKm), h: c.altitudeKm };
    });
    const byLayer = [...cams.keys()].sort((a, b) => L[a] - L[b] || a - b);
    const point = (d, g, phi) => { const cg = Math.cos(g), sg = Math.sin(g), cp = Math.cos(phi), sp = Math.sin(phi);
      return [0, 1, 2].map((k) => cg * d.s[k] + sg * (cp * d.e[k] + sp * d.nn[k])); };
    const screen = (p, h) => o.project(Math.asin(clamp(p[2], -1, 1)) / DEG, Math.atan2(p[1], p[0]) / DEG, h);
    const cg = new Float64Array(n), part = new Float64Array(n), member = new Uint8Array(n), sampled = new Uint8Array(n);   // sampled: a sample of the disc is on screen
    const weights = [], worth = [];
    let total = 0;
    const dG = 1 / COVERAGE_RINGS, dPhi = 2 * Math.PI / COVERAGE_SPOKES, eps = 1e-3;
    discs.forEach((d, i) => {
      for (let r = 0; r < COVERAGE_RINGS; r++) {
        const g = d.gMax * (r + 0.5) * dG;
        for (let a = 0; a < COVERAGE_SPOKES; a++) {
          const phi = (a + 0.5) * dPhi, p = point(d, g, phi);
          let earlier = false;
          for (let c = 0; c < n; c++) { cg[c] = dot(p, discs[c].s); if (c < i && cg[c] >= discs[c].cosMax) earlier = true; }
          if (earlier) continue;                          // counted once: for the first camera whose disc holds it
          const s0 = screen(p, d.h);
          if (!s0 || s0[0] < 0 || s0[1] < 0 || s0[0] > o.width || s0[1] > o.height) continue;
          const s1 = screen(point(d, g + eps, phi), d.h), s2 = screen(point(d, g, phi + eps / Math.max(Math.sin(g), 1e-6)), d.h);
          if (!s1 || !s2) continue;
          for (let c = 0; c < n; c++) if (cg[c] >= discs[c].cosMax) sampled[c] = 1;
          // the cell's area on screen: its area on the sphere times the projection's stretch there
          const stretch = Math.abs((s1[0] - s0[0]) * (s2[1] - s0[1]) - (s1[1] - s0[1]) * (s2[0] - s0[0])) / (eps * eps);
          const w = stretch * Math.sin(g) * d.gMax * dG * dPhi;
          if (!(w > 0) || !Number.isFinite(w)) continue;
          part.fill(0);
          if (o.blend) {
            let cover = 0, j = 0;
            while (j < byLayer.length) {
              const layer = L[byLayer[j]], first = j;
              let A = 0, m = -Infinity, any = false;
              while (j < byLayer.length && L[byLayer[j]] === layer) {
                const c = byLayer[j++];
                member[c] = 0;
                if (cg[c] < discs[c].cosMax) continue;
                const gc = Math.acos(Math.min(1, cg[c])), f = smooth((discs[c].gMax - gc) / discs[c].fade);
                if (!(f > 0)) continue;
                m = Math.max(m, -gc / discs[c].tau); member[c] = 1; any = true; A = Math.max(A, f); part[c] = f;
              }
              if (!any) continue;
              let S = 0;
              for (let q = first; q < j; q++) { const c = byLayer[q]; if (member[c]) S += Math.exp(-Math.acos(Math.min(1, cg[c])) / discs[c].tau - m) * part[c]; }
              for (let q = 0; q < first; q++) part[byLayer[q]] *= 1 - A;       // the layers below, seen through this one
              for (let q = first; q < j; q++) { const c = byLayer[q]; if (member[c]) part[c] = Math.exp(-Math.acos(Math.min(1, cg[c])) / discs[c].tau - m) * part[c] / S * A; }
              cover = A + cover * (1 - A);
            }
            if (!(cover > 0)) continue;
            for (let c = 0; c < n; c++) part[c] /= cover;
          } else {
            let best = -1, bestLayer = -Infinity, bestCg = -2;
            for (let c = 0; c < n; c++) {
              if (cg[c] < discs[c].cosMax) continue;
              if (L[c] > bestLayer || (L[c] === bestLayer && cg[c] > bestCg)) { best = c; bestLayer = L[c]; bestCg = cg[c]; }
            }
            if (best < 0) continue;
            part[best] = 1;
          }
          total += w;
          for (let c = 0; c < n; c++) share[c] += w * part[c];
          weights.push(w);
          for (let c = 0; c < n; c++) {
            if (cg[c] < discs[c].cosMax) { worth.push(0); continue; }
            const gc = Math.acos(Math.min(1, cg[c])), el = Math.atan2(Math.cos(gc) - discs[c].k, Math.sin(gc));
            worth.push(coverageValue(cams[c].condition) * Math.max(0, Math.sin(el)));
          }
        }
      }
    });
    // a disc that reaches the screen by its rim alone falls between the samples (the outermost ring is 46 km inside a
    // THEMIS disc): its rim is tried at 72 points, halfway into the edge's fade
    const rim = [...cams.keys()].filter((c) => {
      if (sampled[c]) return false;
      let seen = 0;
      for (let a = 0; a < 72; a++) { const s = screen(point(discs[c], discs[c].gMax - discs[c].fade / 2, (a + 0.5) * Math.PI / 36), discs[c].h); if (s && s[0] >= 0 && s[1] >= 0 && s[0] <= o.width && s[1] <= o.height && ++seen === 2) return true; }
      return false;
    });
    if (!(total > 0)) return { order: rim, share };
    for (let c = 0; c < n; c++) share[c] /= total;
    // the greedy cover over the cameras worth fetching; the ones only their rim shows come last
    let left = [...cams.keys()].filter((c) => share[c] >= COVERAGE_MIN_SHARE);
    const best = new Float64Array(weights.length), order = [];
    while (left.length) {
      let pick = left[0], pickGain = -1;
      for (const c of left) {
        let gain = 0;
        for (let s = 0; s < weights.length; s++) { const v = worth[s * n + c]; if (v > best[s]) gain += weights[s] * (v - best[s]); }
        if (gain > pickGain || (gain === pickGain && share[c] > share[pick])) { pick = c; pickGain = gain; }
      }
      order.push(pick); left = left.filter((c) => c !== pick);
      for (let s = 0; s < weights.length; s++) if (worth[s * n + pick] > best[s]) best[s] = worth[s * n + pick];
    }
    return { order: order.concat(rim), share };
  }

  /** SkyCoverage.mayBeOnScreen: whether any of a camera's sky can be on the screen: the box around its station and the corners of the octagon
   *  about its picture meets it. Without a plan, and never false for a camera a plan keeps. (`c`, `o`: as for `coveragePlan`.) */
  function mayBeOnScreen(c, o) {
    const b = basis(c.latDeg, c.lonDeg), g = gammaMax(c.minElevationDeg, c.altitudeKm) / Math.cos(Math.PI / 8);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let k = 0; k <= 8; k++) {
      const phi = k * Math.PI / 4, r = k === 8 ? 0 : g, cr = Math.cos(r), sr = Math.sin(r), cp = Math.cos(phi), sp = Math.sin(phi), p = [0, 1, 2].map(q => cr * b.s[q] + sr * (cp * b.e[q] + sp * b.n[q]));
      const s = o.project(Math.asin(clamp(p[2], -1, 1)) / DEG, Math.atan2(p[1], p[0]) / DEG, c.altitudeKm);
      if (!s) continue;
      x0 = Math.min(x0, s[0]); x1 = Math.max(x1, s[0]); y0 = Math.min(y0, s[1]); y1 = Math.max(y1, s[1]);
    }
    return x0 <= o.width && x1 >= 0 && y0 <= o.height && y1 >= 0;
  }

  /** SkyMosaic.bilinearRGBA: bilinear RGBA at pixel coordinates (centers at +0.5), alpha-weighted. A pixel that is not
   *  drawn adds nothing. Returns the unpremultiplied value with alpha as the covered share, or null off the image. */
  function bilinearRGBA(img, x, y) {
    const w = img.width, h = img.height, px = img.rgba;
    const fx = x - 0.5, fy = y - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    let r = 0, g = 0, b = 0, a = 0, wsum = 0;
    for (let dy = 0; dy < 2; dy++) {
      const yy = Math.min(h - 1, Math.max(0, y0 + dy)), wy = dy ? ty : 1 - ty;
      for (let dx = 0; dx < 2; dx++) {
        const xx = Math.min(w - 1, Math.max(0, x0 + dx)), wx = dx ? tx : 1 - tx;
        const o = 4 * (yy * w + xx), ww = wx * wy;
        const al = px[o + 3];
        r += ww * al * px[o]; g += ww * al * px[o + 1]; b += ww * al * px[o + 2]; a += ww * al;
        wsum += ww;
      }
    }
    if (!(wsum > 0)) return null;
    if (!(a > 1e-9)) return { r: 0, g: 0, b: 0, a: 0 };
    return { r: r / a, g: g / a, b: b / a, a: a / wsum };
  }

  /** SkyMosaic.color: one prepared camera's display color [r, g, b] at `p` (`cg`: the cosine of its angle from the
   *  station), or null where it has no drawn pixel. */
  function color(c, p, cg, correction) {
    const L = c.camera.lookup;
    const px = dot(p, c.e) * c.invSinMax, py = dot(p, c.n) * c.invSinMax;
    const N = L.size;
    const uv = frameUV(L, (px + 1) / 2 * N, (1 - (py + 1) / 2) * N);
    if (!uv) return null;
    const img = c.camera.image;
    const v = bilinearRGBA(img, uv.u * img.width, uv.v * img.height);
    if (!v || !(v.a >= 0.5)) return null;
    let scale = 1 / c.camera.fullScale;
    if (correction) {
      const el = Math.atan2(cg - c.k, Math.sqrt(Math.max(0, 1 - cg * cg))) / DEG;
      scale /= tableValue(c.table, el);
    }
    const q = c.camera.stretchQ;
    const d = (x) => Math.max(0, Math.min(1, display(x * scale, q)));
    switch (c.camera.palette) {
      case Palette.heat: { const hh = heat(d(v.r)); return [hh.r, hh.g, hh.b]; }
      case Palette.color: return [d(v.r), d(v.g), d(v.b)];
      default: { const x = d(v.r); return [x, x, x]; }
    }
  }

  /** SkyMosaic.sample: the mosaic's color {r, g, b, a} at the Earth-fixed unit direction `p` (a = 0 where no camera
   *  sees it). Sharp seams: among the cameras with a drawn pixel there, the top layer wins, and within it the highest
   *  elevation. Blended (`blend`): see `sampleBlended`. */
  function sample(cams, p, correction, blend = false) {
    if (blend) return sampleBlended(cams, p, correction);
    let best = -2, bestLayer = -1;
    let out = { r: 0, g: 0, b: 0, a: 0 };
    for (const c of cams) {
      const cg = dot(p, c.s);
      const lay = c.camera.layer;
      if (!(cg >= c.cosMax && (lay > bestLayer || (lay === bestLayer && cg > best)))) continue;
      const v = color(c, p, cg, correction);
      if (!v) continue;
      best = cg; bestLayer = lay;
      out = { r: v[0], g: v[1], b: v[2], a: 1 };
    }
    return out;
  }

  /** SkyMosaic.sampleBlended: blended seams.
   *  - Each camera with a pixel at `p` adds its color, weighted by exp(−γ/τ) (γ its Earth-centered angle from the
   *    station) times a smoothstep fade over the last 50 km before its disc's edge.
   *  - The weights are summed per layer as an online softmax: the running largest exponent is subtracted, so exp never
   *    overflows.
   *  - Each layer is laid over the ones below by its coverage (premultiplied). */
  function sampleBlended(cams, p, correction) {
    let r0 = 0, g0 = 0, b0 = 0, a = 0;
    let lay = null, m = -Infinity, S = 0, A = 0, V0 = 0, V1 = 0, V2 = 0;
    const flush = () => {
      if (!(S > 0)) return;
      r0 = V0 / S * A + r0 * (1 - A); g0 = V1 / S * A + g0 * (1 - A); b0 = V2 / S * A + b0 * (1 - A);
      a = A + a * (1 - A);
    };
    for (const c of cams) {
      if (c.camera.layer !== lay) {
        flush();
        lay = c.camera.layer; m = -Infinity; S = 0; A = 0; V0 = V1 = V2 = 0;
      }
      const cg = dot(p, c.s);
      if (!(cg >= c.cosMax)) continue;
      const v = color(c, p, cg, correction);
      if (!v) continue;
      const g = Math.acos(Math.min(1, cg));
      const fade = smooth((c.gMax - g) / c.fade);
      if (!(fade > 0)) continue;
      const e = -g / c.tau;
      if (e > m) {
        const k = Math.exp(m - e);
        S *= k; V0 *= k; V1 *= k; V2 *= k; m = e;
      }
      const w = Math.exp(e - m) * fade;
      S += w; V0 += w * v[0]; V1 += w * v[1]; V2 += w * v[2]; A = Math.max(A, fade);
    }
    flush();
    if (!(a > 0)) return { r: 0, g: 0, b: 0, a: 0 };
    return { r: r0 / a, g: g0 / a, b: b0 / a, a };
  }

  // ───────────────────────── UCalgaryRawFrameClient: parsing ─────────────────────────
  const asBytes = (d) => (d instanceof Uint8Array ? d : ArrayBuffer.isView(d)
    ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : d instanceof ArrayBuffer ? new Uint8Array(d) : null);

  /** UCalgaryRawFrameClient.gzipPayloadStart: where a gzip member's DEFLATE data starts, past the header's optional
   *  fields (for an inflater that takes raw DEFLATE), or null. */
  function gzipPayloadStart(data) {
    const all = asBytes(data);
    if (!all) return null;
    const b = all.subarray(0, 4096);
    if (!(b.length > 18 && b[0] === 0x1f && b[1] === 0x8b && b[2] === 0x08)) return null;
    const flags = b[3];
    let i = 10;
    if (flags & 0x04) { if (!(i + 1 < b.length)) return null; i += 2 + (b[i] | (b[i + 1] << 8)); }
    if (flags & 0x08) { while (i < b.length && b[i] !== 0) i++; i++; }
    if (flags & 0x10) { while (i < b.length && b[i] !== 0) i++; i++; }
    if (flags & 0x02) i += 2;
    return i < b.length ? i : null;
  }

  const utf8 = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8") : null;
  const trimSwiftWhitespace = (s) => s.replace(/^[\t\p{Zs}]+|[\t\p{Zs}]+$/gu, "");

  /** UCalgaryRawFrameClient.pgmHeader: the header of the PGM (`P5`) image at the start of `bytes`, or null until all
   *  of it is there. Returns {width, height, bytesPerPixel, dataStart, meta}; meta holds the `#"key" value` comments,
   *  keys lower-cased, the first of a key kept. */
  function pgmHeader(data) {
    const all = asBytes(data);
    if (!all) return null;
    const b = all.subarray(0, 64 << 10);          // the header is in the first few KB
    if (!(b.length > 16 && b[0] === 0x50 && b[1] === 0x35)) return null;
    let i = 2;
    const ints = [];
    const meta = Object.create(null);
    const isSpace = (c) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09;
    while (ints.length < 3) {
      while (i < b.length && isSpace(b[i])) i++;
      if (!(i < b.length)) return null;
      if (b[i] === 0x23) {                                 // a comment, to the end of the line
        let j = i + 1;
        while (j < b.length && b[j] !== 0x0a) j++;
        const line = utf8.decode(b.subarray(i + 1, j));
        if (line.startsWith('"')) {
          const q = line.indexOf('"', 1);
          if (q >= 0) {
            const k = line.slice(1, q).toLowerCase(), v = trimSwiftWhitespace(line.slice(q + 1));
            if (!(k in meta)) meta[k] = v;
          }
        }
        i = j + 1;
        continue;
      }
      let j = i;
      while (j < b.length && b[j] >= 0x30 && b[j] <= 0x39) j++;
      // A number cut off by the end of the bytes may be short of digits (a header still inflating).
      if (!(j < b.length && j > i && j - i < 8)) return null;
      let n = 0;
      for (let k = i; k < j; k++) n = n * 10 + (b[k] - 0x30);
      ints.push(n);
      i = j;
    }
    if (!(i < b.length && isSpace(b[i]))) return null;
    i++;
    const [w, h, maxv] = ints;
    if (!(w > 0 && h > 0 && w <= 2048 && h <= 2048 && maxv > 0 && maxv <= 65535)) return null;
    return { width: w, height: h, bytesPerPixel: maxv > 255 ? 2 : 1, dataStart: i, meta };
  }

  /** UCalgaryRawFrameClient.pgmLength: how many bytes the first PGM image takes (header and pixels), once its header
   *  is in `bytes`; null before that. A page inflating a .pgm.gz can stop once it has this many bytes. */
  function pgmLength(data) {
    const h = pgmHeader(data);
    return h ? h.dataStart + h.width * h.height * h.bytesPerPixel : null;
  }

  /** UCalgaryRawFrameClient.headerDate: "2024-05-11 06:30:00.014747 UTC" → milliseconds UTC (fractional), or null. */
  function headerDate(s) {
    if (typeof s !== "string") return null;
    const t = s.split(" UTC").join("").replace(/^[\t\p{Zs}]+|[\t\p{Zs}]+$/gu, "");
    const parts = t.split(" ").filter((x) => x.length);
    if (parts.length !== 2) return null;
    const isInt = (x) => /^[+-]?\d+$/.test(x);
    const ymd = parts[0].split("-").filter((x) => x.length && isInt(x)).map(Number);
    const hms = parts[1].split(":").filter((x) => x.length);
    if (ymd.length !== 3 || hms.length !== 3 || !isInt(hms[0]) || !isInt(hms[1])
      || !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(hms[2])) return null;
    const d = new Date(0);
    d.setUTCFullYear(ymd[0], ymd[1] - 1, ymd[2]);
    if (!Number.isFinite(d.getTime())) return null;
    return d.getTime() + (Number(hms[0]) * 3600 + Number(hms[1]) * 60) * 1000 + Number(hms[2]) * 1000;
  }

  /**
   * UCalgaryRawFrameClient.pgm + measuredFirstFrame: the first PGM (`P5`) image in ALREADY-INFLATED bytes, or null
   * when it is not complete in the bytes given. Returns:
   * - width, height, and counts (a Uint16Array, row-major, row 0 the file's first row);
   * - start: "Image request start", ms UTC;
   * - exposureMs: "MSEC=" of the exposure options;
   * - serial: "Camera Serial Number", which names REGO's calibration files;
   * - imager: "Imager unique ID";
   * - length: the bytes the image took.
   * Header fields that are missing are null.
   */
  function parseFirstPGM(data) {
    const d = asBytes(data);
    if (!d) return null;
    const h = pgmHeader(d);
    if (!h) return null;
    const n = h.width * h.height, need = n * h.bytesPerPixel, at = h.dataStart;
    if (!(d.length - at >= need)) return null;
    const counts = new Uint16Array(n);
    if (h.bytesPerPixel === 2) for (let k = 0; k < n; k++) counts[k] = (d[at + 2 * k] << 8) | d[at + 2 * k + 1];
    else for (let k = 0; k < n; k++) counts[k] = d[at + k];
    const m = h.meta;
    let exposureMs = null;
    const opt = m["exposure options"];
    if (opt != null) {
      const r = opt.indexOf("MSEC=");
      if (r >= 0) {
        const num = /^[0-9.]*/.exec(opt.slice(r + 5))[0];
        if (/^(\d+\.?\d*|\.\d+)$/.test(num)) exposureMs = Number(num);
      }
    }
    return { width: h.width, height: h.height, counts, start: m["image request start"] != null ? headerDate(m["image request start"]) : null,
      exposureMs, serial: m["camera serial number"] ?? null, imager: m["imager unique id"] ?? null, length: at + need };
  }

  /** KeogramClient.cameraRank: a camera's unit number, the digits ending its name ("themis25" → 25); −1 when there
   *  are none. */
  function cameraRank(camera) {
    const m = /(\d*)$/.exec(String(camera))[1];
    return m.length ? Number(m) : -1;
  }

  /** UCalgaryRawFrameClient.pick: the file for `site` and minute `stamp` ("20230227_0712"; null: any minute) in a
   *  listing (URLs or names). A name `<stamp>_<site>_<camera>_full.pgm.gz` (THEMIS) or `…_6300.pgm.gz` (REGO). Two
   *  cameras at one site-minute resolve by camera rank (the higher unit), then by name, the first in sort order. */
  function pickRawFile(urls, network, site, stamp = null) {
    const s = String(site).toLowerCase();
    const suffix = network === "rego" ? "_6300.pgm.gz" : "_full.pgm.gz";
    let best = null;
    for (const u of urls) {
      const name = baseName(u);
      if (!name.endsWith(suffix)) continue;
      const parts = name.split("_");
      if (!(parts.length >= 5 && parts[2].toLowerCase() === s && parts[0].length === 8 && parts[1].length === 4
        && (stamp == null || name.startsWith(stamp + "_")))) continue;
      const r = cameraRank(parts[3]);
      if (best && (best.rank > r || (best.rank === r && best.name <= name))) continue;
      best = { rank: r, name, url: u };
    }
    return best ? best.url : null;
  }

  /** UCalgarySkymapClient.day: "20141102" → its UTC midnight [ms], or null. */
  function day8(s) {
    if (typeof s !== "string" || s.length !== 8) return null;
    const p = [s.slice(0, 4), s.slice(4, 6), s.slice(6)];
    if (!p.every((x) => /^[+-]?\d+$/.test(x))) return null;
    const d = new Date(0);
    d.setUTCFullYear(+p[0], +p[1] - 1, +p[2]);
    return d.getTime();
  }

  /** UCalgaryRawFrameClient.chooseCalibration: `REGO_flatfield_15652_20141102-+_v01.sav` (URLs or names), the file in
   *  force at `at` (ms or Date) for `serial`. It is the latest start on or before `at`, its end (if any) not passed,
   *  then the higher version. null when none is. */
  function chooseCalibration(urls, serial, at) {
    const t = msOf(at);
    let best = null;
    for (const u of urls) {
      const parts = baseName(u).split(".sav").join("").split("_").filter((x) => x.length);
      if (parts.length !== 5 || parts[2] !== String(serial)) continue;
      const iv = parts[3].split("-");
      if (iv.length !== 2) continue;
      const s = day8(iv[0]);
      if (s == null) continue;
      const e = iv[1] === "+" ? null : day8(iv[1]);
      if (iv[1] !== "+" && e == null) continue;
      const vs = parts[4].slice(1), v = /^[+-]?\d+$/.test(vs) ? Number(vs) : 0;
      if (!(s <= t && (e == null || t < e + 86400000))) continue;
      if (!best || (best.s !== s ? best.s < s : best.v < v)) best = { u, s, v };
    }
    return best ? best.u : null;
  }

  // ───────────────────────── GeoFrame (the astronomy LunarSky needs) ─────────────────────────
  /** GeoFrame.daysSinceJ2000: days from 2000-01-01 12:00:00 UTC. */
  const daysSinceJ2000 = (t) => (msOf(t) / 1000 - 946728000) / 86400;

  /** GeoFrame.gmst: Greenwich mean sidereal time [rad, 0…2π] (IAU 1982). */
  function gmst(t) {
    const d = daysSinceJ2000(t), T = d / 36525;
    let deg = (280.46061837 + 360.98564736629 * d + 0.000387933 * T * T - T * T * T / 38710000) % 360;
    if (deg < 0) deg += 360;
    return deg * DEG;
  }

  /** GeoFrame.sun: the Sun's ecliptic longitude and the obliquity [rad], mean equinox of date (Hapgood 1992). */
  function sun(t) {
    const T = daysSinceJ2000(t) / 36525;
    const m = (357.528 + 35999.050 * T) * DEG;
    const lam = 280.460 + 36000.772 * T + (1.915 - 0.0048 * T) * Math.sin(m) + 0.020 * Math.sin(2 * m);
    return { longitude: (lam % 360) * DEG, obliquity: (23.439 - 0.013 * T) * DEG };
  }

  /** The Sun's elevation [deg] at a station (geographic latitude, east longitude [deg]), geometric. */
  function sunElevationDeg(latDeg, lonDeg, t) {
    const s = sun(t), dec = Math.asin(Math.sin(s.obliquity) * Math.sin(s.longitude)), ra = Math.atan2(Math.cos(s.obliquity) * Math.sin(s.longitude), Math.cos(s.longitude));
    const lat = latDeg * DEG, ha = gmst(t) + lonDeg * DEG - ra;
    return Math.asin(clamp(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha), -1, 1)) / DEG;
  }

  /** The [east, north] the Sun is over, a unit vector. */
  function sunOver(latDeg, lonDeg, t) {
    const s = sun(t), dec = Math.asin(Math.sin(s.obliquity) * Math.sin(s.longitude)), ra = Math.atan2(Math.cos(s.obliquity) * Math.sin(s.longitude), Math.cos(s.longitude));
    const lat = latDeg * DEG, ha = gmst(t) + lonDeg * DEG - ra, e = -Math.cos(dec) * Math.sin(ha), n = Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(ha), r = Math.hypot(e, n) || 1;
    return [e / r, n / r];
  }

  // ───────────────────────── LunarSky ─────────────────────────
  /** LunarSky: the Moon in a ground station's sky, its elevation and how much of it is lit, for the mosaic's moonlit
   *  rule. It uses the Astronomical Almanac's low-precision lunar formulas (section D) on the mean equinox of date,
   *  seen from a spherical Earth (topocentric, no refraction). The app checked it against JPL Horizons: within 0.5° in
   *  elevation and 1 % lit. */
  const LunarSky = Object.freeze({
    /** LunarSky.moonlitFraction: moonlit means the Moon is up and more than this share of it is lit. */
    MOONLIT_FRACTION: 0.25,

    /** LunarSky.geocentric: the Moon's geocentric ecliptic longitude and latitude [rad] and its distance [Earth radii]. */
    geocentric(t) {
      const T = daysSinceJ2000(t) / 36525;
      const s = (a, b) => Math.sin((a + b * T) * DEG), c = (a, b) => Math.cos((a + b * T) * DEG);
      const lam = 218.32 + 481267.883 * T
        + 6.29 * s(134.9, 477198.85) - 1.27 * s(259.2, -413335.38)
        + 0.66 * s(235.7, 890534.23) + 0.21 * s(269.9, 954397.70)
        - 0.19 * s(357.5, 35999.05) - 0.11 * s(186.6, 966404.05);
      const beta = 5.13 * s(93.3, 483202.03) + 0.28 * s(228.2, 960400.87)
        - 0.28 * s(318.3, 6003.18) - 0.17 * s(217.6, -407332.20);
      const parallax = 0.9508 + 0.0518 * c(134.9, 477198.85) + 0.0095 * c(259.2, -413335.38)
        + 0.0078 * c(235.7, 890534.23) + 0.0028 * c(269.9, 954397.70);
      let lon = lam % 360;
      if (lon < 0) lon += 360;
      return { longitude: lon * DEG, latitude: beta * DEG, distanceRE: 1 / Math.sin(parallax * DEG) };
    },

    /** LunarSky.gei: the Moon's unit direction in GEI (mean equinox of date) and its distance [Earth radii]. */
    gei(t) {
      const m = LunarSky.geocentric(t);
      const eps = sun(t).obliquity;
      const cb = Math.cos(m.latitude), sb = Math.sin(m.latitude);
      const x = cb * Math.cos(m.longitude), yE = cb * Math.sin(m.longitude);
      return { dir: [x, Math.cos(eps) * yE - Math.sin(eps) * sb, Math.sin(eps) * yE + Math.cos(eps) * sb], distanceRE: m.distanceRE };
    },

    /** LunarSky.elevationDeg: the Moon's elevation [deg] at a station (geographic latitude, east longitude [deg]). */
    elevationDeg(latDeg, lonDeg, t) {
      const m = LunarSky.gei(t);
      const lat = latDeg * DEG, theta = gmst(t) + lonDeg * DEG;
      const up = [Math.cos(lat) * Math.cos(theta), Math.cos(lat) * Math.sin(theta), Math.sin(lat)];
      const v = [m.dir[0] * m.distanceRE - up[0], m.dir[1] * m.distanceRE - up[1], m.dir[2] * m.distanceRE - up[2]];
      const len = Math.sqrt(dot(v, v));
      return Math.asin(clamp(dot(v, up) / len, -1, 1)) / DEG;
    },

    /** The Moon's direction in a station's sky, a unit vector (east, north, up). */
    direction(latDeg, lonDeg, t) {
      const m = LunarSky.gei(t), lat = latDeg * DEG, theta = gmst(t) + lonDeg * DEG;
      const up = [Math.cos(lat) * Math.cos(theta), Math.cos(lat) * Math.sin(theta), Math.sin(lat)];
      const east = [-Math.sin(theta), Math.cos(theta), 0], north = [-Math.sin(lat) * Math.cos(theta), -Math.sin(lat) * Math.sin(theta), Math.cos(lat)];
      const v = [0, 1, 2].map(k => m.dir[k] * m.distanceRE - up[k]), len = Math.sqrt(dot(v, v));
      return [dot(v, east) / len, dot(v, north) / len, dot(v, up) / len];
    },

    /** LunarSky.illuminatedFraction: the lit share of the Moon's disc (0 new … 1 full). */
    illuminatedFraction(t) {
      const m = LunarSky.geocentric(t);
      const sunLon = sun(t).longitude;
      const cosPsi = Math.cos(m.latitude) * Math.cos(m.longitude - sunLon);   // elongation from the Sun
      const psi = Math.acos(clamp(cosPsi, -1, 1));
      const sunRE = AU_KM / R_E;
      const phase = Math.atan2(sunRE * Math.sin(psi), m.distanceRE - sunRE * Math.cos(psi));
      return (1 + Math.cos(phase)) / 2;
    },

    /** The share of its light the Moon has in a lunar eclipse, 1 outside one: how much of the Sun is in sight from its disc, on the mean.
     *  The Moon's place is from the larger terms of Meeus (1998, ch. 47), within 0.02°: `geocentric`'s 0.3° is over half an hour of an
     *  eclipse. (2025-03-14, 07 to 09 UT, over every camera: the returning moonlight was drawn as light until 2026-12-21.) */
    eclipse(t) {
      const m = LunarSky.geocentric(t), S = sun(t), away = (lon, lat) => Math.acos(clamp(-Math.cos(lat) * Math.cos(lon - S.longitude), -1, 1)) / DEG;
      if (away(m.longitude, m.latitude) > 2.2) return 1;
      const T = daysSinceJ2000(t) / 36525, D = 297.8501921 + 445267.1114034 * T, Ms = 357.5291092 + 35999.0502909 * T, Mm = 134.9633964 + 477198.8675055 * T, F = 93.2720950 + 483202.0175233 * T;
      const sum = (rows, base) => rows.reduce((a, [k, d, ms, mm, f]) => a + k * Math.sin((d * D + ms * Ms + mm * Mm + f * F) * DEG), base);
      const lon = sum([[6.288774, 0, 0, 1, 0], [1.274027, 2, 0, -1, 0], [0.658314, 2, 0, 0, 0], [0.213618, 0, 0, 2, 0], [-0.185116, 0, 1, 0, 0], [-0.114332, 0, 0, 0, 2], [0.058793, 2, 0, -2, 0], [0.057066, 2, -1, -1, 0], [0.053322, 2, 0, 1, 0], [0.045758, 2, -1, 0, 0],
        [-0.040923, 0, 1, -1, 0], [-0.034720, 1, 0, 0, 0], [-0.030383, 0, 1, 1, 0], [0.015327, 2, 0, 0, -2], [-0.012528, 0, 0, 1, 2], [0.010980, 0, 0, 1, -2], [0.010675, 4, 0, -1, 0], [0.010034, 0, 0, 3, 0], [0.008548, 4, 0, -2, 0]], 218.3164477 + 481267.88123421 * T) * DEG;
      const lat = sum([[5.128122, 0, 0, 0, 1], [0.280602, 0, 0, 1, 1], [0.277693, 0, 0, 1, -1], [0.173237, 2, 0, 0, -1], [0.055413, 2, 0, -1, 1], [0.046271, 2, 0, -1, -1], [0.032573, 2, 0, 0, 1], [0.017198, 0, 0, 2, 1], [0.009266, 2, 0, 1, -1], [0.008822, 0, 0, 2, -1]], 0) * DEG;
      // Earth's shadow at the Moon, a fiftieth wider for the air: no Sun in sight within `umbra`, all of it from `penumbra`
      const parallax = Math.asin(1 / m.distanceRE) / DEG, half = 0.2725 * parallax, umbra = 1.02 * (0.99834 * parallax + 0.0024 - 0.2666), penumbra = 1.02 * (0.99834 * parallax + 0.0024 + 0.2666), off = away(lon, lat);
      if (off > penumbra + half) return 1;
      let light = 0, area = 0;
      for (let i = 0; i < 8; i++) for (let j = 0; j < 16; j++) {
        const r = half * (i + 0.5) / 8, a = (j + 0.5) / 16 * 2 * Math.PI, x = clamp((Math.hypot(off + r * Math.cos(a), r * Math.sin(a)) - umbra) / (penumbra - umbra) * 2 - 1, -1, 1);
        light += r * (0.5 + (x * Math.sqrt(1 - x * x) + Math.asin(x)) / Math.PI); area += r;
      }
      return light / area;
    },

    /** The light the Moon gives a station, as a share of a full Moon overhead: its phase (Allen's law, 0.026 φ + 4e-9 φ⁴
     *  magnitudes at the phase angle φ [deg]) × the sine of its elevation. A half Moon 40° up gives 6 %, a 12 % crescent
     *  3° up five parts in ten thousand. */
    moonlight(latDeg, lonDeg, t) {
      const f = Math.acos(clamp(2 * LunarSky.illuminatedFraction(t) - 1, -1, 1)) / DEG;
      return Math.pow(10, -0.4 * (0.026 * f + 4e-9 * f ** 4)) * Math.max(0, Math.sin(LunarSky.elevationDeg(latDeg, lonDeg, t) * DEG)) * LunarSky.eclipse(t);
    },

    /** LunarSky.moonlit: the Moon above the station's horizon and more than a quarter lit. */
    moonlit(latDeg, lonDeg, t) {
      return LunarSky.illuminatedFraction(t) > LunarSky.MOONLIT_FRACTION && LunarSky.elevationDeg(latDeg, lonDeg, t) > 0;
    },
  });

  const api = {
    // constants
    R_E, AU_KM, NETWORKS, Palette, Condition, MIN_ELEVATION_DEG, REGO_MIN_ELEVATION_DEG, LOOKUP_SIZE, SCALE_ELEVATION_DEG,
    LOOKUP_NONE, SKYMAP_NONE, SITE_CORRECTIONS, BLEND_WIDTH_KM, EDGE_FADE_KM, SCALE_STEPS, SOFTENING_STEPS,
    THEMIS_SOFTENING_FLOOR, REGO_SOFTENING_FLOOR, CAMERA_SCALE_FLOOR, REGO_RAYLEIGHS_SCALE, STAMP_STROKE_THRESHOLD,
    STAMP_HALO_THRESHOLD, MONTAGE_SHAPE, MONTAGE_ASSUMED_MEDIAN, MONTAGE_LEAST_MEDIAN, SCALE_READINGS, THEMIS_LENS,
    // geometry
    unit, basis, gammaMax, minElevationDegFor, centralAngleDeg, elevationFromCos, inverseBilinear, correctedSite, sphereRotation,
    // skymaps and lookups
    decodeSkymap, upsampleSkymap, lookup, lookupEdge, frameUV, encodeLookup, decodeLookup,
    // images, cameras, layers, scales
    makeImage, makeCamera, layer, cameraLayer, stretchMask, blendTau, edgeFade, display, stepped, stretchTop, easedTop, softening,
    commonScale, cameraScale, regoScale, darkLevel, rawImage,
    // montage tiles
    tileRect, MontageCamera, isStamp, resolvedCamera, montageImage, stampStrokes, fillStrokes, MontageScale,
    montageSkyMedian, montageCounts, brightestMinutes, imagedMinutes,
    // viewing correction, color, sampling
    extinction, themisLensResponse, viewingFactor, viewingTable, tableValue, heat, prepare, sample, sampleBlended,
    smooth, color, bilinearRGBA,
    // which cameras to fetch (Helios's SkyCoverage)
    coveragePlan, COVERAGE_MIN_SHARE, mayBeOnScreen, montageDark, steadied, modelDark, followed, darkAt, frameDark, capDark, colorHeld, arcHeld, magneticNorth, blackSky, stillLight, withStill, wideShare, starsAbout, WIDE, moonlitGray, MOONLIT_GRAY, moonlitCloud, moonlitAurora, movedMean, auroraHue, auroraSpots, wholeSpots, BRIGHT, redLine, redHeld, HUE_KEEP, HUE_LIT, UNJUDGED_TOP, UNJUDGED_RED, underCap, tileTop, TILE_BOTTOM, auroraSigns, starPoints, starsSeen, STARS, signsSum, overcastAt, hourSigns, signsAt, SIGNS, SIGNS_KEEP, SIGNS_CENTERS, LAMPS_MOST, lessMoonlit, trueHue, rise, frameAt, moonColumn, lessBloom, lessDark, lessDusk, lessGrain, brightestDrawn, drawnAt, lampShare, grayed, withRoom, DARK_CENTERS, skyLevels, skyHigh, skyFloorSpan, SKY_FLOOR_NODES,
    SKY, looks, nodeLooks, skyModel, skyAdds, skyMost, duskShare, duskOf, duskShape, worth, ghosts, spared, glareOf, GHOST_FADE, MOON_GLARE, MOON_LOW, LOW_FADE, DUSK_GATE, LIGHT_TOP, CLOUDY_GAIN,
    // raw-frame parsing and file choice
    gzipPayloadStart, pgmHeader, pgmLength, parseFirstPGM, headerDate, cameraRank, pickRawFile, chooseCalibration,
    // astronomy
    daysSinceJ2000, gmst, sun, sunElevationDeg, sunOver, LunarSky,
    // montage decoding
    cameraSpec, montagePixels,
    // aliases the page's sky model calls (the same functions and values as above). CONDITION is the Swift rawValues:
    // clear 0, moonlit 1, cloudy 2.
    CONDITION: Condition, minElevationDeg: minElevationDegFor,
    saturatedShare: SATURATED_SHARE, saturatedLevel: SATURATED_LEVEL, saturatedShareOfTile, tileSky,
    brightSkyQuartile: BRIGHT_SKY_QUARTILE, brightSkyLevel: BRIGHT_SKY_LEVEL,
    cameraScaleFloor: CAMERA_SCALE_FLOOR, themisSofteningFloor: THEMIS_SOFTENING_FLOOR,
    regoSofteningFloor: REGO_SOFTENING_FLOOR, regoRayleighsScale: REGO_RAYLEIGHS_SCALE,
    montageAssumedMedian: MONTAGE_ASSUMED_MEDIAN, scaleElevationDeg: SCALE_ELEVATION_DEG,
  };
  root.SkyMosaic = api;
  root.LunarSky = LunarSky;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  // As a worker (js/leo-sky-data.js's `table`): a camera's lookup from its skymap file, { id, buf, meta, opts } → { id, l: null where it does not decode }
  if (typeof importScripts === "function" && typeof window === "undefined") root.onmessage = ({ data: { id, buf, meta, opts } }) => {
    let l = null;
    try { l = lookup(decodeSkymap(buf, meta), opts); } catch (e) { /* null */ }
    root.postMessage({ id, l }, l ? [l.uv.buffer, l.frameElevation.buffer] : []);
  };
})(typeof window !== "undefined" ? window : globalThis);

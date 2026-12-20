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
  /** SkyMosaic.tileSky: a montage tile's sky above 15°, by its brightest channel (0–255): the share at or above
   *  SATURATED_GRAY, the lower quartile and the median, with isSaturated, isBright and dimmedScale (the top of the scale
   *  that draws a bright sky's median at BRIGHT_SKY_LEVEL). `image` is the tile as montageImage made it (a = 1 where
   *  drawn). null with fewer than 64 sky pixels. */
  function tileSky(image, lookup, color) {
    const w = image.width, h = image.height, W = lookup.frameWidth, H = lookup.frameHeight, px = image.rgba;
    if (!(w > 0 && h > 0) || px.length !== 4 * w * h || lookup.frameElevation.length !== W * H) return null;
    const bins = new Uint32Array(256);
    let sky = 0;
    for (let r = 0; r < h; r++) {
      const fy = Math.min(H - 1, Math.trunc((r + 0.5) * H / h));
      for (let c = 0; c < w; c++) {
        const o = 4 * (r * w + c);
        if (!(px[o + 3] > 0)) continue;
        const el = lookup.frameElevation[fy * W + Math.min(W - 1, Math.trunc((c + 0.5) * W / w))];
        if (el === 255 || el < 15) continue;
        sky++;
        bins[Math.max(0, Math.min(255, Math.round(color ? Math.max(px[o], px[o + 1], px[o + 2]) : px[o])))]++;
      }
    }
    if (sky < 64) return null;
    const level = (share) => { const want = Math.max(1, Math.ceil(share * sky)); let seen = 0; for (let v = 0; v < 256; v++) { seen += bins[v]; if (seen >= want) return v; } return 255; };
    let full = 0;
    for (let v = SATURATED_GRAY; v < 256; v++) full += bins[v];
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
   * Returns {image, dark, high, median, rayleighs}: high and median are the 99.5th percentile and the median of the
   * sky above 10°. null when the frame and the lookup are not the same size, or fewer than 64 sky pixels are above 10°.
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
    return { image: makeImage(w, h, rgba), dark, high, median: s[Math.trunc(n / 2)], rayleighs: gain != null };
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
   * - TREx RGB: 83 × 72-px RGB tiles.
   * `greenChannel` means brightness is the green channel. The gray → counts curves of SkyImageFrame are not part of
   * the mosaic and are not here.
   */
  const MontageCamera = Object.freeze({
    themis: { stampRows: [50 / 64, 64 / 64], stampCols: [12 / 64, 48 / 64], greenChannel: false, stampCandidates: [] },
    smile: { stampRows: [62 / 83, 75 / 83], stampCols: [20 / 83, 58 / 83], greenChannel: true, stampCandidates: [] },
    rego: { stampRows: [44 / 64, 64 / 64], stampCols: [11 / 64, 43 / 64], greenChannel: false,
      stampCandidates: [{ rows: [55 / 64, 64 / 64], cols: [12 / 64, 40 / 64] }, { rows: [44 / 64, 55 / 64], cols: [11 / 64, 43 / 64] }] },
    trexRGB: { stampRows: [51 / 72, 63 / 72], stampCols: [19 / 83, 57 / 83], greenChannel: true, stampCandidates: [] },
  });

  /** The montage camera of `network` (MontageCamera), or null for a network with no montage. */
  const cameraSpec = (network) => MontageCamera[network] ?? null;

  /**
   * KeogramPixels.init(imageData:greenChannel:): a decoded montage's RGBA (a canvas's ImageData.data: Uint8Array or
   * Uint8ClampedArray, 4 per pixel, top row first) → the montage {width, height, gray, peak, rgb} the montage
   * functions take.
   * - For a network read by its green channel (TREx RGB, SMILE): gray is the green channel, peak the brightest
   *   channel and rgb the R, G, B (3 per pixel).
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
      const peak = new Uint8Array(n), rgb = new Uint8Array(3 * n);
      for (let i = 0; i < n; i++) {
        const r = rgba[4 * i], g = rgba[4 * i + 1], b = rgba[4 * i + 2];
        gray[i] = g; peak[i] = Math.max(r, g, b);
        rgb[3 * i] = r; rgb[3 * i + 1] = g; rgb[3 * i + 2] = b;
      }
      return { width: w, height: h, gray, peak, rgb };
    }
    for (let i = 0; i < n; i++) {
      const r = rgba[4 * i], g = rgba[4 * i + 1], b = rgba[4 * i + 2];
      gray[i] = r === g && g === b ? r : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    }
    return { width: w, height: h, gray, peak: null, rgb: null };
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

  /** A flat white tile: a minute that was not imaged. */
  function isFlatWhite(gray, W, x0, y0, w, h) {
    let sum = 0, sq = 0;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { const g = gray[(y0 + r) * W + x0 + c]; sum += g; sq += g * g; }
    const n = w * h, mean = sum / n;
    return mean >= 250 && Math.sqrt(Math.max(0, sq / n - mean * mean)) < 2;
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
    const n = w * h, mean = sum / n;
    if (mean >= 250 && Math.sqrt(Math.max(0, sq / n - mean * mean)) < 2) return null;
    if (drawn < 64) return null;
    fillStrokes(rgba, w, h, toFill);
    return makeImage(w, h, rgba);
  }

  /** SkyMosaic.montageGrayPerDecade: UCalgary renders a THEMIS montage on a roughly logarithmic scale, about this many
   *  grays to a decade of counts (fitted on 335 frame pairs of 2015-10-07). */
  const MONTAGE_GRAY_PER_DECADE = 195.7;
  /** SkyMosaic.montageAssumedMedian: the median sky [counts above dark] a camera-hour's tiles are given when no full
   *  frame has been seen and no stretch is kept. */
  const MONTAGE_ASSUMED_MEDIAN = 1000;

  /**
   * SkyMosaic.MontageScale: one camera-hour's montage scale, counts above dark = 10^((gray − zeroGray) / 195.7).
   * A scale is {zeroGray, measured}; `measured` is true when a full frame of the camera set it.
   * - make(zeroGray, measured) builds one.
   * - fromMedians(medianGray, medianCounts, measured) builds one from one sky seen both ways; it is null when either
   *   is not a positive, finite number.
   * - counts(scale, gray) gives counts above dark.
   * - carried(scale, from, to) is the neighboring hour's scale: the sky's median, `from` gray in this hour's tiles,
   *   is `to` in the other hour's.
   */
  const MontageScale = Object.freeze({
    make: (zeroGray, measured) => ({ zeroGray, measured: !!measured }),
    fromMedians(medianGray, medianCounts, measured) {
      if (!(Number.isFinite(medianGray) && medianGray >= 0 && Number.isFinite(medianCounts) && medianCounts > 0)) return null;
      return { zeroGray: medianGray - MONTAGE_GRAY_PER_DECADE * Math.log10(medianCounts), measured: !!measured };
    },
    counts: (scale, gray) => Math.pow(10, (gray - scale.zeroGray) / MONTAGE_GRAY_PER_DECADE),
    carried: (scale, from, to) => ({ zeroGray: scale.zeroGray + (to - from), measured: scale.measured }),
  });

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
      const n = w * h, mean = sum / n;
      if (mean >= 250 && Math.sqrt(Math.max(0, sq / n - mean * mean)) < 2) continue;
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
    // 256 grays: one table, not a power per pixel. A filled stroke is between two.
    const table = new Float32Array(256);
    for (let g = 0; g < 256; g++) table[g] = MontageScale.counts(scale, g);
    const f = Math.fround;
    const rgba = Float32Array.from(tile.rgba);
    const sky = new Float32Array(w * h);
    let n = 0;
    for (let r = 0; r < h; r++) {
      const fy = Math.min(H - 1, Math.trunc((r + 0.5) * H / h));
      for (let c = 0; c < w; c++) {
        const o = 4 * (r * w + c);
        if (!(rgba[o + 3] > 0)) continue;
        const g = Math.max(0, Math.min(255, rgba[o]));
        const lo = Math.trunc(g), t = f(g - lo);
        const v = lo >= 255 ? table[255] : f(f(table[lo] * f(1 - t)) + f(table[lo + 1] * t));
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
    const cg = new Float64Array(n), part = new Float64Array(n), member = new Uint8Array(n);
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
    if (!(total > 0)) return { order: [], share };
    for (let c = 0; c < n; c++) share[c] /= total;
    // the greedy cover over the cameras worth fetching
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
    return { order, share };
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
    STAMP_HALO_THRESHOLD, MONTAGE_GRAY_PER_DECADE, MONTAGE_ASSUMED_MEDIAN, THEMIS_LENS,
    // geometry
    unit, basis, gammaMax, minElevationDegFor, centralAngleDeg, elevationFromCos, inverseBilinear, correctedSite, sphereRotation,
    // skymaps and lookups
    decodeSkymap, upsampleSkymap, lookup, lookupEdge, frameUV, encodeLookup, decodeLookup,
    // images, cameras, layers, scales
    makeImage, makeCamera, layer, cameraLayer, stretchMask, blendTau, edgeFade, display, stepped, stretchTop, softening,
    commonScale, cameraScale, regoScale, darkLevel, rawImage,
    // montage tiles
    tileRect, MontageCamera, isStamp, resolvedCamera, montageImage, stampStrokes, fillStrokes, MontageScale,
    montageSkyMedian, montageCounts,
    // viewing correction, color, sampling
    extinction, themisLensResponse, viewingFactor, viewingTable, tableValue, heat, prepare, sample, sampleBlended,
    smooth, color, bilinearRGBA,
    // which cameras to fetch (Helios's SkyCoverage)
    coveragePlan, COVERAGE_MIN_SHARE,
    // raw-frame parsing and file choice
    gzipPayloadStart, pgmHeader, pgmLength, parseFirstPGM, headerDate, cameraRank, pickRawFile, chooseCalibration,
    // astronomy
    daysSinceJ2000, gmst, sun, LunarSky,
    // montage decoding
    cameraSpec, montagePixels,
    // aliases the page's sky model calls (the same functions and values as above). CONDITION is the Swift rawValues:
    // clear 0, moonlit 1, cloudy 2.
    CONDITION: Condition, minElevationDeg: minElevationDegFor,
    saturatedShare: SATURATED_SHARE, saturatedLevel: SATURATED_LEVEL, saturatedShareOfTile, tileSky,
    brightSkyQuartile: BRIGHT_SKY_QUARTILE, brightSkyLevel: BRIGHT_SKY_LEVEL,
    makeMontageScale: MontageScale.fromMedians, montageCountsOf: MontageScale.counts, carriedScale: MontageScale.carried,
    cameraScaleFloor: CAMERA_SCALE_FLOOR, themisSofteningFloor: THEMIS_SOFTENING_FLOOR,
    regoSofteningFloor: REGO_SOFTENING_FLOOR, regoRayleighsScale: REGO_RAYLEIGHS_SCALE,
    montageAssumedMedian: MONTAGE_ASSUMED_MEDIAN, scaleElevationDeg: SCALE_ELEVATION_DEG,
  };
  root.SkyMosaic = api;
  root.LunarSky = LunarSky;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

/* Where a satellite in low orbit is, from its published orbital elements (2026-12-31): the SGP4 model, near-Earth part, written from its published equations.
 *
 *   F. R. Hoots, R. L. Roehrich, "Models for Propagation of NORAD Element Sets", Spacetrack Report No. 3, 1980: the equations, in its order and with its names.
 *   D. A. Vallado, P. Crawford, R. Hujsak, T. S. Kelso, "Revisiting Spacetrack Report #3", AIAA 2006-6753, 2006: the constants (WGS-72), the start values of the mean motion, the
 *   limits near a circular orbit, the frame of the result (TEME) and its turn into the Earth's own by the sidereal time of 1982.
 * No code of a library is in it. tools/satellites_check.js compares it with the numbers printed in both.
 *
 *   SGP4.parse(csv)             CelesTrak's rows → [{ name, id, launch, epoch (ms), n (rev/day), e, i, node, peri, M (degrees), bstar }]
 *   SGP4.start(element)         → what stays the same for one satellite, or null for an orbit of 225 minutes and more (that needs the deep-space part, which is not here)
 *   SGP4.at(start, minutes, out) → [x, y, z, vx, vy, vz] in km and km/s, TEME, or null where the model ends (decayed, or no ellipse any more)
 *   SGP4.place(state, ms)       → { lat, lon (degrees), h (km over the ellipsoid), v (km/s, against the stars) }
 *   SGP4.onGlobe(state, turn, out, k)   the same as a point over the page's globe, and how it moves
 *   SGP4.Flock(csv, low)        many of them at once, in typed arrays
 *
 * What is left out: the deep-space part (Moon, Sun and resonances); the motion of the pole, about 10 m; and the difference of UT1 and UTC, under 0.9 s, which is under 420 m on
 * the ground at the equator.
 * Loaded as a worker (js/satellites-layer.js) it does the flock's work beside the page.
 */
(function (root) {
  "use strict";
  // WGS-72, as the elements are made with it
  const RE = 6378.135, MU = 398600.8, J2 = 0.001082616, J3 = -0.00000253881, J4 = -0.00000165597;
  const KE = 60 / Math.sqrt(RE ** 3 / MU), K2 = J2 / 2, K4 = -3 / 8 * J4, A30 = -J3;           // KE: the root of the Earth's attraction, in Earth radii and minutes
  const Q0 = 120, S0 = 78, TAU = 2 * Math.PI, DEG = Math.PI / 180, DAY = 1440, LONGEST = 225;
  const GLOBE = 6371.2;                                                                          // the page's globe, a sphere [km]

  // ───────────────────────── the elements ─────────────────────────
  /** CelesTrak's CSV: a line of names, then a line for each satellite. A row that is not whole is left out. */
  function parse(csv) {
    const lines = csv.split(/\r?\n/), at = Object.fromEntries((lines[0] || "").split(",").map((k, i) => [k.trim(), i])), out = [];
    const need = ["OBJECT_NAME", "OBJECT_ID", "EPOCH", "MEAN_MOTION", "ECCENTRICITY", "INCLINATION", "RA_OF_ASC_NODE", "ARG_OF_PERICENTER", "MEAN_ANOMALY", "NORAD_CAT_ID", "BSTAR"];
    if (need.some(k => at[k] === undefined)) throw new Error("not a table of orbital elements");
    for (let k = 1; k < lines.length; k++) {
      const c = lines[k].split(","); if (c.length < need.length) continue;
      const t = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d(?:\.\d+)?)$/.exec(c[at.EPOCH]), num = (q) => (c[at[q]] === "" ? NaN : +c[at[q]]);
      if (!t) continue;
      const el = { name: c[at.OBJECT_NAME].trim(), id: num("NORAD_CAT_ID"), launch: c[at.OBJECT_ID].trim(), epoch: Date.UTC(+t[1], t[2] - 1, +t[3], +t[4], +t[5]) + 1000 * +t[6],
                   n: num("MEAN_MOTION"), e: num("ECCENTRICITY"), i: num("INCLINATION"), node: num("RA_OF_ASC_NODE"), peri: num("ARG_OF_PERICENTER"), M: num("MEAN_ANOMALY"), bstar: num("BSTAR") };
      if ([el.id, el.epoch, el.n, el.e, el.i, el.node, el.peri, el.M, el.bstar].every(Number.isFinite) && el.n > 0 && el.e >= 0 && el.e < 1) out.push(el);
    }
    return out;
  }

  // ───────────────────────── the model ─────────────────────────
  function start(el) {
    const n0 = el.n * TAU / DAY; if (TAU / n0 >= LONGEST) return null;
    const e = el.e, i = el.i * DEG, w = el.peri * DEG, M = el.M * DEG, node = el.node * DEG, th = Math.cos(i), si = Math.sin(i), th2 = th * th, th4 = th2 * th2, b2 = 1 - e * e, b = Math.sqrt(b2);
    // the mean motion and the half axis without the Earth's flattening in them ("recovered from the input elements")
    const d = (a) => 1.5 * K2 * (3 * th2 - 1) / (a * a * b2 * b), a1 = (KE / n0) ** (2 / 3), d1 = d(a1), a0 = a1 * (1 - d1 / 3 - d1 * d1 - 134 / 81 * d1 ** 3), n = n0 / (1 + d(a0)), a = (KE / n) ** (2 / 3);
    // the density of the air: its two numbers change for a low perigee
    const peri = (a * (1 - e) - 1) * RE, s0 = peri < 156 ? (peri < 98 ? 20 : peri - S0) : S0, s = 1 + s0 / RE, q4 = ((Q0 - s0) / RE) ** 4;
    const xi = 1 / (a - s), eta = a * e * xi, eta2 = eta * eta, ee = e * eta, psi = Math.abs(1 - eta2), c0 = q4 * xi ** 4, c1 = c0 / psi ** 3.5, round = e <= 1e-4;
    const C2 = c1 * n * (a * (1 + 1.5 * eta2 + ee * (4 + eta2)) + 1.5 * K2 * xi / psi * (1.5 * th2 - 0.5) * (8 + 3 * eta2 * (8 + eta2)));
    const C1 = el.bstar * C2, C3 = round ? 0 : c0 * xi * A30 * n * si / (K2 * e);
    const C4 = 2 * n * c1 * a * b2 * (2 * eta * (1 + ee) + 0.5 * (e + eta * eta2)
      - 2 * K2 * xi / (a * psi) * (3 * (1 - 3 * th2) * (1 + 1.5 * eta2 - 2 * ee - 0.5 * ee * eta2) + 0.75 * (1 - th2) * (2 * eta2 - ee - ee * eta2) * Math.cos(2 * w)));
    const C5 = 2 * c1 * a * b2 * (1 + 2.75 * (eta2 + ee) + ee * eta2);
    const C12 = C1 * C1, D2 = 4 * a * xi * C12, D3 = 4 / 3 * a * xi * xi * (17 * a + s) * C12 * C1, D4 = 2 / 3 * a * a * xi ** 3 * (221 * a + 31 * s) * C12 * C12;
    // how the ellipse turns by the Earth's flattening
    const a2 = a * a, a4 = a2 * a2, b4 = b2 * b2, b8 = b4 * b4;
    const Md = n * (1 + 3 * K2 * (3 * th2 - 1) / (2 * a2 * b * b2) + 3 * K2 * K2 * (13 - 78 * th2 + 137 * th4) / (16 * a4 * b * b2 * b4));
    const wd = n * (-3 * K2 * (1 - 5 * th2) / (2 * a2 * b4) + 3 * K2 * K2 * (7 - 114 * th2 + 395 * th4) / (16 * a4 * b8) + 5 * K4 * (3 - 36 * th2 + 49 * th4) / (4 * a4 * b8));
    const nd = n * th * (-3 * K2 / (a2 * b4) + 3 * K2 * K2 * (4 - 19 * th2) / (2 * a4 * b8) + 5 * K4 * (3 - 7 * th2) / (2 * a4 * b8));
    const simple = peri < 220, g = 1 + th;
    return {
      el, n, a, e, i, w, M, node, Md, wd, nd, th, si, th2, bstar: el.bstar, simple, C1, C4, C5: simple ? 0 : C5, D2: simple ? 0 : D2, D3: simple ? 0 : D3, D4: simple ? 0 : D4,
      nq: -10.5 * n * K2 * th / (a2 * b2) * C1, wC: simple ? 0 : el.bstar * C3 * Math.cos(w), Mc: simple || round ? 0 : -2 / 3 * c0 * el.bstar / ee, eta, M3: (1 + eta * Math.cos(M)) ** 3, sM: Math.sin(M),
      L2: 1.5 * C1, L3: simple ? 0 : D2 + 2 * C12, L4: simple ? 0 : 0.25 * (3 * D3 + 12 * C1 * D2 + 10 * C1 * C12), L5: simple ? 0 : 0.2 * (3 * D4 + 12 * C1 * D3 + 6 * D2 * D2 + 30 * C12 * D2 + 15 * C12 * C12),
      ay: A30 * si / (4 * K2), al: A30 * si * (3 + 5 * th) / (8 * K2 * (Math.abs(g) > 1.5e-12 ? g : 1.5e-12)),
      minutes: TAU / n, apogee: (a * (1 + e) - 1) * RE, perigee: peri,
    };
  }

  const S = new Float64Array(6);
  /** The state `t` minutes from the elements' own time. The array is used again at the next call, unless `out` is given. */
  function at(o, t, out = S) {
    // the air's drag and the slow turn of the ellipse
    const t2 = t * t, MDF = o.M + o.Md * t, wDF = o.w + o.wd * t, node = o.node + o.nd * t + o.nq * t2;
    let M = MDF, w = wDF, shrink = 1 - o.C1 * t, e = o.e - o.bstar * o.C4 * t, L = o.L2 * t2;
    if (!o.simple) {
      const d = o.wC * t + (o.Mc ? o.Mc * ((1 + o.eta * Math.cos(MDF)) ** 3 - o.M3) : 0), t3 = t2 * t, t4 = t3 * t;
      M += d; w -= d;
      shrink -= o.D2 * t2 + o.D3 * t3 + o.D4 * t4; e -= o.bstar * o.C5 * (Math.sin(M) - o.sM); L += o.L3 * t3 + t4 * (o.L4 + t * o.L5);
    }
    const a = o.a * shrink * shrink;
    if (!(shrink > 0) || e >= 1 || e < -0.001) return null;
    if (e < 1e-6) e = 1e-6;
    const n = KE / (a * Math.sqrt(a)), IL = M + w + node + o.n * L;
    // the long waves of J3
    const pb = 1 / (a * (1 - e * e)), axN = e * Math.cos(w), ayN = e * Math.sin(w) + o.ay * pb, U = (IL + o.al * pb * axN - node) % TAU;
    // Kepler's equation, for the anomaly from the node
    let E = U, sE = 0, cE = 0;
    for (let k = 0; k < 10; k++) {
      sE = Math.sin(E); cE = Math.cos(E);
      let d = (U - ayN * cE + axN * sE - E) / (1 - axN * cE - ayN * sE);
      if (d > 0.95) d = 0.95; else if (d < -0.95) d = -0.95;
      E += d; if (Math.abs(d) < 1e-12) break;
    }
    sE = Math.sin(E); cE = Math.cos(E);
    const ec = axN * cE + ayN * sE, es = axN * sE - ayN * cE, eL2 = axN * axN + ayN * ayN, pL = a * (1 - eL2);
    if (!(pL > 0)) return null;
    const r = a * (1 - ec), rd = KE * Math.sqrt(a) / r * es, rf = KE * Math.sqrt(pL) / r, bL = Math.sqrt(1 - eL2), f = es / (1 + bL);
    const cu = a / r * (cE - axN + ayN * f), su = a / r * (sE - ayN - axN * f), s2 = 2 * su * cu, c2 = 1 - 2 * su * su, k1 = K2 / pL, k2 = k1 / pL, th2 = o.th2;
    // the short waves of J2
    const rk = r * (1 - 1.5 * k2 * bL * (3 * th2 - 1)) + 0.5 * k1 * (1 - th2) * c2, uk = Math.atan2(su, cu) - 0.25 * k2 * (7 * th2 - 1) * s2, nk = node + 1.5 * k2 * o.th * s2, ik = o.i + 1.5 * k2 * o.th * o.si * c2;
    const rdk = rd - n * k1 * (1 - th2) * s2, rfk = rf + n * k1 * ((1 - th2) * c2 - 1.5 * (1 - 3 * th2));
    if (rk < 1) return null;                                                                     // (below the ground: it has come down)
    const sn = Math.sin(nk), cn = Math.cos(nk), si = Math.sin(ik), ci = Math.cos(ik), suk = Math.sin(uk), cuk = Math.cos(uk), mx = -sn * ci, my = cn * ci;
    const ux = mx * suk + cn * cuk, uy = my * suk + sn * cuk, uz = si * suk, vx = mx * cuk - cn * suk, vy = my * cuk - sn * suk, vz = si * cuk, V = RE / 60;
    out[0] = RE * rk * ux; out[1] = RE * rk * uy; out[2] = RE * rk * uz;
    out[3] = V * (rdk * ux + rfk * vx); out[4] = V * (rdk * uy + rfk * vy); out[5] = V * (rdk * uz + rfk * vz);
    return out;
  }

  // ───────────────────────── onto the Earth ─────────────────────────
  /** The Earth's turn (GMST of 1982, in radians) at a time that is taken as UT1. */
  function turn(ms) {
    const T = (ms / 864e5 + 2440587.5 - 2451545) / 36525, s = 67310.54841 + (876600 * 3600 + 8640184.812866) * T + 0.093104 * T * T - 6.2e-6 * T ** 3;
    const g = (s / 240 * DEG) % TAU; return g < 0 ? g + TAU : g;
  }
  const SPIN = 7.29211514670698e-5;                                                              // [rad/s]
  const AE = 6378.137, FL = 1 / 298.257223563, E2 = FL * (2 - FL), BE = AE * (1 - FL), EP2 = E2 / (1 - E2);
  /** Bowring's (1976) latitude and height over the WGS-84 ellipsoid: at these heights right to a millimeter in one step. → [sin, cos, h] */
  function over(p, z, out) {
    const u = Math.atan2(z * AE, p * BE), su = Math.sin(u), cu = Math.cos(u), y = z + EP2 * BE * su * su * su, x = p - E2 * AE * cu * cu * cu, q = Math.sqrt(x * x + y * y);
    out[0] = y / q; out[1] = x / q; out[2] = p * out[1] + z * out[0] - AE * Math.sqrt(1 - E2 * out[0] * out[0]); return out;
  }
  const G = [0, 0, 0];
  function place(s, ms) {
    const g = turn(ms), p = Math.hypot(s[0], s[1]); over(p, s[2], G);
    let lon = (Math.atan2(s[1], s[0]) - g) / DEG; lon = ((lon + 540) % 360 + 360) % 360 - 180;
    return { lat: Math.atan2(G[0], G[1]) / DEG, lon, h: G[2], v: Math.hypot(s[3], s[4], s[5]) };
  }
  /** On the page's globe a place stands by its latitude on the map. So a satellite stands over the place it is over, at its height: [x, y, z] in radii of the globe, Earth-fixed, and
   *  how it moves there, a second, in out[k…k+5]. g: turn(ms). (The movement is right to 0.4 %.) */
  function onGlobe(s, g, out, k) {
    const c = Math.cos(g), n = Math.sin(g), x = c * s[0] + n * s[1], y = c * s[1] - n * s[0], z = s[2], p = Math.sqrt(x * x + y * y); over(p, z, G);
    const R = 1 + G[2] / GLOBE, q = R * G[1] / p;
    out[k] = q * x; out[k + 1] = q * y; out[k + 2] = R * G[0];
    out[k + 3] = (c * s[3] + n * s[4] + SPIN * y) / GLOBE; out[k + 4] = (c * s[4] - n * s[3] - SPIN * x) / GLOBE; out[k + 5] = s[5] / GLOBE;
  }

  // ───────────────────────── many at once ─────────────────────────
  /** How far from its elements' own time a satellite is computed [ms]. */
  const REACH = 7 * 864e5;
  /** All satellites of a table whose highest point is under `low` km. fill(ms, out, a, b): the ones from a to b (all of them, if it is not said), six numbers each as in onGlobe; one that
   *  cannot be computed, or whose elements are too old, stands at the Earth's center, where nothing is seen. → how many those are. */
  function Flock(csv, low = 2000) {
    const all = parse(csv), of = all.map(start).filter(o => o && o.apogee < low), st = new Float64Array(6), epochs = of.map(o => o.el.epoch).sort((a, b) => a - b);
    return {
      n: of.length, all: all.length, of, epochs: [epochs[0], epochs[epochs.length >> 1], epochs[epochs.length - 1]],
      fill(ms, out, a = 0, b = of.length) {
        const g = turn(ms); let lost = 0;
        for (let k = a; k < b; k++) { const o = of[k]; if (Math.abs(ms - o.el.epoch) <= REACH && at(o, (ms - o.el.epoch) / 60e3, st)) onGlobe(st, g, out, 6 * k); else { out.fill(0, 6 * k, 6 * k + 6); lost++; } }
        return lost;
      },
    };
  }

  const API = { parse, start, at, place, turn, onGlobe, Flock, GLOBE, LONGEST, REACH };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (typeof root.importScripts !== "function") { root.SGP4 = API; return; }

  // ── as a worker: { csv } → { n, all, epochs }; then { ms, buffer } → { ms, buffer, lost, took } ──
  let flock = null;
  root.onmessage = ({ data }) => {
    try {
      if (data.csv) { flock = Flock(data.csv); root.postMessage({ n: flock.n, all: flock.all, epochs: flock.epochs }); return; }
      const t = performance.now(), out = data.buffer && data.buffer.byteLength === 24 * flock.n ? new Float32Array(data.buffer) : new Float32Array(6 * flock.n), lost = flock.fill(data.ms, out);
      root.postMessage({ ms: data.ms, buffer: out.buffer, lost, took: performance.now() - t }, [out.buffer]);
    } catch (e) { root.postMessage({ failed: String(e && e.message) }); }
  };
})(typeof self === "undefined" ? globalThis : self);

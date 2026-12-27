#!/usr/bin/env python3
"""Builds assets/data/home-orbits.json, the orbits behind the home page's pull-back (js/gfx/pullback.js).

Each spacecraft near the Earth is kept as one Kepler orbit, fitted to its positions from NASA's SSCWeb: six numbers in
place of thousands of positions. The rest are JPL Horizons' osculating elements about the Sun. The figure flies them
from there, so what it draws is each mission's orbit in December 2026, not a prediction for a given minute; the fit's
own miss is printed and kept with it.

    python3 -I tools/home_orbits.py <folder>

<folder> holds what the archives answered, each fetched once:
  ssc_2026.json   SSCWeb locations (GSE, km), 2026-12-20 12:00 to 2026-12-23 18:00 UT, of mms1, themis a/d/e (pred),
                  themis b/c (pred, ARTEMIS P1 and P2), arase, goes18, goes19, sdo, tracers1/2, wind, ace, imap, solar1
  parker.json, solo.json, sta.json   Horizons ELEMENTS about the Sun, J2000 ecliptic, AU and days (-96, -144, -234).
                  Parker's are of 2026-11-18: Horizons has no trajectory for it from 2026-11-23 to 2027-04-05.
                  Solar Orbiter's run to 2026-12-30: the flyby of Venus on 24 December turns its orbit, and the figure
                  shows it from about the 25th.
  loc1…4.json     SSCWeb locations (GSE, km), 2017-07-10 10:00 to 2017-07-14 10:00 UT, of mms1, themisa/d/e, cluster1-4,
                  rbspa/b, sdo, goes16, arase, geotail: the fleet's figure (js/gfx/fleet.js)
  moon.json       Horizons VECTORS of the Moon about the Earth, J2000 ecliptic, km, 12-hourly
Sky: assets/data/hso/stars.bin (Yale Bright Star Catalogue), its brightest 460.
"""
import json, math, struct, sys
from datetime import datetime, timezone
from pathlib import Path
import numpy as np
from scipy.optimize import least_squares

SRC, SITE = Path(sys.argv[1]), Path(__file__).resolve().parent.parent
RE = 6371.2                                     # km, SSCWeb's
MU_E = 398600.4418 / RE**3 * 86400**2           # R_E^3 / day^2
MU_M = 4902.800 / RE**3 * 86400**2
T0 = datetime(2026, 12, 22, tzinfo=timezone.utc)


def un(v):
    """SSCWeb's JSON names each value's Java class: ["java.util.ArrayList", value]."""
    if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and "." in v[0]:
        return un(v[1])
    if isinstance(v, list):
        return [un(x) for x in v]
    if isinstance(v, dict):
        return {k: un(x) for k, x in v.items()}
    return v


def sun_longitude(d):
    """The Sun's geocentric ecliptic longitude [rad], d days after T0 (Astronomical Almanac's low-precision formula)."""
    n = d + (T0 - datetime(2000, 1, 1, 12, tzinfo=timezone.utc)).total_seconds() / 86400
    g = np.radians(357.528 + 0.9856003 * n)
    return np.radians(280.460 + 0.9856474 * n + 1.915 * np.sin(g) + 0.020 * np.sin(2 * g) - 1.397 * n / 36525)   # J2000's equinox


def to_ecliptic(p, d):
    c, s = np.cos(sun_longitude(d)), np.sin(sun_longitude(d))
    return np.stack([c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]])


def kepler(el, d, mu):
    """[a, e, i, node, peri, M0] (rad) at d days after T0 -> positions."""
    a, e, i, O, w, M0 = el
    M = M0 + math.sqrt(mu / a**3) * d
    E = M + e * np.sin(M)
    for _ in range(30):
        E = E - (E - e * np.sin(E) - M) / (1 - e * np.cos(E))
    x, y = a * (np.cos(E) - e), a * math.sqrt(1 - e * e) * np.sin(E)
    X, Y = math.cos(w) * x - math.sin(w) * y, math.sin(w) * x + math.cos(w) * y
    return np.stack([math.cos(O) * X - math.sin(O) * math.cos(i) * Y, math.sin(O) * X + math.cos(O) * math.cos(i) * Y, math.sin(i) * Y])


def osculating(r, v, d, mu):
    R, h = np.linalg.norm(r), np.cross(r, v)
    a = 1 / (2 / R - v @ v / mu)
    ev = np.cross(v, h) / mu - r / R
    e, i, n = np.linalg.norm(ev), math.acos(h[2] / np.linalg.norm(h)), np.array([-h[1], h[0], 0.0])
    O = math.atan2(n[1], n[0])
    n = n / np.linalg.norm(n)
    m = np.cross(h / np.linalg.norm(h), n)
    w = math.atan2(ev @ m, ev @ n)
    u = math.atan2(r @ m, r @ n) - w
    E = 2 * math.atan2(math.sqrt(1 - e) * math.sin(u / 2), math.sqrt(1 + e) * math.cos(u / 2))
    return [a, e, i, O, w, E - e * math.sin(E) - math.sqrt(mu / a**3) * d]


def fit(p, d, mu, span=None):
    """The Kepler orbit nearest the positions p at the days d, started from the middle one's osculating orbit."""
    if span:
        keep = np.abs(d - 0.25) < span / 2
        p, d = p[:, keep], d[keep]
    best = None
    for k in (len(d) // 2, len(d) // 3, 2 * len(d) // 3):
        v = (p[:, k + 1] - p[:, k - 1]) / (d[k + 1] - d[k - 1])
        got = least_squares(lambda q: (kepler(q, d, mu) - p).ravel(), osculating(p[:, k], v, d[k], mu), x_scale=[1, 0.1, 0.1, 0.1, 0.1, 0.1], max_nfev=400)
        miss = np.sqrt(np.mean(np.sum((kepler(got.x, d, mu) - p) ** 2, axis=0)))
        if best is None or miss < best[1]:
            best = (got.x, miss)
    return best


tracks = {}
for q in un(json.load(open(SRC / "ssc_2026.json")))["Result"]["Data"]:
    c = q["Coordinates"][0]
    day = np.array([(datetime.fromisoformat(t).astimezone(timezone.utc) - T0).total_seconds() / 86400 for t in q["Time"]])
    tracks[q["Id"]] = (day, np.array([c["X"], c["Y"], c["Z"]]) / RE)

rows = lambda f: [r.split(",") for r in json.load(open(SRC / f))["result"].split("$$SOE")[1].split("$$EOE")[0].strip().splitlines()]
J2000 = 2451545.0 + (T0 - datetime(2000, 1, 1, 12, tzinfo=timezone.utc)).total_seconds() / 86400
moon = rows("moon.json")
moon_d, moon_p = np.array([float(r[0]) - J2000 for r in moon]), np.array([[float(v) / RE for v in r[2:5]] for r in moon]).T

near = {}
for name, key, span in [("MMS", "mms1", None), ("THEMIS A", "themisapred", 1.6), ("THEMIS D", "themisdpred", 1.6), ("THEMIS E", "themisepred", 1.6), ("Arase", "arase", 1.0),
                        ("GOES-18", "goes18", None), ("GOES-19", "goes19", None), ("SDO", "sdo", None), ("TRACERS 1", "tracers1", 0.25), ("TRACERS 2", "tracers2", 0.25)]:
    d, p = tracks[key]
    el, miss = fit(to_ecliptic(p, d), d, MU_E, span)
    near[name] = {"el": [round(float(x), 6) for x in el], "miss_RE": round(float(miss), 3)}
el, miss = fit(moon_p, moon_d, MU_E + MU_M)
near["Moon"] = {"el": [round(float(x), 6) for x in el], "miss_RE": round(float(miss), 3)}
lunar = {}
for name, key in [("ARTEMIS P1", "themisbpred"), ("ARTEMIS P2", "themiscpred")]:
    d, p = tracks[key]
    dm, pm = tracks["moon"]
    el, miss = fit(to_ecliptic(p - np.stack([np.interp(d, dm, pm[k]) for k in range(3)]), d), d, MU_M)
    lunar[name] = {"el": [round(float(x), 6) for x in el], "miss_RE": round(float(miss), 3)}
l1 = {name: [round(float(v), 1) for v in tracks[key][1][:, len(tracks[key][0]) // 2]] for name, key in [("Wind", "wind"), ("ACE", "ace"), ("IMAP", "imap"), ("SOLAR-1", "solar1")]}

helio = {}
for name, f in [("Parker SP", "parker.json"), ("Solar Orbiter", "solo.json"), ("STEREO-A", "sta.json")]:
    r = rows(f)[0]                              # JDTDB, date, EC, QR, IN, OM, W, Tp, N, MA, TA, A, AD, PR
    if name == "Solar Orbiter":
        r = next(q for q in rows(f) if float(q[0]) == 2461404.5)   # 2026-12-30
    ec, inc, om, w, n, ma, a = (float(r[i]) for i in (2, 4, 5, 6, 8, 9, 11))
    helio[name] = [round(a, 6), round(ec, 6), *(round(math.radians(v), 6) for v in (inc, om, w)), round(math.radians(ma - n * (float(r[0]) - J2000)) % (2 * math.pi), 6)]

# the fleet's figure: 11 July 2017, 22:34 UT, when MMS met the electron diffusion region in the magnetotail (Torbert et
# al. 2018). Each orbit is fitted about that moment, over at most the days the archive's files here hold.
T2017 = datetime(2017, 7, 11, 22, tzinfo=timezone.utc)
D2017 = (T2017 - T0).total_seconds() / 86400
sat = {}
for f in sorted(SRC.glob("loc*.json")):
    for q in un(json.load(open(f)))["Result"]["Data"]:
        c = q["Coordinates"][0]
        day = np.array([(datetime.fromisoformat(t).astimezone(timezone.utc) - T2017).total_seconds() / 86400 for t in q["Time"]])
        sat[q["Id"]] = (day, np.array([c["X"], c["Y"], c["Z"]]) / RE)
event = {}
for name, key, half in [("MMS", "mms1", 1.3), ("THEMIS A", "themisa", 1), ("THEMIS D", "themisd", 1), ("THEMIS E", "themise", 1), ("SDO", "sdo", 1), ("GOES-16", "goes16", 1), ("Arase", "arase", 0.4),
                        ("Cluster 1", "cluster1", 1.2), ("Cluster 2", "cluster2", 1.2), ("Cluster 3", "cluster3", 1.2), ("Cluster 4", "cluster4", 1.2), ("RBSP-A", "rbspa", 0.4), ("RBSP-B", "rbspb", 0.4), ("Geotail", "geotail", 2.5)]:
    d, p = sat[key]
    k = np.abs(d - 0.024) < half
    d, p = d[k], p[:, k]
    step = max(1, len(d) // 400)
    d, p = d[::step], p[:, ::step]
    p = to_ecliptic(p, d + D2017)
    got = None
    for j in (len(d) // 2, len(d) // 4, 3 * len(d) // 4):
        v = (p[:, j + 1] - p[:, j - 1]) / (d[j + 1] - d[j - 1])
        g = least_squares(lambda q: (kepler(q, d, MU_E) - p).ravel(), osculating(p[:, j], v, d[j], MU_E), x_scale=[1, 0.1, 0.1, 0.1, 0.1, 0.1], max_nfev=600)
        miss = float(np.sqrt(np.mean(np.sum((kepler(g.x, d, MU_E) - p) ** 2, axis=0))))
        if got is None or miss < got[1]:
            got = (g.x, miss)
    event[name] = {"el": [round(float(x), 6) for x in got[0]], "miss_RE": round(got[1], 3)}
    at = kepler(got[0], np.array([34.05 / 1440]), MU_E)[:, 0]
    here = to_ecliptic(np.array([[np.interp(34.05 / 1440, sat[key][0], sat[key][1][i])] for i in range(3)]), np.array([34.05 / 1440 + D2017]))[:, 0]
    print("   at 22:34:03", name, "off by %.3f R_E" % np.linalg.norm(at - here))

# the brightest stars, from the page's own file (GSE at 2015-10-16 13:07 UT), to the ecliptic of J2000
raw = (SITE / "assets/data/hso/stars.bin").read_bytes()
S = [struct.unpack_from("<hhhBBBB", raw, 10 * i) for i in range(len(raw) // 10)]
S.sort(key=lambda s: s[3])
lon = float(sun_longitude((datetime(2015, 10, 16, 13, 7, tzinfo=timezone.utc) - T0).total_seconds() / 86400))
stars = []
for x, y, z, mag, r, g, b in S[:460]:
    c, s = math.cos(lon), math.sin(lon)
    stars += [round((c * x - s * y) / 32767, 3), round((s * x + c * y) / 32767, 3), round(z / 32767, 3), round(mag / 25 - 2, 1)]

out = {"epoch": "2026-12-22T00:00:00Z", "about": "Kepler elements [a, e, i, node, argument of perigee, mean anomaly at the epoch], angles in radians, J2000 ecliptic. near: a in Earth radii about the Earth, fitted to NASA SSCWeb positions of 20 to 23 December 2026 (Moon: JPL Horizons). lunar: about the Moon. helio: a in AU about the Sun, JPL Horizons (Solar Orbiter's of 30 December 2026, after its flyby of Venus on 24 December). l1: GSE, Earth radii, SSCWeb. event: as near, for 11 July 2017, fitted to NASA SSCWeb positions of 10 to 14 July 2017. stars: ecliptic unit vector and visual magnitude, Yale Bright Star Catalogue. Built by tools/home_orbits.py.",
       "near": near, "lunar": lunar, "l1": l1, "helio": helio, "event": {"epoch": "2017-07-11T22:00:00Z", "near": event}, "stars": stars}
path = SITE / "assets/data/home-orbits.json"
path.write_text(json.dumps(out, separators=(",", ":")))
for g in (near, lunar, event):
    for k, v in g.items():
        print(k.ljust(12), "a %.2f e %.3f i %.1f" % (v["el"][0], v["el"][1], math.degrees(v["el"][2])), "miss", v["miss_RE"], "R_E")
print(helio, l1, path.stat().st_size, "bytes")

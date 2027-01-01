"""Writes assets/data/plates.json, the tectonic plates of the lens Earth events (js/plates.js), from the two files of github.com/fraxen/tectonicplates:

    python3 -I tools/plates.py <folder with PB2002_boundaries.json and PB2002_plates.json> assets/data/plates.json [tolerance in degrees, 0.015]

Where they come from: Bird, P. (2003), An updated digital model of plate boundaries, Geochem. Geophys. Geosyst., 4(3), 1027, doi:10.1029/2001GC000252 (the model PB2002), made into GeoJSON by
Hugo Ahlenius, Nordpil. License: Open Data Commons Attribution License 1.0 (opendatacommons.org/licenses/by/1-0). The credit to both stands in the file, on the card and in app.html.

Which side goes under. The description that came with Bird's files says: the first plate of a name is the one on the left of the line, in the direction of its points. "-" is a boundary without
subduction. "/": the plate on the right goes under the one on the left. "\\": the other way around. The teeth stand on the plate that stays above, so on the left for "/" and on the right for "\\".
This is tested here for every line, with the outlines of the plates: a little to the left of each piece the first plate has to lie, and to the right the second. Where that is not so the line has no teeth,
and the page says nothing of the plates beside it (two short ones in the Molucca Sea, whose names are not those of the plates that lie there).

What is changed
  - Lines that are in the file twice stand here once. Lines cut at 180 degrees are joined again: a longitude goes on past 180. What the outlines have along 180 degrees and at the pole is no boundary and is not here.
  - Points within the tolerance of the line between their neighbors are left out (Douglas & Peucker 1973, on the sphere). No piece becomes longer than 2 degrees. Coordinates are in hundredths of a degree.
  - Each plate has up to eight places for its name, the roomiest first: [longitude, latitude, distance to the nearest boundary], in degrees.

The file: "lines" are [first plate, second plate, the side of the teeth ("" none, "L" left, "R" right, "?" none, for the names are not proven), numbers]; the numbers are longitude and latitude in hundredths of a degree, each as the step from the
one before. "plates" are [code, name, places]. Beside the page, never loaded by it.
"""
import json, math, os, sys

DEG = math.pi / 180
folder, to = sys.argv[1], sys.argv[2]
TOL = float(sys.argv[3]) if len(sys.argv) > 3 else 0.015
LONGEST = 2.0
load = lambda f: json.load(open(os.path.join(folder, f), encoding="utf-8"))["features"]


def vec(c):
    lo, la = c[0] * DEG, c[1] * DEG
    return (math.cos(la) * math.cos(lo), math.cos(la) * math.sin(lo), math.sin(la))


def place(v):
    return (math.degrees(math.atan2(v[1], v[0])), math.degrees(math.atan2(v[2], math.hypot(v[0], v[1]))))


dot = lambda a, b: a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
cross = lambda a, b: (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
size = lambda a: math.sqrt(dot(a, a))
unit = lambda a: tuple(x / size(a) for x in a)
angle = lambda a, b: math.degrees(math.atan2(size(cross(a, b)), dot(a, b)))


def off(p, a, b):
    """How far p is from the piece of a great circle from a to b [degrees]."""
    n = cross(a, b)
    if size(n) < 1e-12:
        return angle(p, a)
    n = unit(n)
    if dot(cross(n, a), p) >= 0 and dot(cross(b, n), p) >= 0:
        return abs(math.degrees(math.asin(max(-1, min(1, dot(n, p))))))
    return min(angle(p, a), angle(p, b))


# ── the plates' outlines ──
plates, names = {}, {}
for f in load("PB2002_plates.json"):
    g, code = f["geometry"], f["properties"]["Code"]
    names[code] = f["properties"]["PlateName"]
    for polygon in [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]:
        if len(polygon) != 1:
            raise SystemExit("a plate with a hole: not expected")
        plates.setdefault(code, []).append(polygon[0])


def inside(c, ring):
    x, y, is_in = c[0], c[1], False
    for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
        if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / (y1 - y0) + x0:
            is_in = not is_in
    return is_in


holds = lambda code, c: any(inside(c, ring) for ring in plates[code])

# ── the lines ──
lines, seen = [], set()
for f in load("PB2002_boundaries.json"):
    q, pts = f["properties"], [tuple(p) for p in f["geometry"]["coordinates"]]
    name, key = q["Name"], (q["Name"], tuple(pts))
    if key in seen:
        continue
    seen.add(key)
    a, mark, b = name[:2], name[2], name[3:]
    if len(name) != 5 or mark not in "-/\\" or (a, b) != (q["PlateA"], q["PlateB"]) or (mark != "-") != (q["Type"] == "subduction"):
        raise SystemExit(f"a name that is not read: {name}")
    lines.append({"a": a, "b": b, "side": {"-": "", "/": "L", "\\": "R"}[mark], "pts": pts})


def proven(l):
    """Whether the plates lie beside the line as its name says: the first on the left, the second on the right. Looked at 2 km from the line, where a sharp bend can be in the way: 98 of 100 km have to be so."""
    whole = fits = 0
    for p, q in zip(l["pts"], l["pts"][1:]):
        A, B = vec(p), vec(q)
        d = angle(A, B)
        if d < 1e-6:
            continue
        whole += d
        m = unit(tuple(x + y for x, y in zip(A, B)))
        left, e = unit(cross(m, tuple(y - x for x, y in zip(A, B)))), min(0.02, d / 4) * DEG
        if not holds(l["a"], place(tuple(x + e * y for x, y in zip(m, left)))) or not holds(l["b"], place(tuple(x - e * y for x, y in zip(m, left)))):
            continue
        fits += d
    return fits >= 0.98 * whole


bare = []
for l in lines:
    if not proven(l):
        bare.append(f'{l["a"]}{ {"": "-", "L": "/", "R": chr(92)}[l["side"]] }{l["b"]}')
        l["side"] = "?"

# joined: those cut at 180 degrees, and those of the same two plates and the same side that go on from one another
same = lambda p, q: abs(p[1] - q[1]) < 1e-9 and abs((p[0] - q[0] + 180) % 360 - 180) < 1e-9
i = 0
while i < len(lines):
    l = lines[i]
    for j, m in enumerate(lines):
        if j != i and (m["a"], m["b"], m["side"]) == (l["a"], l["b"], l["side"]) and same(l["pts"][-1], m["pts"][0]) and not same(l["pts"][0], m["pts"][-1]):
            l["pts"] = l["pts"] + m["pts"][1:]
            lines.pop(j)
            i = -1                                            # (the places in the list have changed: from the start)
            break
    i += 1
ends180 = [l for l in lines if 180 in (abs(l["pts"][0][0]), abs(l["pts"][-1][0]))]
if ends180:
    raise SystemExit(f"{len(ends180)} lines still end at 180 degrees")


def thin(pts):
    """Without the points that change nothing, and no piece longer than LONGEST."""
    v, keep, todo = [vec(p) for p in pts], {0, len(pts) - 1}, [(0, len(pts) - 1)]
    while todo:
        i, j = todo.pop()
        if j - i < 2:
            continue
        far, at = max((off(v[k], v[i], v[j]), k) for k in range(i + 1, j))
        if far <= TOL and angle(v[i], v[j]) > LONGEST:
            at = min(range(i + 1, j), key=lambda k: abs(angle(v[i], v[k]) - angle(v[k], v[j])))
        elif far <= TOL:
            continue
        keep.add(at)
        todo += [(i, at), (at, j)]
    return [pts[k] for k in sorted(keep)]


out, before, after = [], sum(len(l["pts"]) for l in lines), 0
for l in lines:
    whole = []
    for p in thin(l["pts"]):
        x, y = round(p[0] * 100), round(p[1] * 100)
        if whole:
            x += 36000 * round((whole[-1][0] - x) / 36000)    # (on past 180 degrees)
            if (x, y) == whole[-1]:
                continue
        whole.append((x, y))
    if len(whole) < 2:
        raise SystemExit("a line became a point")
    after += len(whole)
    steps, was = [], (0, 0)
    for p in whole:
        steps += [p[0] - was[0], p[1] - was[1]]
        was = p
    out.append([l["a"], l["b"], l["side"], steps])

# ── places for the names ──
def places(code):
    edge = []
    for ring in plates[code]:
        for p, q in zip(ring, ring[1:]):
            if (abs(p[0]) == 180 and abs(q[0]) == 180) or (abs(p[1]) == 90 and abs(q[1]) == 90) or (abs(p[1]) == 90 or abs(q[1]) == 90):
                continue                                      # (the cut at 180 degrees and the pole: no boundaries)
            edge.append((vec(p), vec(q)))
    near = lambda v: min(off(v, a, b) for a, b in edge)
    rough = [a for a, _ in edge]
    lats = [p[1] for ring in plates[code] for p in ring]
    lo, hi = min(lats), max(lats)
    step = max(0.05, min(2.0, (hi - lo) / 36))
    grid, la = [], lo + step / 2
    while la < hi:
        w = max(0.02, math.cos(la * DEG))
        lons = [p[0] for ring in plates[code] for p in ring]
        x = min(lons) + step / 2
        while x < max(lons):
            if holds(code, (x, la)):
                v = vec((x, la))
                grid.append([min(angle(v, a) for a in rough), v])
            x += step / w
        la += step
    grid.sort(key=lambda g: -g[0])
    most, found = near(grid[0][1]), []
    apart = 26.0
    while grid and len(found) < 8:
        # the roomiest first; then those that are far from the ones there are, and roomy
        best = max(grid, key=lambda g: g[0] if not found else math.sqrt(g[0]) * min(1.6, min(angle(g[1], f[1]) for f in found) / apart))
        if found and (min(angle(best[1], f[1]) for f in found) < apart or near(best[1]) < 0.33 * most or near(best[1]) < 5):
            grid.remove(best)
            if not any(min(angle(g[1], f[1]) for f in found) >= apart and g[0] >= 0.33 * most for g in grid):
                break
            continue
        found.append((near(best[1]), best[1]))
        grid.remove(best)
    res = []
    for d, v in found:
        x, y = place(v)
        res.append([round(x, 1 if d > 1 else 2), round(y, 1 if d > 1 else 2), round(d, 1 if d > 1 else 2)])
        if not holds(code, res[-1][:2]):
            raise SystemExit(f"a place for {code} outside its plate")
    return res


labels = [[code, names[code], places(code)] for code in names]
data = {
    "what": "Tectonic plates and their boundaries: the model PB2002 of 2003, for a globe. Made smaller by tools/plates.py.",
    "from": "Bird, P. (2003), An updated digital model of plate boundaries, Geochem. Geophys. Geosyst., 4(3), 1027, doi:10.1029/2001GC000252. GeoJSON by Hugo Ahlenius, Nordpil: github.com/fraxen/tectonicplates",
    "license": "Open Data Commons Attribution License 1.0, opendatacommons.org/licenses/by/1-0",
}
with open(to, "w", encoding="utf-8") as f:
    head = json.dumps(data, ensure_ascii=False, indent=1)[:-2]
    row = lambda r: json.dumps(r, ensure_ascii=False, separators=(",", ":"))
    f.write(head + ',\n "plates": [\n' + ",\n".join(map(row, labels)) + '\n ],\n "lines": [\n' + ",\n".join(map(row, out)) + "\n ]\n}\n")
toothed = sum(1 for l in out if l[2] in ("L", "R"))
print(f"{len(out)} lines, {toothed} with teeth, {after} points of {before}, {len(labels)} plates, {os.path.getsize(to)} bytes; names not proven: {', '.join(bare) or 'none'}")

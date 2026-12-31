/* Writes assets/data/coastline.bin, the coastline over the wind's colors on the LEO view (js/weather-gl.js), from the one in the Mac app:
 *
 *   node tools/coastline.js <…/CoastlineNE50m.dataset/coastline_ne50m.bin> assets/data/coastline.bin [tolerance in degrees, 0.03]
 *
 * That is Natural Earth's 1:50m coastline (naturalearthdata.com, public domain), 1,429 lines of 60,392 points in hundredths of a degree. Points that lie within the
 * tolerance of the line between their neighbors are left out (Douglas & Peucker 1973): 0.03° is 3 km, a pixel where the globe has a radius of 2,000. So are islands
 * less than 0.12° across.
 * The file: "NEC2", then for each line its number of points and the points, longitude and latitude in hundredths of a degree, each as the step from the one before (the first
 * from 0, 0). All are whole numbers in seven-bit groups, the lowest first, the steps with their sign in the lowest bit. Beside the page, never loaded by it.
 */
"use strict";
const fs = require("fs"), [, , from, to, tol = "0.03"] = process.argv, b = fs.readFileSync(from), DEG = Math.PI / 180;
if (b.toString("latin1", 0, 4) !== "NEC1") throw new Error("not the app's coastline");
const n = b.readUInt32LE(4), counts = Array.from({ length: n }, (_, i) => b.readUInt16LE(8 + 2 * i)); let p = 8 + 2 * n;
const lines = counts.map(c => Array.from({ length: c }, () => { const q = [b.readInt16LE(p), b.readInt16LE(p + 2)]; p += 4; return q; }));
function thin(l, t) {
  const keep = new Uint8Array(l.length), k = Math.cos(l[0][1] / 100 * DEG) || 1e-3, todo = [[0, l.length - 1]]; keep[0] = keep[l.length - 1] = 1;
  while (todo.length) {
    const [i, j] = todo.pop(), [x0, y0] = l[i], dx = (l[j][0] - x0) * k, dy = l[j][1] - y0, d = Math.hypot(dx, dy); let far = -1, at = 0;
    for (let q = i + 1; q < j; q++) { const x = (l[q][0] - x0) * k, y = l[q][1] - y0, u = d ? Math.max(0, Math.min(1, (x * dx + y * dy) / (d * d))) : 0, e = Math.hypot(x - u * dx, y - u * dy); if (e > far) { far = e; at = q; } }
    if (far > t * 100) { keep[at] = 1; todo.push([i, at], [at, j]); }
  }
  return l.filter((_, i) => keep[i]);
}
const wide = (l) => { const x = l.map(q => q[0]), y = l.map(q => q[1]); return Math.max((Math.max(...x) - Math.min(...x)) * Math.cos(y[0] / 100 * DEG), Math.max(...y) - Math.min(...y)) / 100; };
const kept = lines.filter(l => wide(l) >= 0.12).map(l => thin(l, +tol)).filter(l => l.length > 1), out = [...Buffer.from("NEC2")];
const put = (v) => { while (v > 127) { out.push((v & 127) | 128); v = Math.floor(v / 128); } out.push(v); }, step = (v) => put(v < 0 ? -2 * v - 1 : 2 * v);
for (const l of kept) { put(l.length); let x = 0, y = 0; for (const [a, c] of l) { step(a - x); step(c - y); x = a; y = c; } }
fs.writeFileSync(to, Buffer.from(out));
console.log(`${kept.length} lines, ${kept.reduce((s, l) => s + l.length, 0)} points, ${out.length} bytes, ${require("zlib").gzipSync(Buffer.from(out)).length} compressed`);

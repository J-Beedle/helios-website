/* The strip of planets on the Worlds page: every place on its scale worked out again; and the color of Mars's pileup boundary.
 * node tools/planets_check.js
 *   - each body's and each tick's --at is its distance's place on a logarithmic scale from 0.3 to 200 AU, in percent;
 *   - the distances are the mean distances from the Sun (JPL's approximate elements, J2000, semi-major axes);
 *   - the heliopause stands at Voyager 1's crossing, as js/heliosphere.js has it;
 *   - each distance read out by a screen reader is the one drawn, and each link has its target on the page;
 *   - Mars's magnetic pileup boundary is orange in the picture at the top (looked at in Chrome, if there is one) as in the figure below. */
"use strict";
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, ".."), html = fs.readFileSync(path.join(root, "worlds.html"), "utf8");
const strip = html.slice(html.indexOf('id="distances"'), html.indexOf("</section>", html.indexOf('id="distances"')));
let bad = 0, n = 0;
const ok = (what, pass) => { n++; if (!pass) { bad++; console.log("FAIL", what); } };
const at = (au) => 100 * (Math.log10(au) - Math.log10(0.3)) / (Math.log10(200) - Math.log10(0.3));
const crossing = Number((fs.readFileSync(path.join(root, "js/heliosphere.js"), "utf8").match(/121\.6\d*/) || [])[0]);
const MEAN = { Mercury: 0.38709893, Venus: 0.72333199, "The Moon": 1.00000011, Mars: 1.52366231, Jupiter: 5.20336301, Saturn: 9.53707032, Uranus: 19.19126393, Neptune: 30.06896348, "Interstellar view": crossing };
const items = [...strip.matchAll(/<li[^>]*data-au="([\d.]+)"[^>]*--at:([\d.]+)[^>]*>(.*?)<\/li>/g)];
ok("nine places", items.length === 9);
for (const [, au, place, inner] of items) {
  const name = inner.match(/<b>(.*?)<\/b>/)[1], said = Number(inner.match(/([\d.]+) AU/)[1]);
  ok(`${name}: ${au} AU is its mean distance`, Math.abs(au / MEAN[name] - 1) < 2e-3);
  ok(`${name}: drawn at ${place}%`, Math.abs(place - at(+au)) < 0.006);
  ok(`${name}: read out as ${said} AU`, said === +au);
  const href = (inner.match(/href="([^"]+)"/) || [])[1];
  if (href && href[0] === "#") ok(`${name}: ${href} is on the page`, html.includes(`id="${href.slice(1)}"`));
}
const ticks = [...strip.matchAll(/<i(?: class="[lm]")? style="--at:([\d.]+)">([\d.]*)<\/i>/g)], want = [];
for (let d = -1; d <= 2; d++) for (let m = 1; m <= 9; m++) { const v = +(m * 10 ** d).toPrecision(3); if (v >= 0.3 && v <= 200) want.push(v); }
ok("a tick for every step", ticks.length === want.length);
ticks.forEach(([, place, label], i) => { ok(`tick ${want[i]}`, Math.abs(place - at(want[i])) < 0.006); if (label) ok(`number ${label}`, +label === want[i]); });
// the picture at the top: the boundary's color where it crosses three columns of the picture on the night side, against the figure's own (fainter down the tail)
const [R0, G0, B0] = fs.readFileSync(path.join(root, "js/gfx/worlds.js"), "utf8").match(/b\.own \? "rgba\([^"]*" : "rgba\((\d+),(\d+),(\d+)/).slice(1).map(Number);
ok("the caption says that the boundary is orange", /pileup boundary in orange/.test(html.match(/<p class="caption">(.*?)<\/p>/)[1]) && /Solid orange:[^.]*Mars \(the magnetic pileup boundary\)/.test(html));
require("./page.js").run({ mars: async (open) => {
  const P = await open("worlds.html?gfx=new", { answer: () => null });
  const C = await P.js(`const im = document.querySelector("img.mars-hero"); await im.decode(); const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight; const x = c.getContext("2d"); x.drawImage(im, 0, 0);
    return [2100, 2300, 2500].map(u => { const d = x.getImageData(u, 540, 1, 160).data; let best = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > best[0] + best[1] + best[2]) best = [d[i], d[i + 1], d[i + 2]]; return best; });`);
  for (const [r, g, b] of C) ok(`the boundary at the top is orange: ${[r, g, b]}, the figure's ${[R0, G0, B0]}`, r > g && g > b && b / r < 0.7 && Math.abs(g / r - G0 / R0) < 0.12);
  await P.close();
} }, (name, e) => ok(`${name}: ${e.message}`, false)).then(() => {
  console.log(bad ? `${bad} of ${n} failed` : `planets: ${n} checks passed`);
  process.exit(bad ? 1 : 0);
});

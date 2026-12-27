/* The heavy pieces of the present's opening (app.html?t=now), each in a frame of its own: the page itself in headless Chrome (tools/page.js), every other
 * host refused. It counts frames, not milliseconds, so a busy computer does not fail it. (Until 2026-12-24 they fell into one frame of 0.15 s, and
 * the cameras' tables, made two or three at once as the pictures came in, into others.) How much each takes: 20 to 40 ms on a 2024 laptop, a camera's table 75.
 *
 *   node tools/frames_page_check.js         (without Chrome it says so and passes; $CHROME names another one)
 */
"use strict";
const { run } = require("./page.js");
let passes = 0, fails = 0;
function ok(cond, what) { if (cond) passes++; else { fails++; console.log(`  FAIL ${what}`); } }
// in the page, before its scripts: which frame each piece ran in
const HOOK = `(() => { window.__frame = 0; window.__ran = {}; const count = () => { __frame++; requestAnimationFrame(count); }; requestAnimationFrame(count);
  const note = (n, f) => Object.assign(function (...a) { (__ran[n] = __ran[n] || []).push(__frame); return f.apply(this, a); }, f);
  const on = (w, name, n) => { let V; Object.defineProperty(window, w, { configurable: true, get: () => V, set(v) { V = name ? Object.assign(v, { [name]: note(n, v[name]) }) : note(n, v); } }); };
  on("HSOView", "", "view"); on("LeoSkyGL", "create", "sky's renderer"); on("AURORA_NOW", "field", "oval"); on("SkyMosaic", "lookup", "table");
})();`;
const CHECKS = {
  async "the opening's heavy pieces, a frame each"(open) {
    const P = await open("app.html?t=now", { answer: () => null, hook: HOOK, w: 1440, h: 900 });
    ok(await P.until("return __ran.view && __ran.oval && __ran[\"sky's renderer\"]"), `the view, the oval and the sky's renderer are all made: ${JSON.stringify(await P.js("return __ran"))}`);
    const R = await P.js("return __ran"), first = [R.view, R.oval, R["sky's renderer"]].map(x => x && x[0]);
    ok(new Set(first).size === 3, `the view, the oval and the sky's renderer begin in frames of their own: ${first}`);
    // a camera's table: a worker makes it, under the page's own security policy, and it is what this thread would make
    const T = await P.js(`const D = LeoSkyData, S = SkyMosaic, at = Date.UTC(2023, 2, 24, 12), had = (__ran.table || []).length, l = await Promise.all([["themis", "atha"], ["trexRGB", "atha"], ["rego", "gill"]].map(([n, c]) => D.lookupFor(n, c, at))), here = (__ran.table || []).length - had;
      const same = []; for (const [k, [n, c]] of [["themis", "atha"], ["trexRGB", "atha"], ["rego", "gill"]].entries()) { const [, , file, meta] = await D.installation(n, c, at), buf = await (await fetch("assets/data/live/skymaps2/" + n + "/" + file)).arrayBuffer(), m = S.lookup(S.decodeSkymap(buf, meta), { site: c, file, minElevationDeg: S.minElevationDeg(n) });
        same.push(!!l[k] && m.uv.length === l[k].uv.length && m.uv.every((v, i) => v === l[k].uv[i]) && m.frameElevation.every((v, i) => v === l[k].frameElevation[i]) && l[k].id === n + "/" + m.id && m.gammaMax === l[k].gammaMax); } return { here, same };`);
    ok(T.here === 0, `three cameras' tables, none of them made on the page's thread: ${T.here}`); ok(T.same.every(Boolean), `and they are to the byte what it would make: ${T.same}`);
    // the maps' pixels, decoded beside the page, are an <img>'s; and one whose request fails is asked for again
    const M = await P.js(`const img = (src) => new Promise((ok, no) => { const im = new Image(); im.onload = () => { const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, 0, 0); ok(g.getImageData(0, 0, im.width, im.height).data); }; im.onerror = no; im.src = src; });
      const eq = async (src, o) => { const a = (await StageWait.pixels(src, o)).d, b = await img(src); return a.length === b.length && a.every((v, i) => v === b[i]); }, get = fetch; let asked = 0;
      const same = [await eq("assets/img/earth-equirect.jpg"), await eq("assets/img/earth-equirect-4k.jpg"), await eq("assets/img/earth-lights.jpg", { gray: true })]; window.fetch = (...a) => { if (/moon-equirect.*own/.test(a[0])) { asked++; return Promise.reject(new TypeError("Failed to fetch")); } return get(...a); };
      same.push(await eq("assets/img/moon-equirect.jpg?own")); window.fetch = get; return { same, asked };`);
    ok(M.same.every(Boolean) && M.asked === 1, `the Earth's maps, and the Moon's at the second request, are an <img>'s to the byte: ${JSON.stringify(M)}`);
    ok(!P.errors.length, `no error in the page: ${P.errors}`); await P.close();
  },
};
run(CHECKS, (name, e) => ok(false, `${name}: ${e.message}`)).then((seen) => {
  console.log(`${seen ? Object.keys(CHECKS).join("\n") : ""}\n\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
}).catch((e) => { console.log("  FAIL", e); process.exit(1); });

// node tools/frames_check.js — the computed J2000 → GSE frames (js/hso-live.js framesAt) and the test that decides
// which way a frame quaternion is read (transposed): every 6 hours from 2015 to 2030, the Sun lands on +X and the
// ecliptic pole on +Z. The Sun-only test this replaced read the frame backward within about a day of each equinox.
// The functions are cut from js/hso-live.js, so the check runs the page's own code.
const fs = require("fs"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "../js/hso-live.js"), "utf8"), DEG = Math.PI / 180;
const fn = (head) => { const a = src.indexOf(head); if (a < 0) throw new Error(`not found: ${head}`); return src.slice(a, src.indexOf("\n  }\n", a) + 5); };
const line = (head) => { const a = src.indexOf(head); if (a < 0) throw new Error(`not found: ${head}`); return src.slice(a, src.indexOf("\n", a) + 1); };
const code = [fn("  function rot(x, y, z, w)"), line("  const mul = (A, B)"), line("  const T_ = (A)"), line("  const app = (M, v)"),
  fn("  function sunJ2000(ms)"), fn("  function transposed(M, ms)"), fn("  function j2000ToGSEApprox(ms)"), line("  const R3 = (a)"),
  line("  const R2 = (a)"), fn("  function framesAt(ms)"), fn("  function quatOf(M)")].join("") + "\nreturn { framesAt, quatOf, rot, app, T_, transposed };";
const f = new Function("DEG", "dipoleGEO", code)(DEG, () => [0.05, -0.15, 0.98]);   // the dipole does not enter GSE
const eps0 = 23.43928 * DEG, pole = [0, -Math.sin(eps0), Math.cos(eps0)];
let pass = 0, fail = 0, worst = 1;
const sunTrue = (ms) => { const d = (ms - Date.UTC(2000, 0, 1, 12)) / 864e5, g = (357.529 + 0.98560028 * d) * DEG, L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * DEG, e = (23.439 - 0.00000036 * d) * DEG; return [Math.cos(L), Math.cos(e) * Math.sin(L), Math.sin(e) * Math.sin(L)]; };
for (let ms = Date.UTC(2015, 0, 1); ms < Date.UTC(2030, 0, 1); ms += 6 * 3600e3) {
  const M = f.rot(...f.quatOf(f.framesAt(ms).gse));
  for (const [label, A] of [["as built", M], ["transposed", f.T_(M)]]) {   // a quaternion's matrix may come either way
    const J2G = f.transposed(A, ms) ? f.T_(A) : A, z = f.app(J2G, pole)[2], x = f.app(J2G, sunTrue(ms))[0];
    worst = Math.min(worst, z);
    if (z > 0.9999 && x > 0.9999) pass++; else { fail++; if (fail <= 5) console.log(`FAIL ${new Date(ms).toISOString()} (${label}): pole z ${z.toFixed(4)}, Sun x ${x.toFixed(4)}`); }
  }
}
console.log(`frames: lowest pole z ${worst.toFixed(6)}`);
console.log(`${pass} checks passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;

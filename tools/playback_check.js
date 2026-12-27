/* The two time bars of js/hso.js never run back: a frame's time can be from before the click on Play, or before the last
 * frame's. The play loops are taken from the source and run on a clock of their own. Run: node tools/playback_check.js */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "../js/hso.js"), "utf8");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL " + m); } };
const loops = [...src.matchAll(/const step = \(now\) => \{[\s\S]*?\n      \};/g)].map(m => m[0]).filter(s => /speed \* \(now - last\)/.test(s));
ok(loops.length === 2, `both play loops are found (${loops.length})`);
for (const [k, code] of loops.entries()) for (const speed of [60, 600]) {
  const name = `${k ? "the docked" : "the main"} bar at ${speed}×`, seen = [], queue = [], me = {};
  const ctx = { Math, queue, me, playing: me, speed, last: 100, t: 5000, ev: { span: [0, 1e6] }, bar: [0, 1e6], stop() { ctx.playing = null; }, half: () => 0,
                app: { a: 5000, b: 5000 }, setTime: (t) => seen.push(t), moveTo: (c) => { ctx.app.a = ctx.app.b = c; seen.push(c); }, requestAnimationFrame: (f) => queue.push(f) };
  vm.createContext(ctx);
  vm.runInContext(`${code.replace("const step", "var step")}; requestAnimationFrame(step);`, ctx);
  const frame = (now) => { const f = queue.shift(); ok(!!f, `${name}: a frame is asked for`); if (f) f(now); };
  frame(92); ok(!seen.length, `${name}: a frame from before the click moves nothing`);
  frame(100); ok(!seen.length, `${name}: nor one at the click`);
  frame(116); ok(Math.abs(seen[seen.length - 1] - (5000 + speed * 0.016)) < 1e-9, `${name}: the first frame after it counts from the click`);
  const at = seen[seen.length - 1];
  frame(110); ok(seen[seen.length - 1] === at, `${name}: an older frame is passed over`);
  frame(132); ok(Math.abs(seen[seen.length - 1] - (5000 + speed * 0.032)) < 1e-9, `${name}: and no time is lost by it`);
  ok(seen.every((x, i) => !i || x >= seen[i - 1]), `${name}: never back`);
  frame(1e9); ok(ctx.playing === null, `${name}: it stops at the end`);
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

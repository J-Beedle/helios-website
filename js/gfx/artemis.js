/* Artemis II, flown on the page, second generation: the same flight, positions, boundaries and photographs as
 * js/artemis.js (JPL Horizons, target −1024, in GSE; Shue et al. 1998 and Jelínek et al. 2012 for a typical solar
 * wind), seen at a slant so that the depth the positions have can be seen. What is new:
 *
 * - The Moon's positions are Horizons's own, as in the first figure since December 2026 (tools/artemis_check.js).
 * - The camera stands north of the ecliptic on the dusk side, the Sun still to the left, with a little perspective.
 *   Rings 20 and 40 R_E from the Earth mark the ecliptic, and a thin line drops from Orion and the Moon to it.
 * - The path is a cubic through Horizons's points (their own spacing makes corners near the Earth).
 * - The Earth and the Moon are drawn from their maps, lit from the Sun, the Moon with its near side to the Earth.
 * - The flyby is over in a few pixels at the flight's scale, so a circle shows it magnified: the Moon to scale, and
 *   Orion's path relative to it.
 *
 * window.HXArtemis holds the parts with no page in them, for tools/artemis_check.js.
 */
(function () {
  "use strict";
  const { TAU, DEG, clamp } = window.HX, $ = (s) => document.querySelector(s);
  const RE_KM = 6371.2, MOON_KM = 1737.4;
  const ABERR = Math.atan(29.78 / 400);                    // the solar wind's aberration from Earth's orbital motion
  const SHOW = 8;                                          // a photo shows for this many hours either side of its time
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const ELEV = 47 * DEG, FAR = 230;                        // the camera: its height over the ecliptic, its distance [R_E]
  const VIEW = { right: [-1, 0, 0], down: [0, Math.sin(ELEV), -Math.cos(ELEV)], toward: [0, Math.cos(ELEV), Math.sin(ELEV)] };
  const LOOK = [-14, -24, -2];                             // what it looks at
  const CLOSE = 13000 / RE_KM;                             // the magnified circle's half-width at the Moon [R_E]
  const ORION = [255, 92, 77];

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
  const box = (el) => [el.offsetLeft, el.offsetTop, el.offsetLeft + el.offsetWidth, el.offsetTop + el.offsetHeight];
  const meets = (r, s) => r[0] < s[2] && r[2] > s[0] && r[1] < s[3] && r[3] > s[1];
  const pad = (r, m) => [r[0] - m, r[1] - m, r[2] + m, r[3] + m];

  /** Earth's rotation axis and prime meridian in GSE at time ms (as in js/artemis.js). */
  function earthAxes(ms) {
    const d = (ms - Date.UTC(2000, 0, 1, 12)) / 864e5;
    const g = (357.529 + 0.98560028 * d) * DEG, q = 280.459 + 0.98564736 * d;
    const lam = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG, eps = (23.439 - 3.6e-7 * d) * DEG;
    const gmst = ((280.46061837 + 360.98564736629 * d) % 360) * DEG;
    const ecl = ([x, y, z]) => [x, y * Math.cos(eps) + z * Math.sin(eps), -y * Math.sin(eps) + z * Math.cos(eps)];
    const gse = ([x, y, z]) => [x * Math.cos(lam) + y * Math.sin(lam), -x * Math.sin(lam) + y * Math.cos(lam), z];
    return { axis: gse(ecl([0, 0, 1])), prime: gse(ecl([Math.cos(gmst), Math.sin(gmst), 0])) };
  }

  /** A track (positions p at hours t) as a cubic through its points: at(h) → [x, y, z], and `line`: samples with
   *  their hours, `per` to a step. At the given hours it returns the given positions. */
  function track(t, p, per = 6) {
    const n = t.length, v = p.map((q, i) => {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), h0 = t[i] - t[a], h1 = t[b] - t[i];
      return [0, 1, 2].map(c => { const s0 = h0 ? (q[c] - p[a][c]) / h0 : 0, s1 = h1 ? (p[b][c] - q[c]) / h1 : 0; return !h0 ? s1 : !h1 ? s0 : (s0 * h1 + s1 * h0) / (h0 + h1); });
    });
    const seg = (i, h) => { const H = t[i + 1] - t[i], u = clamp((h - t[i]) / H, 0, 1), u2 = u * u, u3 = u2 * u; return [0, 1, 2].map(c => (2 * u3 - 3 * u2 + 1) * p[i][c] + (u3 - 2 * u2 + u) * H * v[i][c] + (3 * u2 - 2 * u3) * p[i + 1][c] + (u3 - u2) * H * v[i + 1][c]); };
    const at = (h) => { let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= h) lo = m; else hi = m; } return seg(lo, h); };
    const line = []; for (let i = 0; i < n - 1; i++) for (let q = 0; q < per; q++) { const h = t[i] + (t[i + 1] - t[i]) * q / per; line.push({ h, p: seg(i, h) }); }
    line.push({ h: t[n - 1], p: p[n - 1] });
    return { at, line };
  }

  /** The lit part of the Moon's disc seen from the Earth, 0 to 1 (the Sun 1 au along +x). */
  const litFromEarth = (moon) => { const s = unit(sub([23455, 0, 0], moon)), e = unit([-moon[0], -moon[1], -moon[2]]); return (1 + dot(s, e)) / 2; };
  /** The Moon's axis and prime meridian: the near side to the Earth, its axis along the ecliptic's (1.5° off in truth). */
  const moonAxes = (moon) => { const e = unit([-moon[0], -moon[1], -moon[2]]), east = unit(cross([0, 0, 1], e)); return { axis: cross(e, east), prime: e }; };

  /** The projection before scaling: [x, y, s] with s the size a unit length has there. */
  function project(p) { const r = sub(p, LOOK), s = FAR / (FAR - dot(r, VIEW.toward)); return [dot(r, VIEW.right) * s, dot(r, VIEW.down) * s, s]; }

  async function start() {
    const canvas = $("#fig-artemis");
    if (!canvas) return;
    canvas.setAttribute("aria-label", "Orion's path from Earth around the Moon and back, seen from north of the ecliptic, the Sun to the left, with the flyby magnified in a circle");
    const B = window.HXB, C = window.FK.C, rgba = window.FK.rgba, say = B.say, M = window.HX.M;
    const [D, photos, earthTex, moonTex] = await Promise.all([
      fetch("assets/data/artemis2.json?v=4").then(r => r.json()),
      fetch("assets/data/artemis2-photos.json").then(r => r.json()),
      B.load("assets/img/earth-small.jpg"), B.load("assets/img/moon-equirect.jpg"),
    ]);
    const t0 = Date.parse(D.start), n = D.t.length, tEnd = D.t[n - 1];
    const orion = track(D.t, D.orion), moon = track(D.t, D.moonPos, 2);
    const events = D.events.map(e => ({ ...e, h: (Date.parse(e.utc) - t0) / 3.6e6 })).filter(e => e.h >= 0 && e.h <= tEnd);
    const fly = events.find(e => e.id === "flyby");
    photos.forEach(p => { p.h = (Date.parse(p.utc) - t0) / 3.6e6; new Image().src = p.img; });
    const scrub = $("#in-time"), playBtn = $("#btn-play"), card = $("#photo-card");
    const copy = canvas.closest("section").querySelector(".copy"), bar = $(".player-bar");
    const [tDay, , tClock] = $("#art-time").children;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const HOLD = 2.4, FADE = 0.7;                             // seconds: the finished path stays, then the next round comes in out of it
    let ended = 0, came = FADE;
    let hours = 0, playing = !still, shown = null, L = null, layKey = "", seen = true;
    const globes = { earth: { cv: document.createElement("canvas"), key: "" }, moon: { cv: document.createElement("canvas"), key: "" }, near: { cv: document.createElement("canvas"), key: "" } };

    // the magnetosphere for a typical solar wind (2 nPa, Bz = 0), turned by the aberration
    const sh = M.shue(2, 0), bw = M.jelinek(2), turn = ([x, y, z = 0]) => [x * Math.cos(ABERR) + y * Math.sin(ABERR), -x * Math.sin(ABERR) + y * Math.cos(ABERR), z];
    const mpAt = (th) => { const r = M.shueR(th, sh.r0, sh.alpha); return [r * Math.cos(th), r * Math.sin(th)]; };
    const bsAt = (x, s) => [x, s * Math.sqrt(4 * bw.R * (bw.R - x)) / 1.17];
    const mp = [], bs = [];
    for (let k = -300; k <= 300; k++) mp.push(turn(mpAt(2.9 * k / 300)));
    for (let k = -300; k <= 300; k++) bs.push(turn(bsAt(bw.R - (Math.abs(k) / 300) ** 2 * 150, Math.sign(k) || 1)));
    // Orion about the Moon, for the magnified circle
    const near = orion.line.filter(q => Math.abs(q.h - fly.h) < 26).map(q => ({ h: q.h, d: sub(q.p, moon.at(q.h)) }));

    /** Where everything goes at this size: the scale and center, the paths on the screen, the magnified circle and
     *  the names that do not move. */
    function layout(ctx, w, h) {
      const wide = w > 900, words = box(copy), strip = box(card), barBox = box(bar), barTop = barBox[1];
      // the photo card sits in the words' column on wide screens and at tablet widths; on a phone it is a strip below
      const cardInWords = strip[3] - strip[1] < 1 || (strip[1] >= words[1] - 4 && strip[3] <= words[3] + 4);
      const lines = [...copy.children].filter(e => e !== card).map(box).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
      const key = [w, h, ...words, ...lines, barTop, strip[0], strip[2], strip[3] - strip[1]].map(Math.round).join();
      if (key === layKey) return;
      layKey = key;
      const U = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
      for (const q of orion.line.concat(moon.line)) { const s = project(q.p); U.x0 = Math.min(U.x0, s[0]); U.x1 = Math.max(U.x1, s[0]); U.y0 = Math.min(U.y0, s[1]); U.y1 = Math.max(U.y1, s[1]); }
      const fit = (l, t, r, b) => ({ l, t, r, b, k: Math.min((r - l) / (U.x1 - U.x0), (b - t) / (U.y1 - U.y0)) });
      let F;
      if (wide) F = fit(Math.max(w * 0.44, words[2] + 24), 118, w - 48, h - 136);
      else if (!cardInWords) F = fit(24, lines[3] + 28, w - 24, strip[1] - 32);
      else {
        const under = fit(24, words[3] + 28, w - 56, barTop - 30), beside = fit(strip[2] + 24, lines[3] + 20, w - 56, barTop - 30);   // room for the Moon's name
        F = under.k >= beside.k ? under : beside;
      }
      if (F.k < 0.05) F = fit(24, h * 0.3, w - 24, Math.max(h * 0.55, barTop - 24));
      const k = Math.max(0.05, F.k), ox = F.l + ((F.r - F.l) - (U.x1 - U.x0) * k) / 2 - U.x0 * k, oy = F.t + ((F.b - F.t) - (U.y1 - U.y0) * k) / 2 - U.y0 * k;
      const P = (p) => { const s = project(p); return [ox + s[0] * k, oy + s[1] * k, s[2] * k]; };
      const flat = (a) => { const o = new Float32Array(2 * a.length); a.forEach((p, i) => { const s = P(p); o[2 * i] = s[0]; o[2 * i + 1] = s[1]; }); return o; };
      L = { w, h, wide, k, P, words, lines, card: strip, bar: barBox, left: F.l, orion: flat(orion.line.map(q => q.p)), moon: flat(moon.line.map(q => q.p)), mp: flat(mp), bs: flat(bs) };
      L.rings = [20, 40].map(R => ({ R, p: flat(Array.from({ length: 121 }, (_, i) => [R * Math.cos(i / 120 * TAU), R * Math.sin(i / 120 * TAU), 0])) }));
      const e = P([0, 0, 0]); L.ex = e[0]; L.ey = e[1]; L.eR = Math.max(4.5, e[2]);
      L.taken = [pad(lines, 12), [0, barTop - 10, w, h]];
      if (wide) L.taken.push([words[0] - 8, lines[3], words[0] + 312, barTop]);              // where the photo card comes and goes
      if (!wide) L.taken.push(strip[2] > w - 40 ? [0, strip[1] - 4, w, h] : pad(strip, 8));   // a phone's strip, or the card
      L.lens = placeLens(); L.labels = placeLabels(ctx);
      L.stars = document.createElement("canvas"); L.stars.width = Math.round(w * 2); L.stars.height = Math.round(h * 2);
      const sx = L.stars.getContext("2d"); sx.scale(2, 2); window.FK.stars(sx, w, h, 260, 99);
    }
    const gap = (r, f) => { let d = 1e9; for (let i = 0; i < f.length; i += 2) { const dx = Math.max(r[0] - f[i], 0, f[i] - r[2]), dy = Math.max(r[1] - f[i + 1], 0, f[i + 1] - r[3]); if (dx < d && dy < d) d = Math.min(d, Math.hypot(dx, dy)); } return d; };

    /** The magnified circle: the largest that is clear of Orion's path, the Moon's and the Earth, near the flyby. */
    function placeLens() {
      const f = L.P(moon.at(fly.h)), top = L.wide ? 92 : 76, under = 44;
      const within = (list, x, y, d) => { for (const a of list) for (let i = 0; i < a.length; i += 2) { const dx = a[i] - x, dy = a[i + 1] - y; if (dx * dx + dy * dy < d * d) return true; } return false; };
      for (const r of [118, 104, 92, 80, 70, 60, 52, 45]) {
        let best = null, bestS = 1e9;
        for (let y = top + r; y < L.h - r - under; y += 8) for (let x = r + 14; x < L.w - r - 14; x += 8) {
          const b = [x - r, y - r, x + r, y + r + under], far = Math.hypot(x - f[0], y - f[1]);
          if (far >= bestS) continue;                                      // no better than the place it has: the costly tests are for the others
          if (L.taken.some(t => meets(b, t)) || Math.hypot(x - L.ex, y - L.ey) < r + 9 * L.k || within([L.orion, L.moon], x, y, r + 14)) continue;
          const cap = [x - (r > 66 ? 96 : 44), y + r, x + (r > 66 ? 96 : 44), y + r + under];   // its two lines of words, below it
          if (cap[0] < 8 || cap[2] > L.w - 8 || L.taken.some(t => meets(cap, t)) || gap(cap, L.orion) < 26 || gap(cap, L.moon) < 6) continue;
          const s = far + (within([L.bs, L.mp], x, y, r + 8) ? 420 : 0);   // better clear of the boundaries too
          if (s < bestS) { bestS = s; best = { x, y, r }; }
        }
        if (best) { L.taken.push([best.x - r - 8, best.y - r - 8, best.x + r + 8, best.y + r + under + 2]); return best; }
      }
      return null;
    }

    // The figure's fixed names. Each is tried at places along its own line and goes where it reads best: clear of
    // Orion's path, the other lines and names, the words and photo card, and the player.
    function placeLabels(ctx) {
      const { w, h, ex, ey, eR, P, k } = L, yMin = L.wide ? 84 : 72, out = [], taken = L.taken.slice(), line = L;
      const add = (str, o, cands, own) => {
        const tw = B.width(ctx, str, o), hh = o.size * 0.62;
        let best = null, bestS = -1;
        for (const [x, y, align] of cands) {
          const x0 = align === "right" ? x - tw : align === "center" ? x - tw / 2 : x, r = [x0 - 2, y - hh, x0 + tw + 2, y + hh];
          if (r[0] < 10 || r[2] > w - 10 || r[1] < yMin || r[3] > h - 10 || taken.some(t => meets(r, t))) continue;
          if (Math.hypot(Math.max(r[0] - ex, 0, ex - r[2]), Math.max(r[1] - ey, 0, ey - r[3])) < eR + 6) continue;
          let other = 1e9;
          for (const key of ["moon", "mp", "bs"]) if (key !== own) other = Math.min(other, gap(r, line[key]));
          if (other < 5) continue;
          if (own) { const g = gap(r, line[own]); if (g < 2 || g > 16 || g > other) continue; }
          const sc = Math.min(gap(r, line.orion), 24);
          if (sc > bestS) { best = { str, x, y, o: { ...o, align }, r }; bestS = sc; if (sc >= 24) break; }
        }
        if (best) { out.push(best); taken.push(pad(best.r, o.keep || 4)); }
      };
      if (!L.lens) { const f = P(orion.at(fly.h)), c = []; for (const d of [16, 26, 36]) for (let a = 0; a < 16; a++) { const ca = Math.cos(a / 16 * TAU), sa = Math.sin(a / 16 * TAU); c.push([f[0] + d * ca, f[1] + d * sa, ca > 0.35 ? "left" : ca < -0.35 ? "right" : "center"]); } add("Lunar flyby", { size: 12, color: C.text }, c); }
      const nose = P(turn([bw.R, 0]));
      add("← Sun", { size: 12.5, color: C.sun, keep: 28 }, [0, -22, 22, -44, 44].map(dy => [nose[0] - 16, nose[1] + dy, "right"]).concat([20, L.left - 6].flatMap(x => [0, -24, 24, -48, 48, -72, 72, -96, 96, -120, -144, -168].map(dy => [x, ey + dy, "left"]))));
      add("Earth", { size: 12.5, weight: 600, color: C.text }, [[ex - eR - 8, ey + eR + 8, "right"], [ex, ey + eR + 14, "center"], [ex - eR - 8, ey - eR - 8, "right"], [ex + eR + 8, ey + eR + 8, "left"], [ex - eR - 10, ey, "right"], [ex + eR + 8, ey - eR - 8, "left"], [ex, ey - eR - 14, "center"]]);
      const rb = Math.max(8.4 * k, eR + 26);
      add("Van Allen belts", { size: 11.5, color: C.muted }, [55, 125, 90, 20, 160, 200, -20].map(a => { const c = Math.cos(a * DEG); return [ex + rb * c, ey + 0.8 * rb * Math.sin(a * DEG), c > 0.35 ? "left" : c < -0.35 ? "right" : "center"]; }));
      const beside = (list, f) => list.flatMap(v => { const q = P(f(v)); return [[q[0] - 6, q[1] - 11, "right"], [q[0] + 6, q[1] - 11, "left"], [q[0] + 6, q[1] + 12, "left"], [q[0] - 6, q[1] + 12, "right"]]; });
      const ths = []; for (const sg of [-1, 1]) for (let t = 6; t <= 28; t++) ths.push(sg * t / 10);
      add("Magnetopause", { size: 11.5, color: rgba(C.mp, 0.9) }, beside(ths, (t) => turn(mpAt(t))), "mp");
      const xs = []; for (const sg of [-1, 1]) for (let x = 10; x >= -60; x -= 1.5) xs.push([x, sg]);
      add("Bow shock", { size: 11.5, color: rgba(C.shock, 0.9) }, beside(xs, ([x, sg]) => turn(bsAt(x, sg))), "bs");
      const mc = [], nm = L.moon.length / 2;
      for (let i = nm - 1; i >= 0; i -= Math.max(1, Math.round(nm / 48))) {
        const x = L.moon[2 * i], y = L.moon[2 * i + 1], d = Math.hypot(x - ex, y - ey) || 1;
        for (const sg of [1, -1]) { const ux = sg * (x - ex) / d, uy = sg * (y - ey) / d; mc.push([x + 12 * ux, y + 12 * uy + (Math.abs(ux) < 0.35 ? 4 * uy : 0), ux > 0.35 ? "left" : ux < -0.35 ? "right" : "center"]); }
      }
      add("Moon's path", { size: 11.5, color: C.muted }, mc, "moon");
      for (const g of L.rings) { const c = []; for (let i = 0; i < 120; i++) { const j = (i * 7 + 62) % 120; c.push([g.p[2 * j], g.p[2 * j + 1], "center"]); } add(`${g.R} R_E`, { size: 10.5, color: C.muted, keep: 8 }, c); }
      return out;
    }

    function showPhoto(p) {
      if (p === shown) return;
      shown = p;
      if (!p) { card.classList.remove("on"); return; }
      card.querySelector("img").src = p.img;
      card.querySelector("img").alt = p.caption;
      const d = new Date(p.utc);
      card.querySelector(".when").textContent = `${p.title} · ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${d.toISOString().slice(11, 16)} UTC`;
      card.querySelector(".cap").textContent = p.caption;
      const a = card.querySelector(".credit");
      a.textContent = p.credit; a.href = p.source;
      card.classList.add("on");
    }

    const run = (ctx, f, from = 0, to = f.length / 2) => { ctx.beginPath(); ctx.moveTo(f[2 * from], f[2 * from + 1]); for (let i = from + 1; i < to; i++) ctx.lineTo(f[2 * i], f[2 * i + 1]); };
    const put = (ctx, g, x, y) => ctx.drawImage(g.cv, x - g.half, y - g.half, 2 * g.half, 2 * g.half);

    function draw() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      const ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      layout(ctx, w, h);
      const { P, k, ex, ey, eR } = L;
      ctx.fillStyle = "#03050b"; ctx.fillRect(0, 0, w, h);
      ctx.lineJoin = "round"; ctx.lineCap = "round";
      const sun = ctx.createRadialGradient(-w * 0.12, ey, 0, -w * 0.12, ey, w * 0.55);
      sun.addColorStop(0, "rgba(255,190,110,0.16)"); sun.addColorStop(1, "rgba(255,190,110,0)");
      ctx.fillStyle = sun; ctx.fillRect(0, 0, w, h);
      // the ecliptic: rings about the Earth
      const dimL = L.wide ? L.words[2] : -200, ring = ctx.createLinearGradient(dimL, 0, dimL + 130, 0);   // gone before they reach the words
      ring.addColorStop(0, "rgba(255,255,255,0)"); ring.addColorStop(1, "rgba(255,255,255,0.13)");
      ctx.lineWidth = 1; ctx.strokeStyle = ring;
      for (const g of L.rings) { run(ctx, g.p); ctx.stroke(); }
      // the bow shock and the magnetopause, where the ecliptic cuts them
      run(ctx, L.bs); ctx.fillStyle = rgba(C.shock, 0.04); ctx.fill();
      ctx.setLineDash([5, 5]); ctx.lineWidth = 1.2; ctx.strokeStyle = rgba(C.shock, 0.55); ctx.stroke(); ctx.setLineDash([]);
      run(ctx, L.mp); ctx.fillStyle = "rgba(27,49,99,0.3)"; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = rgba(C.mp, 0.7); ctx.stroke();
      if (!L.wide) {                                             // below a wide screen, fade the boundaries out behind the words
        const y = L.lines[3], veil = ctx.createLinearGradient(0, y - 12, 0, y + 28);
        veil.addColorStop(0, "#03050b"); veil.addColorStop(1, "rgba(3,5,11,0)");
        ctx.fillStyle = "#03050b"; ctx.fillRect(0, 0, w, y - 12); ctx.fillStyle = veil; ctx.fillRect(0, y - 12, w, 40);
      }
      { const y = L.bar[1], veil = ctx.createLinearGradient(0, y - 34, 0, y + 2);   // and behind the read-out and the slider
        veil.addColorStop(0, "rgba(3,5,11,0)"); veil.addColorStop(1, "rgba(3,5,11,0.88)"); ctx.fillStyle = veil; ctx.fillRect(0, y - 34, w, h - y + 34); }
      ctx.drawImage(L.stars, 0, 0, w, h);
      const now = clamp(hours, 0, tEnd), o = orion.at(now), m = moon.at(now), po = P(o), pm = P(m), ms = t0 + hours * 3.6e6, ax = earthAxes(ms);
      // the radiation belts at their equatorial extent, in the plane of Earth's equator: inner zone L 1.2–2.5, outer 3–7
      const e1 = unit(cross(ax.axis, VIEW.toward)), e2 = cross(ax.axis, e1), pr = (v) => [dot(v, VIEW.right) * k, dot(v, VIEW.down) * k], u = pr(e1), v = pr(e2);
      const nearHalf = dot(e2, VIEW.toward) > 0 ? 1 : -1;
      const belts = (half) => {
        ctx.save(); ctx.transform(u[0], u[1], v[0], v[1], ex, ey); ctx.beginPath(); ctx.rect(-8, half * nearHalf > 0 ? 0 : -8, 16, 8); ctx.clip();
        for (const [a, b, c] of [[1.2, 2.5, "255,150,90"], [3, 7, "190,120,255"]]) {
          const g = ctx.createRadialGradient(0, 0, a, 0, 0, b); g.addColorStop(0, `rgba(${c},0)`); g.addColorStop(0.45, `rgba(${c},0.15)`); g.addColorStop(1, `rgba(${c},0)`);
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, b, 0, TAU); ctx.arc(0, 0, a, 0, TAU, true); ctx.fill();
          const m = a < 2 ? 3 : 5; for (let i = 1; i < m; i++) { ctx.lineWidth = 0.9 / k; ctx.strokeStyle = `rgba(${c},${(0.36 * Math.sin(Math.PI * i / m)).toFixed(3)})`; ctx.beginPath(); ctx.arc(0, 0, a + (b - a) * i / m, 0, TAU); ctx.stroke(); }
        }
        ctx.restore();
      };
      belts(-1);
      // the Moon's path over the flight, and Orion's whole path, faint
      ctx.lineWidth = 1.1; ctx.strokeStyle = "rgba(255,255,255,0.28)"; run(ctx, L.moon); ctx.stroke();
      ctx.setLineDash([3, 5]); ctx.lineWidth = 1.2; ctx.strokeStyle = rgba(ORION, 0.45); run(ctx, L.orion); ctx.stroke(); ctx.setLineDash([]);
      // from Orion and the Moon straight to the ecliptic: how far south of it they are
      for (const [p, s, a] of [[m, pm, 0.26], [o, po, 0.34]]) {
        const q = P([p[0], p[1], 0]); if (Math.hypot(q[0] - s[0], q[1] - s[1]) < 5) continue;
        ctx.lineWidth = 1; ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.setLineDash([1, 3]); ctx.beginPath(); ctx.moveTo(s[0], s[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); ctx.setLineDash([]);
        ctx.save(); ctx.translate(q[0], q[1]); ctx.scale(1, Math.sin(ELEV)); ctx.beginPath(); ctx.arc(0, 0, 3, 0, TAU); ctx.restore(); ctx.stroke();
      }
      // the Earth, turning with the time
      const E = globes.earth, ek = `${eR.toFixed(1)}:${dpr}:${Math.round(hours * 4)}`;
      if (ek !== E.key) { E.key = ek; E.half = B.sphere(E.cv, { tex: earthTex, R: eR, dpr, view: VIEW, axis: ax.axis, prime: ax.prime, sun: [1, 0, 0], air: [120, 178, 255], night: 0.09, gain: 1.35 }); }
      put(ctx, E, ex, ey); belts(1);
      const round = Math.min(1 - clamp((ended - HOLD) / FADE, 0, 1), came / FADE);   // from the flight's end to its start: what moves fades out, then in
      // the part flown so far
      let last = 0; while (last < orion.line.length - 1 && orion.line[last + 1].h <= now) last++;
      const flown = () => { run(ctx, L.orion, 0, last + 1); ctx.lineTo(po[0], po[1]); };
      ctx.globalAlpha = round;
      flown(); ctx.lineWidth = 4.5; ctx.strokeStyle = "rgba(3,5,11,0.45)"; ctx.stroke(); flown(); ctx.lineWidth = 2.2; ctx.strokeStyle = rgba(ORION, 0.97); ctx.stroke(); ctx.globalAlpha = 1;
      for (const e of events) { const p = P(orion.at(e.h)), done = hours >= e.h; if (Math.hypot(p[0] - ex, p[1] - ey) < eR + 8) continue;   // not over the Earth
        ctx.fillStyle = "#03050b"; ctx.beginPath(); ctx.arc(p[0], p[1], 4.4, 0, TAU); ctx.fill(); ctx.fillStyle = done ? C.accent : "rgba(247,197,92,0.55)"; ctx.beginPath(); ctx.arc(p[0], p[1], 3, 0, TAU); ctx.fill(); }
      // the Moon, its phase the true one from here
      const G = globes.moon, rm = Math.max(L.wide ? 4.6 : 3.8, MOON_KM / RE_KM * pm[2]), mk = `${rm.toFixed(1)}:${dpr}:${Math.round(now)}`, ma = moonAxes(m), toSun = unit(sub([23455, 0, 0], m));
      if (mk !== G.key) { G.key = mk; G.half = B.sphere(G.cv, { tex: moonTex, R: rm, dpr, view: VIEW, axis: ma.axis, prime: ma.prime, sun: toSun, air: null, night: 0.08, gain: 1.25 }); }
      ctx.globalAlpha = round; put(ctx, G, pm[0], pm[1]);
      if (L.lens) lens(ctx, dpr, now, o, m, pm, ma, toSun);
      // Orion
      const halo = ctx.createRadialGradient(po[0], po[1], 0, po[0], po[1], 11);
      halo.addColorStop(0, rgba(ORION, 0.7)); halo.addColorStop(1, rgba(ORION, 0));
      ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(po[0], po[1], 11, 0, TAU); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(po[0], po[1], 2.7, 0, TAU); ctx.fill();
      // names: Orion's and the Moon's move with them; the rest are placed once for each size
      ctx.globalAlpha = 1; for (const l of L.labels) say(ctx, l.str, l.x, l.y, l.o); ctx.globalAlpha = round;
      const by = Math.hypot(po[0] - pm[0], po[1] - pm[1]) < 60;   // at the flyby, keep the Moon's name off Orion's
      const taken = L.labels.map(l => l.r); if (L.lens) taken.push([L.lens.x - L.lens.r, L.lens.y - L.lens.r, L.lens.x + L.lens.r, L.lens.y + L.lens.r + 42]);
      const beside = (str, q, off, order, o) => {                  // the first side of the body that is free
        const tw = B.width(ctx, str, o), at = order.map(([sx, sy]) => { const x = q[0] + sx * off, y = q[1] + sy * off * 0.95; return { x, y, sx, r: sx > 0 ? [x, y - 8, x + tw, y + 8] : [x - tw, y - 8, x, y + 8] }; });
        const g = at.find(c => c.r[0] > 8 && c.r[2] < w - 8 && !taken.some(t => meets(c.r, t))) || at[0]; taken.push(pad(g.r, 7)); return say(ctx, str, g.x, g.y, { ...o, align: g.sx > 0 ? "left" : "right" });
      };
      beside("Orion", po, 13, [[1, -1], [-1, -1], [1, 1], [-1, 1]], { size: 12.5, weight: 600, color: "rgb(255,196,186)" });
      beside("Moon", pm, rm + 9, by ? [[1, 1], [-1, 1], [1, -1], [-1, -1]] : [[1, -1], [-1, -1], [1, 1], [-1, 1]], { size: 12.5, weight: 600, color: C.text });
      ctx.globalAlpha = 1;
      // the read-out, and the photograph for this moment
      const when = new Date(ms), dE = Math.hypot(o[0], o[1], o[2]) * RE_KM, dM = Math.hypot(o[0] - m[0], o[1] - m[1], o[2] - m[2]) * RE_KM;
      put_(tDay, `${when.getUTCDate()} ${MONTHS[when.getUTCMonth()]} ${when.getUTCFullYear()}`);
      put_(tClock, `${when.toISOString().slice(11, 16)} UTC`);
      put_($("#art-earth"), Math.round(dE).toLocaleString("en-US") + " km"); put_($("#art-moon"), Math.round(dM).toLocaleString("en-US") + " km");
      scrub.value = String(hours / tEnd * 1000);
      let best = null;
      for (const p of photos) {
        const near = p.h < 0 ? hours < p.h + SHOW : p.h > tEnd ? hours > p.h - SHOW : Math.abs(hours - p.h) < SHOW;
        if (near && (!best || Math.abs(hours - p.h) < Math.abs(hours - best.h))) best = p;
      }
      showPhoto(best);
      return dM;
    }
    const put_ = (el, s) => { if (el.textContent !== s) el.textContent = s; };

    /** The flyby, magnified: the Moon to scale with Orion's path about it, seen from the same direction. */
    function lens(ctx, dpr, now, o, m, pm, ma, toSun) {
      const { x, y, r } = L.lens, q = r / CLOSE, near2 = (d) => [x + dot(d, VIEW.right) * q, y + dot(d, VIEW.down) * q], small = CLOSE * pm[2], d = Math.hypot(pm[0] - x, pm[1] - y);
      // what is magnified: a small circle at the Moon, and the two lines from it to the large one
      const link = 1 - window.HX.smooth(20, 44, Math.abs(now - fly.h));    // (drawn round the flyby only)
      ctx.lineWidth = 1; ctx.strokeStyle = `rgba(255,255,255,${(0.28 * link).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(pm[0], pm[1], small, 0, TAU); ctx.stroke();
      const a = Math.atan2(pm[1] - y, pm[0] - x), b = Math.acos(clamp((r - small) / d, -1, 1));
      for (const s of [1, -1]) { const t = a + s * b; ctx.beginPath(); ctx.moveTo(x + r * Math.cos(t), y + r * Math.sin(t)); ctx.lineTo(pm[0] + small * Math.cos(t), pm[1] + small * Math.sin(t)); ctx.stroke(); }
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = "rgba(5,8,17,0.94)"; ctx.fill(); ctx.clip();
      const line = (to) => { ctx.beginPath(); let on = false; for (const s of near) { if (s.h > to) break; const p = near2(s.d); on ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); on = true; } };
      const rel = sub(o, m), pn = near2(rel), depth = dot(rel, VIEW.toward);
      const G = globes.near, R = MOON_KM / RE_KM * q, gk = `${R.toFixed(1)}:${dpr}:${Math.round(now)}`;
      if (gk !== G.key) { G.key = gk; G.half = B.sphere(G.cv, { tex: moonTex, R, dpr, view: VIEW, axis: ma.axis, prime: ma.prime, sun: toSun, air: null, night: 0.08, gain: 1.25 }); }
      ctx.setLineDash([3, 5]); ctx.lineWidth = 1.2; ctx.strokeStyle = rgba(ORION, 0.5); line(1e9); ctx.stroke(); ctx.setLineDash([]);
      if (now > near[0].h) { line(now); if (now < near[near.length - 1].h) ctx.lineTo(pn[0], pn[1]); ctx.lineWidth = 2.2; ctx.strokeStyle = rgba(ORION, 0.97); ctx.stroke(); }
      put(ctx, G, x, y);
      if (now > near[0].h && now < near[near.length - 1].h) {
        ctx.fillStyle = rgba(ORION, 0.35); ctx.beginPath(); ctx.arc(pn[0], pn[1], 7, 0, TAU); ctx.fill(); ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(pn[0], pn[1], 3, 0, TAU); ctx.fill();
      }
      // which way the Earth is
      const te = unit([-m[0], -m[1], -m[2]]), de = [dot(te, VIEW.right), dot(te, VIEW.down)], dn = Math.hypot(de[0], de[1]), ux = de[0] / dn, uy = de[1] / dn;
      if (r > 66) window.HX.arrow(ctx, [x + ux * (r - 9), y + uy * (r - 9)], ux, uy, 4.5, "rgba(140,190,255,0.95)");
      if (r > 66) say(ctx, "Earth", x + ux * (r - 26) + (Math.abs(uy) > 0.7 ? 20 : 0), y + uy * (r - 26), { size: 11, color: "rgb(160,200,255)", align: "center" });
      if (r > 66) { const km = 5000 / RE_KM * q, bx = x - km / 2, by = y - r + 24; ctx.lineWidth = 1.1; ctx.strokeStyle = "rgba(244,245,247,0.7)"; ctx.beginPath(); ctx.moveTo(bx, by - 3); ctx.lineTo(bx, by); ctx.lineTo(bx + km, by); ctx.lineTo(bx + km, by - 3); ctx.stroke(); say(ctx, "5,000 km", x, by + 10, { size: 10.5, color: "rgba(244,245,247,0.75)", align: "center" }); }
      ctx.restore();
      ctx.lineWidth = 1.2; ctx.strokeStyle = "rgba(255,255,255,0.42)"; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
      const lit = `The Moon: ${Math.round(100 * litFromEarth(m))}% lit, seen from Earth`;
      say(ctx, "Lunar flyby", x, y + r + 14, { size: 12.5, weight: 600, color: C.text, align: "center" });
      if (r > 66 && y + r + 40 < L.h) say(ctx, lit, x, y + r + 31, { size: 11.5, color: C.muted, align: "center" });
    }

    let lastT = 0, queued = false, dM = 1e9;
    /** The whole flight in about forty seconds: slower at a photograph, and slower still close to the Moon. */
    const pace = () => (tEnd / 32) * Math.min(shown ? 0.3 : 1, 0.1 + 0.9 * window.HX.smooth(12000, 60000, dM));
    function tick(now) {
      queued = false;
      if (!(playing && seen && !document.hidden)) { lastT = 0; return; }
      const dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0; lastT = now;
      came = Math.min(FADE, came + dt);
      if (hours < tEnd) hours = Math.min(tEnd, hours + dt * pace());
      else if ((ended += dt) > HOLD + FADE) { hours = 0; ended = 0; came = 0; }
      try { dM = draw() ?? dM; } catch (e) { console.error(e); }   // one bad frame must not stop the loop
      go();
    }
    const go = () => { if (!queued) { queued = true; requestAnimationFrame(tick); } };
    const again = () => { try { dM = draw() ?? dM; } catch (e) { console.error(e); } };
    const setPlay = (p) => {
      playing = p;
      playBtn.setAttribute("aria-label", p ? "Pause" : "Play");
      playBtn.innerHTML = p ? '<svg viewBox="0 0 14 14"><path d="M3 2h3v10H3zM8 2h3v10H8z" fill="currentColor"/></svg>'
                            : '<svg viewBox="0 0 14 14"><path d="M3 1.5v11l9-5.5z" fill="currentColor"/></svg>';
      go();
    };
    playBtn.addEventListener("click", () => setPlay(!playing));
    scrub.addEventListener("input", () => { const v = +scrub.value; setPlay(false); hours = v / 1000 * tEnd; ended = 0; came = FADE; again(); });
    setPlay(playing);
    new IntersectionObserver(es => { seen = es.some(e => e.isIntersecting); go(); }, { rootMargin: "10% 0px" }).observe(canvas);
    document.addEventListener("visibilitychange", go);
    new ResizeObserver(again).observe(canvas);
  }

  window.HXArtemis = { track, earthAxes, moonAxes, litFromEarth, project, VIEW, ELEV, CLOSE };
  if (typeof document !== "undefined" && document.querySelector("#fig-artemis")) window.FK.fontsReady().then(start).catch(console.error);
})();

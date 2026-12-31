/* app.html — the Earth on the screen while a moment loads, and behind the words when it could not: the globe as the view draws it, lit
 * for the chosen moment, at the place and size the Earth has in the view that opens, so that nothing zooms or jumps when the view comes. (It
 * stood large in the middle and flew to its place: the page seemed to open on the LEO view and to zoom out.) A view without the Earth waits
 * without it. It is drawn once, still, from the map the view itself uses.
 * Runs before hso-live.js; window.StageWait = { leave(place), frame(ms), night(frame, lat), pixels(src) }. The present opens on the ground's
 * globe instead (js/now-globe.js): `night` gives this one that view's place and camera, over the midnight meridian. */
(function (root) {
  "use strict";
  const RAD = Math.PI / 180, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  /** The Earth's pole, the Greenwich meridian and 90° E in GSE at `ms` (Meeus's low-precision Sun, 0.01°, and GMST). */
  function frame(ms) {
    const d = ms / 86400e3 - 10957.5, g = (357.529 + 0.98560028 * d) * RAD, eps = (23.439 - 3.6e-7 * d) * RAD;
    const lam = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, th = (280.46062 + 360.98564737 * d) * RAD;
    // equatorial → ecliptic → GSE (X at the Sun, Z the ecliptic's pole)
    const gse = ([x, y, z]) => { const ye = y * Math.cos(eps) + z * Math.sin(eps), ze = z * Math.cos(eps) - y * Math.sin(eps); return [x * Math.cos(lam) + ye * Math.sin(lam), ye * Math.cos(lam) - x * Math.sin(lam), ze]; };
    return { axis: gse([0, 0, 1]), prime: gse([Math.cos(th), Math.sin(th), 0]), east: gse([-Math.sin(th), Math.cos(th), 0]) };
  }
  /** A globe's map as its pixels, { w, h, d: RGBA }: a promise, the same one for everybody who asks for that map (here and js/hsoview.js). It is asked
   *  for again, with a new image, where the request fails, where nothing has come in `wait` ms, and where the picture has come but cannot be read: a busy
   *  browser may give up decoding it, and drawing it throws then (InvalidStateError). A throw in `onload` went by unseen and left the Earth a plain disc
   *  for the whole visit (2026-12-22). `tries` requests in all; then the promise fails, and the next to ask begins again.
   *  The first request is decoded beside the page (30 ms, which held up a frame): the pixels are the same as an <img>'s. Not for a map in `gray`:
   *  its bitmap has other values than its <img> in Safari's engine.
   *  keep: false where the one who asks takes what he needs of it: it is not held here for the next (a map of 4096 × 2048 is 32 MB). */
  const maps = new Map();
  function pixels(src, { tries = 4, wait = 6000, gray = false, keep = true } = {}) {
    if (!maps.has(src)) {
      const p = new Promise((ok, no) => {
        let n = 0, done = false, timer = 0;
        const later = (f, ms) => { clearTimeout(timer); timer = isFinite(ms) ? setTimeout(f, ms) : 0; };
        const ask = () => {
          if (done) return;
          if (n >= tries) { done = true; no(new Error(`${src} did not come`)); return; }
          const k = n++, again = (ms) => { if (!done && k === n - 1) later(ask, ms); };
          const read = (im, rest = 0) => {
            if (done) return;
            try {
              const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
              const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, 0, 0);
              const T = { w: im.width, h: im.height, d: g.getImageData(0, 0, im.width, im.height).data };
              c.width = c.height = 0; done = true; clearTimeout(timer);
              if (rest) setTimeout(() => ok(T), rest); else ok(T);
            } catch (e) { again(200 * 2 ** k); }
          };
          later(ask, wait);
          if (!k && !gray && root.createImageBitmap && root.fetch) {
            fetch(src, { priority: "low" }).then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(b => createImageBitmap(b)).then(im => { read(im); im.close(); }).catch(() => again(1500));
            return;
          }
          const im = new Image();
          im.onload = () => (im.decode ? im.decode() : Promise.resolve()).then(() => read(im, 20), () => again(200 * 2 ** k));   // (40 ms to read it: what is made from it waits for a later frame)
          im.onerror = () => again(1500);
          im.src = src + (k ? `?again=${k}` : "");
        };
        ask();
      });
      maps.set(src, p); p.then(() => { if (!keep) maps.delete(src); }, () => maps.delete(src));
    }
    return maps.get(src);
  }
  root.StageWait = { leave() {}, night() {}, frame, pixels };
  const cv = typeof document === "undefined" ? null : document.getElementById("stage-wait");
  if (!cv || root.HSO_GATED) return;
  const calm = () => !!(root.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const q = new URLSearchParams(location.search), raw = (q.get("t") || document.body.dataset.defaultT || "").trim();
  const t = Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(raw) ? raw : raw + "Z"), ms = isFinite(t) ? t : Date.now();
  // the viewpoints of the view's buttons (hsoview.js PRESETS)
  const VIEWS = { top: [0, 0], side: [0, Math.PI / 2], front: [Math.PI / 2, Math.PI / 2], "3d": [-0.5, 0.95] };
  const [az, tl] = VIEWS[(/view=(top|side|front|3d)/.exec(location.hash) || [])[1] || "top"];
  let right = [-Math.cos(az), Math.sin(az), 0], down = [Math.sin(az) * Math.cos(tl), Math.cos(az) * Math.cos(tl), -Math.sin(tl)], toward = [Math.sin(az) * Math.sin(tl), Math.cos(az) * Math.sin(tl), Math.cos(tl)];
  let at = null, map = null, gone = false, seat = null;          // seat: the present's place for the globe, (W, H) → { x, y, r }
  // Half the width and height of each view that has the Earth, in RE, the share of the figure they fill, and the Earth's X from its middle: as js/hsoview.js
  // frames them (baseFraming, seatOf, RUNGS). The Magnetosphere widens later for an orbit that reaches past it.
  const RUNGS = { mag: [16, 15, 0.72, 0], moon: [68, 66, 0.92, 0], l1: [236, 95, 0.92, 90], leo: [1.3, 1.3, 0.92, 0] };
  const rung = (/rung=(\w+)/.exec(location.hash) || [])[1] || "mag", box = Object.prototype.hasOwnProperty.call(RUNGS, rung) ? RUNGS[rung] : /^(sun|interstellar|jupiter|mars|mercury)$/.test(rung) ? null : RUNGS.mag;
  /** Where the globe stands: the Earth's place in the view that opens. */
  function place() {
    const W = cv.parentElement.clientWidth, H = cv.parentElement.clientHeight;
    if (seat) at = seat(W, H);
    else {
      const head = cv.parentElement.querySelector(".hso-head"), top = head ? Math.min(92, head.offsetHeight + 14) : 0, h = Math.max(100, H - top - (H < 420 ? 48 : 0));
      const k = Math.min(W * box[2] / (2 * box[0]), h * box[2] / (2 * box[1]));
      at = { x: W / 2 - box[3] * k * right[0], y: h / 2 + top - box[3] * k * down[0], r: k };
    }
    const r = at.r;
    cv.style.width = cv.style.height = `${2.4 * r}px`; cv.style.left = `${at.x - 1.2 * r}px`; cv.style.top = `${at.y - 1.2 * r}px`;
  }
  // Drawn a few rows at a time, so the loading beside it is not held up, and only once the wait has lasted a moment.
  let turn = 0;
  function draw() {
    if (gone || !map || !cv.parentElement.clientWidth || !cv.parentElement.clientHeight) return;   // (a data window alone in its tab hides the view)
    const mine = ++turn;
    place();
    const dpr = Math.min(2, root.devicePixelRatio || 1), n = Math.min(1200, Math.round(2.4 * at.r * dpr)), R = n / 2.4, c = n / 2, F = frame(ms);
    const g = cv.getContext("2d"), im = g.createImageData(n, n), d = im.data, T = map, TAU = 2 * Math.PI;
    let row = 0;
    const rows = () => {
      if (gone || mine !== turn) return;
      for (const t0 = performance.now(); row < n && performance.now() - t0 < 6; row++) line(row);
      if (row < n) setTimeout(rows, 0); else show();
    };
    const line = (y) => { for (let x = 0; x < n; x++) {
      const u = (x + 0.5 - c) / R, v = (y + 0.5 - c) / R, rr = u * u + v * v;
      if (rr > 1) continue;
      const w = Math.sqrt(1 - rr), n0 = u * right[0] + v * down[0] + w * toward[0], n1 = u * right[1] + v * down[1] + w * toward[1], n2 = u * right[2] + v * down[2] + w * toward[2];
      const lat = Math.asin(clamp(n0 * F.axis[0] + n1 * F.axis[1] + n2 * F.axis[2], -1, 1)), lon = Math.atan2(n0 * F.east[0] + n1 * F.east[1] + n2 * F.east[2], n0 * F.prime[0] + n1 * F.prime[1] + n2 * F.prime[2]);
      const fx = (lon / TAU + 0.5) * T.w - 0.5, fy = clamp((0.5 - lat / Math.PI) * T.h - 0.5, 0, T.h - 1.001), x0 = Math.floor(fx), y0 = Math.floor(fy), a = fx - x0, b = fy - y0;
      const i = 4 * (y0 * T.w + (x0 + T.w) % T.w), j = 4 * (y0 * T.w + (x0 + 1 + T.w) % T.w), k = i + 4 * T.w, l = j + 4 * T.w, o = 4 * (y * n + x);
      const lit = clamp((n0 + 0.10) / 0.35, 0, 1), shade = 0.16 + 0.84 * lit, air = lit > 0.05 ? 89 * (1 - w) * (1 - w) * lit : 0;   // as hsoview.js globeImage lights it
      for (let e = 0; e < 3; e++) {
        const val = (T.d[i + e] * (1 - a) + T.d[j + e] * a) * (1 - b) + (T.d[k + e] * (1 - a) + T.d[l + e] * a) * b;
        d[o + e] = val * shade + air * [0.35, 0.55, 1][e];
      }
      d[o + 3] = 255 * clamp((1 - Math.sqrt(rr)) * R + 0.5, 0, 1);
    } };
    const show = () => {
      cv.width = cv.height = n;
      g.putImageData(im, 0, 0);
      // the air about it, on the day side
      g.globalCompositeOperation = "destination-over";
      const sx = right[0], sy = down[0], gl = g.createRadialGradient(c + sx * R * 0.1, c + sy * R * 0.1, R * 0.93, c + sx * R * 0.1, c + sy * R * 0.1, R * 1.1);
      gl.addColorStop(0, "rgba(90,150,235,0.42)"); gl.addColorStop(0.45, "rgba(80,140,230,0.14)"); gl.addColorStop(1, "rgba(70,130,220,0)");
      g.fillStyle = gl; g.fillRect(0, 0, n, n);
      cv.classList.add("on");
    };
    rows();
  }
  if (rung === "leo") overPlace(57, -102);                    // the LEO view's own camera (hsoview.js leoCam)
  if (box) setTimeout(() => { if (!gone) pixels("assets/img/earth-equirect.jpg").then(T => { if (!gone) { map = T; draw(); } }, () => {}); }, 180);
  /** The present's view: the globe where `place` puts it, seen from over the midnight meridian at latitude `lat` [deg], north up.
   *  A view named in the address is another one, and keeps the camera it has. */
  root.StageWait.night = (place, lat) => {
    if (gone || /rung=(?!leo)/.test(location.hash)) return;
    const F = frame(ms);
    overPlace(lat, Math.atan2(-F.east[0], -F.prime[0]) / RAD);   // midnight: the Sun is along GSE +X
    seat = place;
    draw();
  };
  /** The camera over a place on the ground [deg], north up. */
  function overPlace(lat, lon) {
    const F = frame(ms), a = lat * RAD, o = lon * RAD, ca = Math.cos(a), sa = Math.sin(a), cl = Math.cos(o), sl = Math.sin(o), gse = (x, y, z) => [0, 1, 2].map(k => x * F.prime[k] + y * F.east[k] + z * F.axis[k]);
    right = gse(-sl, cl, 0); down = gse(sa * cl, sa * sl, -ca); toward = gse(ca * cl, ca * sl, sa);
  }
  const sized = root.ResizeObserver ? new ResizeObserver(() => { if (!gone) draw(); }) : null;
  if (sized) sized.observe(cv.parentElement);

  /** The view stands: the globe goes to the Earth's place in it, or fades where the view has none (`place`() → { x, y, r } in the view's px, or null). */
  root.StageWait.leave = (place) => {
    if (gone) return;
    gone = true; if (sized) sized.disconnect();
    const earth = seat ? at : place();                          // the present: it stands in its place already
    const scene = cv.parentElement.querySelector("canvas:not(#stage-wait)"), done = () => cv.remove();
    if (!at || !cv.classList.contains("on") || calm() || !cv.animate) { done(); return; }
    const to = earth ? `translate(${(earth.x - at.x).toFixed(1)}px, ${(earth.y - at.y).toFixed(1)}px) scale(${(earth.r / at.r).toFixed(4)})` : "scale(0.94)";
    const ms_ = earth ? 520 : 260;
    cv.animate([{ transform: "none", opacity: 1 }, { opacity: earth ? 1 : 0, offset: 0.7 }, { transform: to, opacity: 0 }], { duration: ms_, easing: "cubic-bezier(0.45, 0, 0.2, 1)", fill: "forwards" }).finished.then(done, done);
    const fade = scene && scene.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms_ * 0.6, easing: "ease-out" });
    setTimeout(() => { done(); if (fade) fade.cancel(); }, ms_ + 600);   // the view shows even where the browser holds its animations back
  };
})(typeof window === "undefined" ? globalThis : window);

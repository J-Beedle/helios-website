/* Satellites in low orbit over the LEO view's globe (2026-12-31): what is asked for and when, where each one is drawn, and the card of the one that is clicked.
 * The elements are js/satellites-data.js's, the positions js/sgp4.js's, the card at the side is js/satellites-card.js.
 *
 *   SatellitesLayer.layer({ request (draw again), stage (the figure's element), after (its canvas), place: () => the place the reader asked about, or null,
 *                             covers: () => the boxes [x0, y0, x1, y1] of the page over the figure }) → {
 *     on, set({ mode, names }), pause(on),
 *     begin(ms)               once a redraw: the moment on screen; asks for what is missing
 *     draw(view, dpr, taken)  at the end of a redraw, on canvases of its own over everything; taken: the boxes of the names and marks below, which the names keep off
 *     hit(x, y) / pick(id, x, y)   the named satellite there; its card, and its track over the ground
 *     info()                  what the card at the side and the key say
 *   }
 *
 * While it is off nothing is made and nothing is asked for: js/sgp4.js and js/satellites-data.js too are loaded when it is first turned on (their addresses are in this script's tag).
 *
 * What is drawn
 *   - The named ones (space stations, weather and science satellites) at the moment itself, each computed again for every picture. Starlink's satellites are some ten thousand: a
 *     worker computes where all are and how they move, every half a minute, and between that they are carried on (within 0.3 km), by the graphics card.
 *   - The globe is seen from far away, so a satellite stands off the limb by its true height. What the Earth hides is not drawn. Beyond the limb, and in the Earth's shadow (a
 *     cylinder), a mark is fainter.
 *   - At the present they move by the clock. When the strip of time is moved they go with it.
 *   - No moment more than seven days from an orbit's own date: the air's drag, and engines, make it guesswork. For such a moment nothing is asked for, either.
 */
(function (root) {
  "use strict";
  const HAND = !!(root.HsoDevice && root.HsoDevice.hand);   // (a phone or an iPad: js/device.js)
  const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR, DEG = Math.PI / 180, TAU = 2 * Math.PI, REACH = 7 * DAY, OLD = 2 * DAY, HIGH = 10;   // HIGH: how far above a place's horizon [°] a pass counts: lower, houses and haze are in the way
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const hm = (ms) => new Date(ms).toISOString().slice(11, 16), day = (ms) => { const d = new Date(ms); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const MODES = ["off", "named", "starlink", "both"], KINDS = ["station", "weather", "science"];
  /** The marks' colors: none is the aurora's green or a camera's. */
  const INK = { station: "#ffffff", weather: "#8fc7ff", science: "#dcb9ff", starlink: "#d5dcea" }, WORD = { station: "space station", weather: "weather satellite", science: "science satellite" };

  let S = root.SGP4 || null, D = root.SatellitesData || null, parts = null;
  const tag = root.document && root.document.currentScript, PARTS = tag && tag.dataset.with ? tag.dataset.with.split(" ") : [], WORKER = PARTS.find(p => /sgp4/.test(p));
  const need = () => parts || (parts = Promise.all(PARTS.map(src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error(src)); }; document.head.appendChild(s); }))).then(() => { S = root.SGP4; D = root.SatellitesData; }, (e) => { parts = null; throw e; }));

  // ───────────────────────── a mark ─────────────────────────
  /** A small satellite, its panels across the way it flies: `s` px from its middle to the tip of a panel, `a` the angle it flies at on the screen. */
  function mark(g, x, y, a, kind, s) {
    g.save(); g.translate(x, y); g.rotate(a);
    const w = s * (kind === "station" ? 0.34 : 0.42), body = s * (kind === "station" ? 0.62 : 0.4);
    const shape = (grow) => { g.beginPath(); g.rect(-body - grow, -s * 0.2 - grow, 2 * (body + grow), 0.4 * s + 2 * grow); for (const k of kind === "station" ? [-1, 1] : [0]) for (const u of [-1, 1]) { const cx = k * body * 0.72 - w / 2, y0 = u > 0 ? 0.32 * s : -s; g.rect(cx - grow, y0 - grow, w + 2 * grow, 0.68 * s + 2 * grow); } };
    shape(1); g.fillStyle = "rgba(5,7,12,0.72)"; g.fill();
    shape(0); g.fillStyle = INK[kind]; g.fill();
    g.restore();
  }
  /** The same for the key and the card, as a drawing. */
  const svg = (kind) => (kind === "starlink" ? `<svg class="sl-mk" width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><circle cx="4" cy="4" r="1.5" fill="${INK.starlink}"/></svg>`
    : `<svg class="sl-mk" width="12" height="12" viewBox="-6 -6 12 12" aria-hidden="true"><path d="${kind === "station" ? "M-3.4-1.1H3.4V1.1H-3.4ZM-3.4-5.5H-1.5V-1.7H-3.4ZM1.5-5.5H3.4V-1.7H1.5ZM-3.4 1.7H-1.5V5.5H-3.4ZM1.5 1.7H3.4V5.5H1.5Z" : "M-2.2-1.1H2.2V1.1H-2.2ZM-1.15-5.5H1.15V-1.7H-1.15ZM-1.15 1.7H1.15V5.5H-1.15Z"}" fill="${INK[kind]}"/></svg>`);

  // ───────────────────────── the many, by the graphics card ─────────────────────────
  const VS = `#version 300 es
  in vec3 p; in vec3 v; uniform vec3 R, U, T, sun; uniform vec4 at; uniform vec2 size; uniform float dt; out float a;
  void main() {
    float pp = max(dot(p, p), 1e-9); vec3 q = p + v * dt - 0.5 * dt * dt * dot(v, v) / pp * p;
    float x = dot(q, R), y = dot(q, U), z = dot(q, T), s = dot(q, sun);
    a = pp < 0.5 || (z < 0.0 && x * x + y * y < 1.0) ? 0.0 : size.y * (z < 0.0 ? 0.5 : 1.0) * (s < 0.0 && dot(q, q) - s * s < 1.0 ? 0.5 : 1.0);
    gl_Position = a == 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4((at.x + at.z * x) * 2.0 - 1.0, 1.0 - (at.y + at.w * y) * 2.0, 0.0, 1.0); gl_PointSize = size.x + 2.0;
  }`, FS = `#version 300 es
  precision mediump float; in float a; uniform vec2 dotOf; out vec4 c;
  void main() { float d = length(gl_PointCoord - 0.5) * dotOf.y, in1 = 1.0 - smoothstep(dotOf.x - 0.6, dotOf.x + 0.6, d), rim = 0.4 * (1.0 - smoothstep(dotOf.x + 0.2, dotOf.x + 1.4, d));
    c = vec4(vec3(0.835, 0.863, 0.918) * in1, max(in1, rim)) * a; }`;
  function dots(cv) {
    const gl = cv.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: "low-power" }); if (!gl) return null;
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; }, P = gl.createProgram();
    gl.attachShader(P, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(P, sh(gl.FRAGMENT_SHADER, FS)); gl.bindAttribLocation(P, 0, "p"); gl.bindAttribLocation(P, 1, "v"); gl.linkProgram(P);
    if (!gl.getProgramParameter(P, gl.LINK_STATUS)) { console.warn("[satellites]", gl.getProgramInfoLog(P)); return null; }
    const u = Object.fromEntries(["R", "U", "T", "sun", "at", "size", "dt", "dotOf"].map(k => [k, gl.getUniformLocation(P, k)])), buf = gl.createBuffer();
    gl.useProgram(P); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    for (const k of [0, 1]) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 3, gl.FLOAT, false, 24, 12 * k); }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    let of = null;
    return {
      get lost() { return gl.isContextLost(); },
      draw(state, V, dpr, dt, r, alpha) {
        if (gl.isContextLost()) return;
        if (of !== state) { gl.bufferData(gl.ARRAY_BUFFER, state.xyz, gl.DYNAMIC_DRAW); of = state; }
        gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform3fv(u.R, V.right); gl.uniform3fv(u.U, V.down); gl.uniform3fv(u.T, V.toward); gl.uniform3fv(u.sun, V.sun);
        gl.uniform4f(u.at, V.e[0] / V.W, V.e[1] / V.H, V.r / V.W, V.r / V.H); gl.uniform2f(u.size, 2 * r * dpr + 2, alpha); gl.uniform2f(u.dotOf, r * dpr, 2 * r * dpr + 4); gl.uniform1f(u.dt, dt);
        gl.drawArrays(gl.POINTS, 0, state.xyz.length / 6);
      },
    };
  }

  // ───────────────────────── the layer ─────────────────────────
  function layer(o) {
    const st = { mode: "off", names: true, paused: false, ms: 0, told: "", lacks: 0, timer: 0, tick: 0 };
    const got = {}, flying = {}, why = {};                     // group → { csv, at }; whether it is on its way; why it did not come
    let list = [], out = { high: 0, small: 0 }, V = null, dprNow = 1, taken = [], G = null, manyCv = null, topCv = null, picked = null, over = null, track = null, card = null;
    const calmQ = root.matchMedia ? root.matchMedia("(prefers-reduced-motion: reduce)") : null, calm = () => !!calmQ && calmQ.matches;
    const on = () => st.mode !== "off", hasNamed = () => st.mode === "named" || st.mode === "both", hasMany = () => st.mode === "starlink" || st.mode === "both";
    const groups = () => [...(hasNamed() ? ["stations", "weather", "science"] : []), ...(hasMany() ? ["starlink"] : [])];
    /** The moment drawn: the clock's own where the page shows the present, which it sets anew only every 15 s. */
    const live = () => Math.abs(st.ms - Date.now()) < 40e3, moment = () => (live() ? Date.now() : st.ms);
    /** Whether the page's moment is one that today's orbits can be used for. */
    const inReach = () => Math.abs(st.ms - Date.now()) < REACH;

    // ── what is asked for ──
    function pump() {
      if (st.paused || !on() || !st.ms || !inReach() || root.document.hidden) return;
      if (!S || !D) { if (Date.now() - st.lacks > 20e3) { st.lacks = 0; need().then(() => { st.lacks = 0; o.request(); }, () => { st.lacks = Date.now(); setTimeout(() => o.request(), 21e3); tell(); }); } return; }
      const rest = D.pause();
      for (const g of groups()) {
        if (flying[g] || (got[g] && Date.now() - got[g].at < D.KEEP) || (why[g] && Date.now() < why[g].until)) continue;
        flying[g] = new AbortController();
        D.load(g, { signal: flying[g].signal }).then((t) => {
          why[g] = got[g] && t.at === got[g].at ? { why: "same", until: Date.now() + 30 * MIN } : null;   // (an older answer that is used while CelesTrak rests)
          if (got[g] && t.at === got[g].at) return;
          got[g] = t;
          if (g === "starlink") many.take(t.csv);
          else { const n = D.named({ stations: got.stations && got.stations.csv, weather: got.weather && got.weather.csv, science: got.science && got.science.csv }); list = n.list.map(s => ({ ...s, at: new Float64Array(6), seen: false, x: 0, y: 0, side: 0, ring: { kind: "sat", name: s.name, sat: s.id } })); out = n.out; if (picked && !list.some(s => s.id === picked)) pick(null); }
        }).catch((e) => {
          if (e.why === "away") return;
          const p = D.pause(); why[g] = { why: e.why || "bad", until: Math.max(p ? p.until + 5000 : 0, Date.now() + (e.why === "offline" ? 20e3 : MIN)) };
          if (!e.why) console.warn("[satellites]", e);
        }).finally(() => { flying[g] = null; o.request(); tell(); });
      }
      clearTimeout(st.timer);
      const next = Math.min(...groups().map(g => (why[g] ? why[g].until : got[g] ? got[g].at + D.KEEP : Infinity)), rest ? rest.until : Infinity) - Date.now();
      if (Number.isFinite(next)) st.timer = setTimeout(() => o.request(), clamp(next + 1000, 5000, 2 * HOUR));
    }

    // ── Starlink: computed beside the page ──
    const many = (() => {
      let w = null, flock = null, n = 0, epochs = null, state = null, spare = null, busy = 0, ready = false, took = 0, broken = false;
      const done = (m) => {
        if (m.failed) { console.warn("[satellites]", m.failed); busy = 0; why.starlink = { why: "bad", until: Date.now() + HOUR }; return tell(); }
        if (m.n !== undefined) { n = m.n; epochs = m.epochs; ready = true; busy = 0; state = spare = null; tell(); return o.request(); }
        if (state) spare = state.xyz.buffer;
        state = { ms: m.ms, xyz: new Float32Array(m.buffer), lost: m.lost }; took = m.took; busy = 0; tell(); paintSoon();
      };
      /** Without a worker (a page from a folder, an old browser): the same here, a slice at a time. */
      function here(ms) {
        const xyz = new Float32Array(6 * n); let k = 0, lost = 0; const step = () => { const t = performance.now(); while (k < n && performance.now() - t < 5) { lost += flock.fill(ms, xyz, k, Math.min(n, k + 400)); k += 400; } if (k < n) setTimeout(step, 0); else done({ ms, buffer: xyz.buffer, lost, took: 0 }); };
        step();
      }
      return {
        take(csv) {
          ready = false; busy = performance.now();
          if (!w && !broken) try { w = WORKER && typeof Worker === "function" ? new Worker(WORKER) : null; if (w) { w.onmessage = (e) => done(e.data); w.onerror = () => { broken = true; w = null; if (got.starlink) many.take(got.starlink.csv); }; } } catch (e) { w = null; }
          if (w) w.postMessage({ csv });
          else setTimeout(() => { try { flock = S.Flock(csv); done({ n: flock.n, epochs: flock.epochs }); } catch (e) { done({ failed: e.message }); } }, 0);
        },
        /** Computed anew where the last ones are not of the moment: 15 s off at the clock's own pace, or at all where the time stands. */
        want(ms) { if (!ready || busy || (state && Math.abs(state.ms - ms) < (live() ? 15e3 : 1))) return; busy = performance.now(); const at = live() ? ms + 15e3 : ms; if (w) { const b = spare; spare = null; w.postMessage({ ms: at, buffer: b }, b ? [b] : []); } else here(at); },
        end() { if (w) { w.terminate(); w = null; } flock = state = spare = null; ready = false; busy = 0; n = 0; },
        get n() { return n; }, get epochs() { return epochs; }, get state() { return state; }, get took() { return took; }, get ready() { return ready; }, get worker() { return !!w; },
      };
    })();

    // ── drawing ──
    const add = () => {                                                                          // over the figure's canvas and what others have laid on it (js/weather-layer.js)
      let z = topCv || manyCv || o.after; while (z.nextElementSibling && z.nextElementSibling.tagName === "CANVAS") z = z.nextElementSibling;
      const c = document.createElement("canvas"); c.setAttribute("aria-hidden", "true"); c.className = "sl-cv"; c.style.cssText = "position:absolute;inset:0;pointer-events:none;display:none"; z.after(c); return c;
    };
    const show = (c, yes) => { if (c && (c.style.display !== "none") !== yes) c.style.display = yes ? "block" : "none"; };
    const hide = () => { clearTimeout(st.tick); st.tick = 0; V = null; show(manyCv, false); show(topCv, false); };
    const fit = (c) => { if (c.width !== o.after.width || c.height !== o.after.height) { c.width = o.after.width; c.height = o.after.height; } };
    /** What of the page lies over the figure: the view's own list, and at the present its lines, strip of time and key (js/now-globe.js). Measured twice a second at most. */
    let boxesOver = [], boxesAt = -1e9;
    function coversNow() {
      const now = performance.now(); if (now - boxesAt < 450) return boxesOver; boxesAt = now;
      const c = o.after.getBoundingClientRect(), of = (o.stage.closest && o.stage.closest("#stage")) || o.stage; boxesOver = (o.covers ? o.covers() : []).slice();
      for (const el of of.querySelectorAll(".ng-top, .ng-rows, .now-panel, .ng-strip, .ng-key, .ng-hemi, .ng-place")) { const r = el.getBoundingClientRect(); if (r.width > 1 && r.height > 1) boxesOver.push([r.left - c.left - 5, r.top - c.top - 4, r.right - c.left + 5, r.bottom - c.top + 4]); }
      return boxesOver;
    }
    let soon = 0;
    const paintSoon = () => { if (!soon && V) soon = requestAnimationFrame(() => { soon = 0; paint(); }); };

    function begin(ms) { if (!on()) return; st.ms = ms; pump(); tell(); }
    function draw(view, dpr, boxes) {
      if (!on() || st.paused || view.passing || !S || !inReach()) { hide(); if (card && !on()) pick(null); return; }
      V = view; dprNow = dpr; taken = boxes || [];
      if (!topCv) topCv = add();
      if (hasMany() && !manyCv) { manyCv = add(); topCv.before(manyCv); G = dots(manyCv); }
      paint();
    }
    /** One picture of both canvases at the moment. */
    function paint() {
      if (!V || root.document.hidden) return;
      const ms = moment(), t0 = performance.now();
      if (hasMany()) {
        many.want(ms);
        if (G && G.lost) { manyCv.remove(); manyCv = add(); topCv.before(manyCv); G = dots(manyCv); }
      }
      fit(topCv); show(topCv, true);
      const g = topCv.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, topCv.width, topCv.height); g.setTransform(dprNow, 0, 0, dprNow, 0, 0);
      const s = hasMany() ? many.state : null, dt = s ? (ms - s.ms) / 1000 : 0, carry = Math.abs(dt) <= 60 ? dt : 0, r = clamp(0.62 + V.r / 2600, 0.7, 1.7), a = st.mode === "both" ? 0.75 : 0.9;
      show(manyCv, !!s && !!G);
      if (s && G) { fit(manyCv); G.draw(s, V, dprNow, carry, r, a); }
      else if (s) spots(g, s, carry, r, a);                                                      // (no graphics card)
      if (hasNamed()) named(g, ms);
      st.took = performance.now() - t0;
      next();
    }
    /** The many on an ordinary canvas. */
    function spots(g, s, dt, r, a) {
      const { right: R, down: U, toward: T, sun } = V, b = s.xyz; g.fillStyle = INK.starlink;
      for (let k = 0; k < b.length; k += 6) {
        const p0 = b[k], p1 = b[k + 1], p2 = b[k + 2], pp = p0 * p0 + p1 * p1 + p2 * p2; if (pp < 0.5) continue;
        const f = 1 - 0.5 * dt * dt * (b[k + 3] ** 2 + b[k + 4] ** 2 + b[k + 5] ** 2) / pp, x0 = p0 * f + b[k + 3] * dt, x1 = p1 * f + b[k + 4] * dt, x2 = p2 * f + b[k + 5] * dt;
        const x = x0 * R[0] + x1 * R[1] + x2 * R[2], y = x0 * U[0] + x1 * U[1] + x2 * U[2], z = x0 * T[0] + x1 * T[1] + x2 * T[2]; if (z < 0 && x * x + y * y < 1) continue;
        const l = x0 * sun[0] + x1 * sun[1] + x2 * sun[2]; g.globalAlpha = a * (z < 0 ? 0.5 : 1) * (l < 0 && pp - l * l < 1 ? 0.5 : 1);
        g.fillRect(V.e[0] + V.r * x - r, V.e[1] + V.r * y - r, 2 * r, 2 * r);
      }
      g.globalAlpha = 1;
    }
    const six = new Float64Array(6), world = new Float64Array(6);
    /** A satellite over the globe at a moment: [x, y, z, and how it moves], or null where it cannot be said. */
    const whereIs = (sat, ms, to = world) => { if (Math.abs(ms - sat.start.el.epoch) > REACH || !S.at(sat.start, (ms - sat.start.el.epoch) / MIN, six)) return null; S.onGlobe(six, S.turn(ms), to, 0); return to; };
    const FONT = `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, sans-serif`;
    function named(g, ms) {
      const phone = V.W < 700, size = clamp(4.1 + V.r / 420, 4.6, 7.8) * (phone ? 0.92 : 1), boxes = [], covers = card && !card.hidden ? [...coversNow(), [card.offsetLeft - 2, card.offsetTop - 2, card.offsetLeft + card.offsetWidth + 2, card.offsetTop + card.offsetHeight + 2]] : coversNow();
      if (picked) drawTrack(g, ms);
      for (const s of list) {
        const p = whereIs(s, ms, s.at); s.seen = false; if (!p) continue;
        const x = dot(p, V.right), y = dot(p, V.down), z = dot(p, V.toward); if (z < 0 && x * x + y * y < 1) continue;
        s.x = V.e[0] + V.r * x; s.y = V.e[1] + V.r * y; if (s.x < -20 || s.y < -20 || s.x > V.W + 20 || s.y > V.H + 20) continue;
        const v = [p[3], p[4], p[5]], l = dot(p, V.sun);
        s.seen = true; s.turn = Math.atan2(dot(v, V.down), dot(v, V.right)); s.size = s.kind === "station" ? size * 1.45 : size; s.dim = Math.max(s.kind === "station" ? 0.82 : 0, (z < 0 ? 0.55 : 1) * (l < 0 && dot(p, p) - l * l < 1 ? 0.6 : 1));
        boxes.push([s.x - s.size, s.y - s.size, 2 * s.size, 2 * s.size, s]);
      }
      const lit = (s) => s.id === picked || s.id === over, all = list.filter(s => s.seen);
      for (const s of all.slice().reverse()) { g.globalAlpha = lit(s) ? 1 : s.dim; mark(g, s.x, s.y, s.turn, s.kind, s.size); }
      const p = picked && all.find(s => s.id === picked); g.globalAlpha = 1;
      if (p) { g.beginPath(); g.arc(p.x, p.y, p.size + 5, 0, TAU); g.lineWidth = 1.2; g.strokeStyle = "rgba(255,255,255,0.85)"; g.stroke(); }
      // the names: the stations and the best known first; each keeps to its side of the mark as long as there is room
      if (!st.names && !picked && !over) return;
      const least = V.r < 260 ? 8 : V.r < 700 ? 40 : 1e4, placed = [];
      g.font = `500 ${phone ? 10 : 10.5}px ${FONT}`; g.textBaseline = "middle"; g.lineJoin = "round";
      for (const s of all.sort((a, b) => lit(b) - lit(a) || a.rank - b.rank)) {
        if (!lit(s) && (!st.names || s.rank >= least)) continue;
        const w = s.wide || (s.wide = g.measureText(s.name).width), h = 11, d = s.size + (s.id === picked ? 9 : 4), sides = [[s.x + d, s.y - h / 2], [s.x - d - w, s.y - h / 2], [s.x - w / 2, s.y - d - h], [s.x - w / 2, s.y + d]];
        const free = ([x, y]) => x > 4 && y > 4 && x + w < V.W - 4 && y + h < V.H - 4 && ![...boxes, ...placed, ...taken].some(b => b[4] !== s && x < b[0] + b[2] && x + w > b[0] && y < b[1] + b[3] && y + h > b[1]) && !covers.some(b => x < b[2] && x + w > b[0] && y < b[3] && y + h > b[1]);
        let k = [s.side, 0, 1, 2, 3].find(k => free(sides[k])); if (k === undefined) {                                      // (no side is free: such a name is there all the same, where it hides the least)
          if (!lit(s) && s.kind !== "station") continue;
          const on = ([x, y], a, b, c, d) => Math.max(0, Math.min(x + w, c) - Math.max(x, a)) * Math.max(0, Math.min(y + h, d) - Math.max(y, b));
          const hides = sides.map((q) => [...placed, ...taken].reduce((n, b) => n + on(q, b[0], b[1], b[0] + b[2], b[1] + b[3]), 0) + 3 * covers.reduce((n, b) => n + on(q, ...b), 0) + (w * h - on(q, 4, 4, V.W - 4, V.H - 4)) * 9), least = Math.min(...hides);
          k = hides[s.side || 0] <= least + 40 ? s.side || 0 : hides.indexOf(least);
        }
        s.side = k; const [x, y] = sides[k]; placed.push(s.named = [x - 2, y - 1, w + 4, h + 2]);
        g.globalAlpha = lit(s) ? 1 : 0.35 + 0.6 * s.dim; g.lineWidth = 2.6; g.strokeStyle = "rgba(4,6,11,0.78)"; g.strokeText(s.name, x, y + h / 2); g.fillStyle = INK[s.kind]; g.fillText(s.name, x, y + h / 2);
      }
      g.globalAlpha = 1;
      if (card && !card.hidden) told(ms);
    }
    /** The way of the picked one over the ground: the last third of an orbit, and the next whole one. */
    function drawTrack(g, ms) {
      const s = list.find(s => s.id === picked); if (!s) return;
      const P = s.start.minutes * MIN, N = 150;
      if (!track || track.id !== picked || Math.abs(track.ms - ms) > 20e3) track = { id: picked, ms, pts: Array.from({ length: N + 1 }, (_, k) => { const f = -1 / 3 + 4 / 3 * k / N, p = whereIs(s, ms + f * P), l = p && Math.hypot(p[0], p[1], p[2]); return p ? [p[0] / l, p[1] / l, p[2] / l, f] : null; }) };
      g.lineWidth = 1.3; g.lineCap = "round"; g.strokeStyle = INK[s.kind];
      let was = null;
      for (const p of track.pts) {
        const z = p && dot(p, V.toward), q = p && z > 0.01 ? [V.e[0] + V.r * dot(p, V.right), V.e[1] + V.r * dot(p, V.down)] : null;
        if (was && q) { g.globalAlpha = (p[3] <= 0 ? 0.28 : 0.85 - 0.5 * p[3]) * clamp(z * 6, 0.2, 1); g.setLineDash(p[3] <= 0 ? [2, 4] : []); g.beginPath(); g.moveTo(was[0], was[1]); g.lineTo(q[0], q[1]); g.stroke(); }
        was = q;
      }
      g.setLineDash([]);
      const p = whereIs(s, ms), l = p && Math.hypot(p[0], p[1], p[2]);                            // (from it straight down to the ground)
      if (p && dot(p, V.toward) > 0) { const at = (k) => [V.e[0] + V.r * k * dot(p, V.right), V.e[1] + V.r * k * dot(p, V.down)], [a, b] = [at(1), at(1 / l)]; g.globalAlpha = 0.8; g.lineWidth = 1; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.beginPath(); g.arc(b[0], b[1], 1.8, 0, TAU); g.fillStyle = INK[s.kind]; g.fill(); }
      g.globalAlpha = 1;
    }
    /** The next picture: when the fastest has moved about a third of a pixel. Nothing moves where the time stands. */
    function next() {
      clearTimeout(st.tick); st.tick = 0;
      if (!V || !live() || root.document.hidden || (!(hasNamed() && list.length) && !(hasMany() && many.state))) return;
      st.tick = setTimeout(() => { st.tick = 0; if (HAND && unseen()) next(); else paintSoon(); }, calm() ? 5000 : clamp(0.35 / (0.0012 * V.r) * 1000, 40, 1500));
    }
    /** On a phone and an iPad nothing is drawn while the globe is scrolled away or something lies over all of it. */
    const unseen = () => { const [x, y] = V.e, r = V.r * 1.1; return root.HsoDevice.covered(o.after, [Math.max(0, x - r), Math.max(0, y - r), Math.min(V.W, x + r), Math.min(V.H, y + r)]); };
    /** There its canvases go a while after the layer was left. */
    let leave = 0;
    const rest = () => {
      clearTimeout(leave);
      if (HAND && (topCv || manyCv)) leave = setTimeout(() => {
        const off = !on() || st.paused, X = root.HsoDevice;
        if (manyCv && (off || !hasMany())) { X.letGo(manyCv); manyCv = G = null; }
        if (topCv && off) { X.letGo(topCv); topCv = null; }
      }, 20e3);
    };
    if (root.document) root.document.addEventListener("visibilitychange", () => { if (!root.document.hidden && on() && !st.paused) o.request(); });

    // ── the one that is clicked ──
    const hit = (x, y, far = 10) => { if (!V || !hasNamed()) return null; let best = null; for (const s of list) { if (!s.seen) continue; const d = Math.hypot(s.x - x, s.y - y); if (d < Math.max(far, s.size + 2) && (!best || d < best.d)) best = { d, s }; } return best && best.s; };
    /** What the pointer's own words say of it. */
    const title = (id) => { const s = list.find(s => s.id === id); if (!s) return ""; const p = whereIs(s, moment()); return p ? `${s.full} · ${Math.round((Math.hypot(p[0], p[1], p[2]) - 1) * S.GLOBE)} km up, approximately` : s.full; };
    const point = (id) => { if (over !== id) { over = id; paintSoon(); } };
    function pick(id, x, y) {
      const s = id ? list.find(s => s.id === id) : null;
      picked = s ? s.id : null; track = null;
      if (!s) { if (card) card.hidden = true; paintSoon(); return; }
      if (!card) {
        card = document.createElement("div"); card.className = "craft-card sat-card"; card.setAttribute("role", "dialog"); o.stage.appendChild(card);
        card.addEventListener("pointerdown", (e) => e.stopPropagation());
        card.addEventListener("click", (e) => { if (e.target.closest(".cc-x")) pick(null); });
      }
      card.setAttribute("aria-label", s.full); card.of = ""; pass = null; card.hidden = false; told(moment()); seat(s, x, y); paintSoon();
    }
    /** Places the card for a satellite, whose mark is at x, y (or where it was last drawn). */
    function seat(s, x, y) {
      st.seated = performance.now();
      const w = card.offsetWidth, h = card.offsetHeight, W = o.stage.clientWidth, H = o.stage.clientHeight; if (x === undefined) { x = s.seen ? s.x : W / 2; y = s.seen ? s.y : H / 2; }
      // beside it, where it hides the least of the page's own parts, and never over the satellite
      const in1 = (v, a, b) => clamp(v, 6, Math.max(6, a - b - 6)), hides = ([l, t]) => coversNow().reduce((n, b) => n + Math.max(0, Math.min(l + w, b[2]) - Math.max(l, b[0])) * Math.max(0, Math.min(t + h, b[3]) - Math.max(t, b[1])), x > l - 12 && x < l + w + 12 && y > t - 12 && y < t + h + 12 ? 1e6 : 0);
      const at = [[x + 20, y - 24], [x - 20 - w, y - 24], [x + 20, y - h + 24], [x - 20 - w, y - h + 24], [x - w / 2, y - h - 20], [x - w / 2, y + 20]];
      // where none of these is free, as on a phone: right under or over one of those parts, at either side or at the figure's edges
      const next = coversNow().flatMap(b => [b[3] + 4, b[1] - h - 4]).filter(t => t > 6 && t < H - h - 6).flatMap(t => [x + 20, x - 20 - w, 6, W - w - 6].map(l => [l, t]));
      const [l, t] = [...at, ...next].map(([l, t]) => [in1(l, W, w), in1(t, H, h)]).map((p, k) => [p, hides(p), k < at.length ? k / 10 : 1 + Math.abs(p[1] + h / 2 - y)]).sort((a, b) => a[1] - b[1] || a[2] - b[2])[0][0];
      card.style.left = `${Math.round(l)}px`; card.style.top = `${Math.round(t)}px`;
    }
    root.document.addEventListener("keydown", (e) => { if (e.key === "Escape" && picked && !root.document.querySelector("dialog[open]")) { e.stopPropagation(); pick(null); } }, true);   // (before the page's own Esc: one key closes one thing)
    let pass = null;
    /** The card's lines, set anew where they have changed (once a second at most). */
    function told(ms) {
      const s = list.find(s => s.id === picked), key = `${picked}|${Math.floor(ms / 1000)}`; if (!s || card.of === key) return; card.of = key;
      const el = s.start.el, q = Math.abs(ms - el.epoch) <= REACH && S.at(s.start, (ms - el.epoch) / MIN, six) ? S.place(six, ms) : null, off = Math.abs(ms - el.epoch) / DAY, row = (k, v) => `<p class="cc-k"><span>${k}</span><b>${v}</b></p>`;
      const spot = s.kind === "station" && o.place ? o.place() : null;
      if (spot && (!pass || pass.id !== s.id || pass.lat !== spot.lat || pass.lon !== spot.lon || (pass.end && ms > pass.end) || ms < pass.at - 5 * MIN || ms > pass.at + HOUR)) pass = { id: s.id, lat: spot.lat, lon: spot.lon, at: ms, ...(nextPass(s, spot, ms) || {}) };
      const html = `<div class="cc-h">${svg(s.kind)}<b>${esc(s.full)}</b><span></span><button type="button" class="cc-x" aria-label="Close">×</button></div>
        <p class="sc-w">${esc(s.says || `A ${WORD[s.kind]}.`)}${s.launched && s.id !== 25544 && s.id !== 48274 ? ` Launched in ${s.launched}.` : ""}</p>
        ${q ? row("Height", `${Math.round(q.h).toLocaleString("en-US")} km`) + row("Speed", `${q.v.toFixed(2)} km/s`) + row("Over", `${Math.abs(q.lat).toFixed(1)}°${q.lat >= 0 ? "N" : "S"} ${Math.abs(q.lon).toFixed(1)}°${q.lon >= 0 ? "E" : "W"}`) : ""}${row("One orbit", `${s.start.minutes.toFixed(0)} min`)}${row("Orbit data", `${day(el.epoch)}, ${hm(el.epoch)} UTC`)}
        ${s.with.length ? `<p class="cc-n">At the station: ${esc(s.with.join(", "))}.</p>` : ""}${spot ? `<p class="cc-n">${pass.max === undefined ? `In the next day it does not rise higher than ${HIGH}° above the horizon at ${esc(spot.name || "your place")}.` : `Next over ${esc(spot.name || "your place")}: ${hm(pass.start)} to ${hm(pass.end)} UTC, ${pass.max < HIGH + 0.5 ? `${HIGH}°` : `${HIGH}° to ${Math.round(pass.max)}°`} above the horizon, ${pass.dark ? pass.lit ? "in sunlight, against a dark sky" : "in the Earth's shadow" : "in a bright sky"}.`}</p>` : ""}
        <p class="cc-n">The place is approximate. It is computed from that orbit data${off > OLD / DAY ? `, which is ${Math.round(off)} days from this moment, so it can be far off` : ""}.</p>`;
      if (card.html !== html) { const had = card.contains(document.activeElement); card.html = html; card.innerHTML = html; if (had) card.querySelector(".cc-x").focus(); }
      const x = s.x - card.offsetLeft, y = s.y - card.offsetTop; if (s.seen && x > -6 && y > -6 && x < card.offsetWidth + 6 && y < card.offsetHeight + 6 && performance.now() - st.seated > 900) seat(s);   // (it went on below its own card)
    }
    /** The next time in a day that it stands HIGH degrees or more over a place's horizon → { start, end, max (°), dark: the Sun 6° or more below the horizon there, lit: the satellite in sunlight } */
    function nextPass(s, { lat, lon }, ms) {
      const a = lat * DEG, b = lon * DEG, up = [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)], p = new Float64Array(6), high = (t) => { if (!whereIs(s, t, p)) return -90; const d = [p[0] - up[0], p[1] - up[1], p[2] - up[2]]; return Math.asin(dot(d, up) / Math.hypot(d[0], d[1], d[2])) / DEG; };
      let start = 0, max = -90, best = 0;
      for (let t = ms; t < ms + DAY || start; t += 20e3) { const h = high(t); if (h >= HIGH) { if (!start) start = t; if (h > max) { max = h; best = t; } } else if (start) { for (let q = best - 20e3, to = best + 20e3; q <= to; q += 1e3) { const h = high(q); if (h > max) { max = h; best = q; } } high(best); const sun = sunAt(best), l = dot(p, sun); return { start, end: t, max, dark: dot(up, sun) < -0.1045, lit: !(l < 0 && dot(p, p) - l * l < 1) }; } }
      return null;
    }
    /** The Sun's direction, Earth-fixed (the Astronomical Almanac's low-precision formula, right to 0.01°). */
    function sunAt(ms) {
      const n = ms / DAY - 10957.5, L = (280.46 + 0.9856474 * n) * DEG, g = (357.528 + 0.9856003 * n) * DEG, l = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG, e = (23.439 - 4e-7 * n) * DEG, x = Math.cos(l), y = Math.cos(e) * Math.sin(l), t = S.turn(ms);
      return [Math.cos(t) * x + Math.sin(t) * y, Math.cos(t) * y - Math.sin(t) * x, Math.sin(e) * Math.sin(l)];
    }

    // ── words ──
    const WHY = { refused: "CelesTrak refused the request. It gives an answer once in two hours to an address.", busy: "CelesTrak is overloaded.", silent: "CelesTrak does not answer.", offline: "There is no connection to the internet.", bad: "What came from CelesTrak could not be read." };
    /** Why a group did not come, and for the first three when the page asks again. */
    const whyNot = ({ why, until }) => `${WHY[why] || WHY.bad}${["refused", "busy", "silent"].includes(why) ? ` The page asks again after ${day(until) === day(Date.now()) ? "" : `${day(until)}, `}${hm(until)} UTC.` : ""}`;
    /** What the present state is, for the card and the key; null while the layer is off. */
    function info() {
      if (!on()) return null;
      const far = !!st.ms && !inReach(), use = groups(), no = use.map(g => (!got[g] && why[g]) || null).find(Boolean) || null, bad = no && no.why, loading = !far && !bad && (use.some(g => !got[g]) || (hasMany() && !!got.starlink && !many.state));
      const times = [...(hasNamed() ? list.map(s => s.start.el.epoch) : []), ...(hasMany() && many.epochs ? [many.epochs[1]] : [])].sort((a, b) => a - b), mid = times[times.length >> 1], ages = mid ? Math.abs(st.ms - mid) : 0, says = [];
      const there = hasNamed() && !far ? list.filter(s => Math.abs(st.ms - s.start.el.epoch) <= REACH) : [];       // (the tables also hold a few whose last orbit is older than that)
      if (st.lacks) says.push("This part of the page did not load.");
      else if (far) says.push("Satellites are drawn within seven days of today. For another time CelesTrak has no orbits.");
      else if (no) says.push(whyNot(no));
      else if (ages > OLD) says.push(`This moment is ${Math.round(ages / DAY)} days from the orbits' date. The lowest, such as Tiangong, can be some hundred kilometers from their marks.`);
      return { mode: st.mode, names: st.names, named: there.length, older: hasNamed() && !far ? list.length - there.length : 0, starlink: hasMany() && !far ? many.n - (many.state ? many.state.lost : 0) : 0, high: out.high, small: out.small, loading, far, bad, say: says.join(" "), ms: st.ms,
        from: mid ? `CelesTrak's orbits, about ${agoWords(Date.now() - mid)} old.` : "", kinds: KINDS.filter(k => hasNamed() && list.some(s => s.kind === k)), list: there.map(s => ({ id: s.id, name: s.name, full: s.full, kind: s.kind })), picked };
    }
    const agoWords = (d) => { const h = Math.max(1, Math.round(d / HOUR)); return h < 48 ? `${h} hour${h === 1 ? "" : "s"}` : `${Math.round(h / 24)} days`; };
    function tell() { const i = info(), k = i ? JSON.stringify([i.mode, i.names, i.named, i.starlink, i.loading, i.say, i.from, i.picked]) : ""; if (k !== st.told) { st.told = k; root.dispatchEvent(new CustomEvent("hso-satellites")); } }

    const quiet = () => { for (const g of Object.keys(flying)) if (flying[g]) flying[g].abort(); clearTimeout(st.timer); };
    function set(p) {
      const before = st.mode;
      if (MODES.includes(p.mode)) st.mode = p.mode;
      if (typeof p.names === "boolean") st.names = p.names;
      if (!hasNamed()) { if (picked) pick(null); over = null; }
      if (!on()) { quiet(); hide(); }
      if (!hasMany() && manyCv) { show(manyCv, false); many.end(); delete got.starlink; }           // (its answer stays in the browser: on again, it is there without a request)
      if (on() || before !== "off") o.request();
      rest(); tell();
    }
    /** Another view is on, or views are only being passed: nothing is asked for and nothing moves. */
    function pause(p) { if (st.paused === p) return; st.paused = p; rest(); if (p) { quiet(); hide(); if (picked) pick(null); over = null; } else if (on()) o.request(); }

    return {
      get on() { return on(); }, get state() { return st; }, set, pause, begin, draw, hit, title, point, pick, info,
      /** From the card's list: the satellite's card, and where to turn the globe to see it: { lat, lon }. */
      find(id) { const s = list.find(s => s.id === id), p = s && whereIs(s, moment()), l = p && Math.hypot(p[0], p[1], p[2]); return p ? { lat: Math.asin(p[2] / l) / DEG, lon: Math.atan2(p[1], p[0]) / DEG } : null; },
      /** For the checks and the measurements. */
      get inside() { return { got, flying, why, get list() { return list; }, many, get G() { return G; }, manyCv, topCv, paint, nextPass, sunAt, moment, whereIs }; },
    };
  }

  root.SatellitesLayer = { layer, MODES, KINDS, WORD, INK, svg, REACH };
})(typeof window === "undefined" ? globalThis : window);

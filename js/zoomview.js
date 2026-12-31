/* Zooming through from view to view on the HSO screen: past the end of its range a view hands over to the next one, out from LEO to
 * the Interstellar view, and in to what is under the pointer (user request, 2026-12-22). The rules are in js/zoomthrough.js. Here: what a zoom
 * is about and leads to (aim), one zoom step (zoom), the change (pass), the camera on its way (camera, asked by hsoview.js project()), the
 * circles of distance on the long ways (drawWay), the line under the view buttons, and the keys.
 *
 * Only on the page that has the switch for it in its View panel (show.zoomThrough), and with the switch off nothing here is asked.
 *
 * `V` is what hsoview.js gives of itself (its object there names each part): its camera, its views, its marks and its loading. Nothing here
 * draws a view, and nothing in hsoview.js decides about a change.
 *
 *   zoom()  →  gate.step()  →  V.setZoom …            a step inside a view's range
 *                          →  hint                    at its end
 *                          →  pass() → glide → end()  through: two views are drawn, one over the other, until the new one stands alone
 */
(function (root) {
  "use strict";
  const ZT = root.ZoomThrough, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), DEG = Math.PI / 180;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const mul = (M, v) => [0, 3, 6].map(i => M[i] * v[0] + M[i + 1] * v[1] + M[i + 2] * v[2]);             // Earth-fixed to GSE (hsoview.js frameAt)
  const turned = (M, v) => [0, 1, 2].map(j => M[j] * v[0] + M[3 + j] * v[1] + M[6 + j] * v[2]);            // the other way
  const PLANETS = ["mercury", "mars", "jupiter"], isPlanet = (k) => PLANETS.includes(k);
  const REST = 300;                                         // ms without movement until a view counts as come to: it is told, and loads
  const TURN_BACK = 0.04;                                   // ln the other way that turns a change back: 20 px of scrolling

  function create(V) {
    const gate = ZT.gate(), view = V.view, leoCam = V.leoCam;
    let glide = null;                                       // the change being drawn
    let passing = false, changed = false, restT = 0;        // views are only being passed: nothing is loaded and nobody is told; whether the view has changed since anybody was
    let held = null;                                        // what the gesture going on is about
    let came = null;                                        // where the pointer was as a zoom out left a body's view, and that body: { x, y, body }
    let owed = null, lastT = -1e9;                          // a notch's or a key's zoom, still being applied; when the last step was
    const linked = () => V.linked();
    const reduced = () => !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches);

    // ── what a zoom is about, and what it leads to ──
    /** The camera asked for so far: several zoom steps can land between two redraws, and V.P is a redraw's. */
    function camNow() {
      const f = V.framing(), b = V.axes(), mid = V.mid(V.rung);
      return { scale: f.scale, c: f.c, b, mid, pt: (w) => { const q = [w[0] - f.c[0], w[1] - f.c[1], (w[2] || 0) - f.c[2]]; return [mid[0] + dot(q, b.right) * f.scale, mid[1] + dot(q, b.down) * f.scale]; } };
    }
    /** Whether the point under (x, y) would be on the figure in view k at its own framing. */
    function inOwnFrame(k, cam, x, y) {
      const P = V.P, f = V.own(k), u = (x - cam.mid[0]) / cam.scale, v = (y - cam.mid[1]) / cam.scale;
      const w = f.c.map((c, i) => cam.c[i] + cam.b.right[i] * u + cam.b.down[i] * v - c);
      return Math.abs(dot(w, cam.b.right)) * f.scale <= P.W / 2 && Math.abs(dot(w, cam.b.down)) * f.scale <= V.figH() / 2;
    }
    /** The spacecraft's mark nearest (x, y) within `reach` px, where the camera asked for has it: { d, q }, or null. */
    function craftNear(cam, x, y, reach) {
      const P = V.P;
      let best = null;
      for (const m of V.marks()) {
        const u = (m.q[0] - P.ox) / P.scale, v = (m.q[1] - P.oy) / P.scale;   // (the marks are the last redraw's)
        const q = cam.pt(P.c.map((c, i) => c + P.basis.right[i] * u + P.basis.down[i] * v)), d = Math.hypot(q[0] - x, q[1] - y);
        if (d <= reach && (!best || d < best.d)) best = { d, q };
      }
      return best;
    }
    /** A zoom at (x, y), + in or − out: the point it is about, the factor it stops at (`end`), and the view past that (`to`). In: a small body
     *  within reach of the pointer is zoomed about itself, so that it is still under the pointer 40× on: the nearest one drawn, be it a
     *  spacecraft or a body with a view of its own. `body` names the one with a view. A pinch goes to a body with a view of its own unless it is right on a
     *  spacecraft: its middle is not as sure as a pointer. */
    function aim(dir, x, y, touch) {
      const P = V.P, rung = V.rung, cam = camNow(), [lo, hi] = V.range(rung), near = ZT.NEAR.includes(rung), a = { x, y, end: dir > 0 ? hi : lo, to: null, body: null };
      const reach = touch ? ZT.REACH.touch : ZT.REACH.mouse, first = touch ? 10 : Infinity;
      if (dir < 0) {
        const to = near ? "sun" : ZT.OUT[rung];
        if (near) a.end = V.range("l1")[0] * V.own("l1").scale / V.own(rung).scale;   // the three are one drawing: they end where L1 does
        if (to && V.has(to)) a.to = to;
        return a;
      }
      const nearest = (list) => { let best = null; for (const [body, to, w] of list) { if (!w || !V.has(to)) continue; const q = cam.pt(w), d = Math.hypot(q[0] - x, q[1] - y); if (d <= reach && (!best || d < best.d)) best = { d, q, to, body }; } return best; };
      if (near) {
        const e = cam.pt([0, 0, 0]), d = Math.hypot(e[0] - x, e[1] - y), r = V.earthR(cam.scale) * cam.scale, c = craftNear(cam, x, y, Math.min(reach, first));
        // (nearer than the Earth's disc, or right under the pointer in front of it)
        if (c && (c.d < d - r || (c.d < 7.5 && c.d < d))) { a.x = c.q[0]; a.y = c.q[1]; }
        else if (d <= Math.max(reach, r)) {
          if (r < reach) { a.x = e[0]; a.y = e[1]; }
          a.to = "leo"; a.body = "earth"; a.end = earthEnd(rung);
        } else if (came && came.body === "earth" && ZT.stays(came, x, y, touch)) Object.assign(a, { to: "leo", body: "earth", end: earthEnd(rung), reel: true });
        else a.end = bare(cam, x, y, a.end, r);
      } else if (rung === "sun") {
        const best = nearest([["earth", "l1", [0, 0, 0]], ...PLANETS.map(k => [k, k, V.onSun(k)])]), c = craftNear(cam, x, y, Math.min(reach, first));
        const back = came && came.body !== "sun" && !best && ZT.stays(came, x, y, touch) && (came.body === "earth" ? "l1" : came.body);
        if (back && V.has(back)) Object.assign(a, { to: back, body: came.body, end: 10, reel: true });
        // (MAVEN is drawn on Mars itself, to the last digit: a craft has to be clearly the nearer of the two)
        else if (c && (!best || c.d < best.d - 4)) { a.x = c.q[0]; a.y = c.q[1]; }
        else if (best) Object.assign(a, { x: best.q[0], y: best.q[1], to: best.to, body: best.body, end: 10 });
        else if (sign && Math.abs(x - sign.x) <= Math.max(sign.w, reach) && Math.abs(y - sign.y) <= Math.max(14, reach)) Object.assign(a, { to: sign.to, body: sign.to, end: 10, reel: true });
        else a.end = bare(cam, x, y, a.end, 0);
      } else if (rung === "interstellar") {
        // the Sun, or Jupiter, which the Sun view has too: it opens wide enough for the two of them then
        const best = nearest([["sun", "sun", [V.AU, 0, 0]], ["jupiter", "sun", V.has("jupiter") && V.farJupiter()]]);
        if (best) Object.assign(a, { x: best.q[0], y: best.q[1], to: "sun", body: best.body });
        else if (inOwnFrame("sun", cam, x, y)) { a.to = "sun"; a.body = "sun"; }
        else if (ZT.stays(came, x, y, touch)) Object.assign(a, { to: "sun", body: "sun", reel: true });   // (the Sun view was left here: back to it, wherever the heliosphere has the Sun)
      }
      return a;
    }
    /** The zoom of a near view at which the Earth is as large as the LEO view has it. */
    const earthEnd = (rung) => V.own("leo").scale * Math.min(1, V.range("leo")[0]) / V.own(rung).scale;   // (the present's globe as small as it gets)
    /** The end of a zoom in on an empty place: the nearest thing drawn stays on the figure (js/zoomthrough.js, deepest). r: px of the Earth's disc. */
    function bare(cam, x, y, most, r) {
      const far = (w, less = 0) => { if (!w) return Infinity; const q = cam.pt(w); return Math.max(1, Math.hypot(q[0] - x, q[1] - y) - less); }, c = craftNear(cam, x, y, Infinity);
      const d = Math.min(far([0, 0, 0], r), c ? Math.max(1, c.d) : Infinity, ...(V.rung === "sun" ? [far([V.AU, 0, 0]), ...PLANETS.map(k => far(V.onSun(k)))] : []));
      return ZT.deepest(V.zoomOf(V.rung), d, 0.42 * Math.min(V.P.W, V.figH()), ZT.BARE[V.rung] || 4, most);
    }
    /** The place on the screen of a body that a zoom can be about, with the camera asked for. */
    const placeOf = (body) => camNow().pt(body === "earth" ? [0, 0, 0] : body === "sun" ? [V.AU, 0, 0] : V.rung === "interstellar" ? V.farJupiter() : V.onSun(body));
    /** aim(), but a gesture that has begun about a body stays with it as long as the pointer has not left it: the middle of a pinch wanders, and
     *  so does a hand. */
    function aimHeld(dir, x, y, touch, fresh) {
      const h = held;
      if (h && (!fresh || h.reel) && h.dir === dir && h.rung === V.rung && Math.hypot(x - h.x, y - h.y) <= (touch ? 90 : ZT.REACH.mouse)) {
        if (h.reel) return { x: h.x, y: h.y, end: h.to === "leo" ? earthEnd(V.rung) : h.to === "sun" ? V.range(V.rung)[1] : 10, to: h.to, body: h.body, reel: true };   // (and with the next gesture too: the body may still be on its way here)
        if (h.body && !h.large) { const q = placeOf(h.body), a = aim(dir, q[0], q[1], touch); if (a.body === h.body) return a; }
      }
      const a = aim(dir, x, y, touch);
      held = { dir, x, y, rung: V.rung, to: a.to, body: a.body, reel: a.reel, large: a.body && a.x === x && a.y === y && !a.reel };   // (large: under the pointer as a disc, so zoomed about the pointer)
      return a;
    }

    // ── a zoom inside a view ──
    /** The ground under (x, y) where a view has the Earth as a disc of r px about `mid`: { e: its direction, Earth-fixed, at: its place
     *  on the screen, on: whether the disc is under the pointer at all (else the nearest place on its rim) }. */
    function groundAt(x, y, mid, r, b) {
      const l = Math.hypot(x - mid[0], y - mid[1]) / r, k = (l > 0.98 ? 0.98 / l : 1) / r, u = (x - mid[0]) * k, v = (y - mid[1]) * k, w = Math.sqrt(1 - u * u - v * v);
      return { e: turned(V.earthFixed(), [0, 1, 2].map(i => b.right[i] * u + b.down[i] * v + b.toward[i] * w)), at: [mid[0] + u * r, mid[1] + v * r], on: l <= 1 };
    }
    /** Turns the LEO camera, north up, so that the ground `e` is at (x, y) at the zoom it has. `R`: its distance from the Earth's center [R_E]. */
    function leoOver(e, x, y, R = 1) {
      const m = V.mid("leo"), r = V.zoomOf("leo") * V.own("leo").scale * R, cam = ZT.over(Math.asin(clamp(e[2], -1, 1)), Math.atan2(e[1], e[0]), (x - m[0]) / r, -(y - m[1]) / r);
      leoCam.lat = cam.lat / DEG; leoCam.lon = cam.lon / DEG;
    }
    /** Zooms by `mult` about (x, y), whatever the range: the point under it stays under it. (On the LEO view the ground, as in Helios:
     *  it zoomed about the middle of the globe, and a place come to from the Magnetosphere view ran off the screen.) */
    function zoomBy(mult, x, y) {
      const rung = V.rung, f = V.framing(), b = V.axes(), m = V.mid(rung);
      if (rung === "leo") {
        const R = V.radiusAt(x, y), g = groundAt(x, y, m, f.scale * R, b);   // (a station's mark is drawn 110 km up, with the aurora: at 8× up to 20 px from its ground)
        V.setZoom("leo", V.zoomOf("leo") * mult);
        if (V.letGo(g.on && mult > 1) && g.on) leoOver(g.e, x, y, R);   // (the present's globe keeps its night side in front until one zooms in on a place)
        return;
      }
      const k = 1 / f.scale - 1 / (f.scale * mult), d = V.focus[rung] || [0, 0, 0];
      V.focus[rung] = d.map((v, i) => v + (b.right[i] * (x - m[0]) + b.down[i] * (y - m[1])) * k);
      V.setZoom(rung, V.zoomOf(rung) * mult);
    }
    /** Magnetosphere, Moon and L1 are one drawing: zoomed past one's range the picture is the next one's. Out at the end of the
     *  range; in once the next is at its own framing and has the pointer in it, half that again so that it cannot flip. */
    function rename(dir, x, y) {
      for (let n = 0; n < 2; n++) {
        const i = ZT.NEAR.indexOf(V.rung);
        if (i < 0) return;
        const cam = camNow(), out = (j) => Math.max(V.range(ZT.NEAR[j])[0] * V.own(ZT.NEAR[j]).scale, V.own(ZT.NEAR[j + 1]).scale);   // where view j hands over outward
        let key = null;
        if (dir < 0 && i < 2 && cam.scale <= out(i) * (1 + 1e-9)) key = ZT.NEAR[i + 1];
        if (dir > 0 && i > 0 && cam.scale >= Math.max(V.own(ZT.NEAR[i - 1]).scale, 1.5 * out(i - 1)) * (1 - 1e-9) && inOwnFrame(ZT.NEAR[i - 1], cam, x, y)) key = ZT.NEAR[i - 1];
        if (!key) return;
        const f = V.own(key), was = V.rung, at = V.mid(key), dx = (at[0] - cam.mid[0]) / cam.scale, dy = (at[1] - cam.mid[1]) / cam.scale;   // (L1 stands beside the present's open panel, the others in the middle)
        V.setZoom(was, 1); delete V.focus[was];             // the view left goes back to its own framing
        V.setZoom(key, cam.scale / f.scale); V.focus[key] = cam.c.map((v, k) => v + cam.b.right[k] * dx + cam.b.down[k] * dy - f.c[k]);
        if (held) held.rung = key;
        moved(key);
      }
    }
    /** The view is `key` by zooming: its button follows at once; the rest of the page is told, and what it needs is loaded, once it stands still. */
    function moved(key) {
      V.show(key);
      hint(null);
      changed = true;
      V.passed(key);
      restSoon();
    }
    /** Views are being passed until nothing has moved for REST ms. */
    function restSoon() {
      passing = true;
      clearTimeout(restT);
      restT = setTimeout(() => {
        if (glide) return restSoon();
        passing = false;
        if (changed) { changed = false; V.told(V.rung); }
        V.sync(); V.redraw();
      }, REST);
    }
    /** Applies ln of zoom about a's point. A body that is off the figure (a.reel) comes in to the pointer on the way: its distance from it falls as the
     *  scale to the power −3.5, so that it is there well before the view's end. */
    function apply(ln, a, dir) {
      const m = Math.exp(ln);
      let { x, y } = a;
      if (a.reel && Math.abs(m - 1) > 1e-9) {
        const j = placeOf(a.body), k = Math.pow(m, -3.5);
        x = (a.x + (j[0] - a.x) * k - m * j[0]) / (1 - m); y = (a.y + (j[1] - a.y) * k - m * j[1]) / (1 - m);   // the point about which m takes it there
      }
      zoomBy(m, x, y);
      rename(dir, a.x, a.y);
      V.quick(); V.sync(); V.redraw();
    }
    /** A mouse wheel's notch and a key's press are a step of a fifth or a quarter, and so can a scroll's be after the page has stood still. Applied at once
     *  the picture jumps, so they take about 0.15 s. */
    function smoothly(ln, a, dir) {
      if (reduced()) return apply(ln, a, dir);
      if (owed && owed.dir !== dir) owed = null;
      if (owed) { owed.ln += ln; owed.a = a; return; }
      const me = owed = { ln, a, dir, last: performance.now() };
      const step = (now) => {
        if (owed !== me) return;
        const part = Math.abs(me.ln) < 0.002 ? 1 : 1 - Math.exp(-clamp(now - me.last, 0, 50) / 45), q = me.ln * part;
        me.last = now; me.ln -= q;
        if (part === 1) owed = null;
        const at = me.a.body && !me.a.reel && held && !held.large && held.body === me.a.body && held.rung === V.rung ? placeOf(me.a.body) : null;   // (the body stays where it is, whatever has moved since)
        if (q) apply(q, at ? Object.assign({}, me.a, { x: at[0], y: at[1] }) : me.a, dir);
        if (owed === me) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    /** What is left of it, at once. */
    function settle() { const o = owed; owed = null; if (o && o.ln) apply(o.ln, o.a, o.dir); }

    /** One zoom step: in ln, + in, at (x, y) on the figure (its middle, where they are not given). `t`: the event's own time; `begin`: a new gesture, as far as the event says. */
    function zoom(ln, x, y, kind, { t = performance.now(), begin = false } = {}) {
      const dir = Math.sign(ln), P = V.P;
      if (!dir || !P) return;
      if (begin) gate.begin();
      if (glide) {                                         // on its way: more of the same is dropped, the other way turns it back
        const r = gate.step({ t, ln, kind, busy: true });
        if (dir === -glide.dir && !r.coasting && (glide.back += Math.abs(ln)) > TURN_BACK) pass(glide.left.key, dir, x, y, { back: glide.left });
        return;
      }
      const touch = kind === "touch", coarse = kind === "notch" || kind === "key" || (kind === "wheel" && Math.abs(ln) > 0.06 && t - lastT > 50);   // (Safari does not say which scroll is a mouse wheel's)
      lastT = t;
      if (owed && !coarse) settle();
      const mid = V.mid(V.rung), a = aimHeld(dir, x ?? mid[0], y ?? mid[1], touch, gate.fresh({ t, ln, kind }));
      const left = owed && owed.dir === dir ? Math.abs(owed.ln) : 0;
      const room = Math.max(0, dir * Math.log(a.end / V.zoomOf(V.rung)) - left), r = gate.step({ t, ln, room, next: a.to, kind });
      if (passing) restSoon();                             // (also while the scroll stands at the end of a view on the way: that is not a rest)
      if (r.use) (coarse ? smoothly : apply)(r.use, a, dir);
      if (r.go) { settle(); pass(a.to, dir, a.x, a.y, { body: a.body }); }
      else if (r.hint) { V.ahead(a.to); hint(ZT.hint(dir, a.to), r.push); } else if (r.use) hint(null);
    }

    // ── the change ──
    /** Where the camera has to look for the point `w` of view `k` to be at (x, y): its center, as far from the screen as the view's own is
     *  (what is behind a globe is told by that depth). */
    function centerFor(k, w, [x, y], scale, b) {
      const m = V.mid(k), c0 = V.own(k).c, dx = (x - m[0]) / scale, dy = (y - m[1]) / scale, dz = dot(w, b.toward) - dot(c0, b.toward);
      return w.map((v, i) => v - b.right[i] * dx - b.down[i] * dy - b.toward[i] * dz);
    }
    /** Goes to view `to` from where the zoom stands: at the same scale, the body the two share where it is on the screen, and on
     *  from there to the view's own framing. `back`: the camera of the view just left, for a change that is turned back; `body`: what the zoom was about. */
    function pass(to, dir, x, y, { back = null, body = null } = {}) {
      const mix0 = glide ? 1 - glide.mix : 0;
      if (dir < 0 && !back) came = V.rung === "sun" ? (ZT.stays(came, x, y) ? came : { x, y, body: "sun" }) : { x, y, body: isPlanet(V.rung) ? V.rung : "earth" };
      V.settle();                                           // the camera asked for: a redraw may not have come round to it yet
      const from = V.rung, was = V.P, turning = V.still(), left = { key: from, f: V.zoomOf(from), d: V.focus[from], lat: leoCam.lat, lon: leoCam.lon, az: view.az, tilt: view.tilt, before: V.tiltBefore };
      // the body both views have, in the one's units and the other's: the Earth, the Sun, or a planet, a dot on the Sun view and the middle of its own
      // turns: whose axes are not the Sun view's, and whether the change goes into them (1) or out of them (−1); null: the two have the same, and the camera does not turn
      let a = () => [0, 0, 0], b = a, ratio = V.unitKm(to) / V.unitKm(from), turns = null;
      if (isPlanet(to)) { const w = V.onSun(to); a = () => w; turns = [to, 1]; }
      if (isPlanet(from)) { const w = V.onSun(from); b = () => w; turns = [from, -1]; }
      if (from === "interstellar" || to === "interstellar") { a = b = () => [V.AU, 0, 0]; turns = ["interstellar", to === "interstellar" ? 1 : -1]; }
      V.setZoom(from, 1); delete V.focus[from];             // the view left goes back to its own framing
      if (back) {                                           // the view just left, as it was
        V.setZoom(to, back.f); if (back.d) V.focus[to] = back.d; else delete V.focus[to];
        leoCam.lat = back.lat; leoCam.lon = back.lon; view.az = back.az; view.tilt = back.tilt; V.tiltBefore = back.before;
      } else { V.setZoom(to, 1); delete V.focus[to]; }
      if (from === "leo" || to === "leo") turns = ["leo", 1];   // (one scale and one Earth in both, at the same axes: hsoview.js earthR)
      if (to === "leo" && !back && !V.kept) {               // over the ground under the pointer, which stays there while the globe turns north up
        V.setZoom("leo", clamp(was.scale / V.own("leo").scale, ...V.range("leo")));
        const re = V.earthR(was.scale), g = groundAt(x, y, was.earth, re * was.scale, was.basis);
        leoOver(g.e, ...g.at);
        b = () => mul(V.earthFixed(), g.e); a = () => b().map(v => v * re);
      }                                                     // (the present's globe has a place and a side of its own: there the two have the Earth's center in common)
      if (!back && to === "interstellar" && view.tilt < 0.35) { V.tiltBefore = [view.az, view.tilt]; view.tilt = 62 * DEG; }   // as setRung has it
      if (!back && from === "interstellar" && V.tiltBefore) { [view.az, view.tilt] = V.tiltBefore; V.tiltBefore = null; }
      if (!turns && turning) turns = [to, 1];               // (a preset's turn had not come to its end)
      held = owed = null;
      moved(to);
      if (!back && to === "sun" && (from === "jupiter" || body === "jupiter")) openOnTwo("jupiter");
      if (reduced()) glide = null;                          // a cut, to the view's own framing
      else {
        const s0 = was.scale * ratio, s1 = V.framing().scale, basis0 = turns && axesOf(turns[0], was.basis, turns[1]), inner = dir > 0 ? to : from, q0 = was.pt(a());
        // the inner view shows from an eighth of its own size, or its planet from 3 px across the middle, and stands alone from half, or 12 px
        const s = V.own(inner).scale * (dir > 0 ? 1 : ratio), px = isPlanet(inner) ? (dir > 0 ? 1 : ratio) : Infinity;
        glide = { from, to, dir, left, back: 0, u: 0, last: null, ms: ZT.duration(Math.log(s1 / s0), basis0 ? ZT.turnAngle(basis0, V.axes()) : 0), s0, q0, at: q0, a, b, ratio, turns, basis0, basisFrom: was.basis,
                  inward: dir > 0, lo: from === "leo" || to === "leo" ? 0 : Math.min(s / 8, 3 * px), hi: Math.min(s / 2, 12 * px), mix0, mix: mix0, old: null, skyCam: was.skyCam, sky: V.sky };
        V.sky = null;
      }
      V.sync(); V.redraw();
    }
    /** The Sun view opened on the Sun and a planet outside its own framing. */
    function openOnTwo(key) {
      const w = V.onSun(key), v = V.axes(), s1 = V.own("sun").scale;
      if (!w) return;
      const d = [w[0] - V.AU, w[1], w[2]], dx = dot(d, v.right), dy = dot(d, v.down);
      V.setZoom("sun", clamp(Math.min(1, 0.38 * V.P.W / Math.max(Math.abs(dx) / 2, 1) / s1, 0.36 * V.figH() / Math.max(Math.abs(dy) / 2, 1) / s1), ...V.range("sun")));
      V.focus.sun = [0, 1, 2].map(i => (v.right[i] * dx + v.down[i] * dy) / 2);
    }
    /** The camera's axes, from the Sun view's frame (GSE at the page's moment) into view `k`'s (dir 1), or back (dir −1): the turn its star sky
     *  takes. A planet's view has the Sun along +X, the Interstellar view the ecliptic turned to the upwind longitude; the others are GSE. */
    function axesOf(k, b, dir) {
      const sky = V.skies[k];
      if (!sky) return b;
      if (dir < 0) return sky(b);
      const I = sky({ right: [1, 0, 0], down: [0, 1, 0], toward: [0, 0, 1] }), to = (v) => [dot(v, I.right), dot(v, I.down), dot(v, I.toward)];
      return { right: to(b.right), down: to(b.down), toward: to(b.toward) };
    }
    /** The camera for this frame of the change being drawn, from the view's own (`cam`), and the one of the view left (glide.old). The clock
     *  starts with the first frame drawn, and takes none for longer than 50 ms, so that a slow frame does not skip a part of the way. */
    function camera(cam) {
      const g = glide, now = performance.now();
      g.u = Math.min(1, g.u + (g.last === null ? 0 : clamp(now - g.last, 0, 50)) / g.ms); g.last = now;
      const w = g.b(), q1 = [cam.ox + (dot(w, cam.basis.right) - dot(cam.c, cam.basis.right)) * cam.scale, cam.oy + (dot(w, cam.basis.down) - dot(cam.c, cam.basis.down)) * cam.scale];
      const p = ZT.path({ s0: g.s0, s1: cam.scale, q0: g.q0, q1, inward: g.inward, lo: g.lo, hi: g.hi, mix0: g.mix0 }, g.u), b = g.basis0 ? ZT.turn(g.basis0, cam.basis, p.turned) : cam.basis;
      g.at = p.at; g.mix = p.mix;
      // (the LEO picture shrinks with the Magnetosphere view's Earth, a little faster than the scale: hsoview.js earthR)
      g.k = g.from === "leo" ? V.earthR(p.scale) : 1;
      const s = p.scale * g.k / g.ratio, b0 = g.basis0 ? axesOf(g.turns[0], b, -g.turns[1]) : g.basisFrom;
      g.old = { scale: s, basis: b0, c: centerFor(g.from, g.a(), p.at, s, b0), sky: g.skyCam };
      if (g.u < 1) V.redraw();
      return { scale: p.scale, basis: b, c: centerFor(g.to, w, p.at, p.scale, b) };
    }
    /** After a frame: the change is over with the frame that has the view at its own framing. */
    function drawn() {
      if (!glide || glide.u < 1) return;
      glide = null;
      V.quick(); V.sync(); restSoon(); V.redraw();
    }
    /** A button, a link or the switch takes over: a change on its way is dropped. Whether the page still has to be told of a view come to by zooming. */
    function stop() {
      const untold = changed;
      glide = held = owed = came = null; passing = changed = false;
      clearTimeout(restT); hint(null);
      return untold;
    }

    // ── on the long ways ──
    const LONG = 3.4;                                       // ln: from here on a way is long (L1 and the Sun view: 5.0; the Sun view and Mars: 7.4)
    const RINGS = [[1e5, "100,000 km"], [1e6, "1 million km"], [1e7, "10 million km"], [1e8, "100 million km"]];
    /** Between L1 and the Sun view, and between that and a planet's, there is for a moment little on the figure but the body's dot. Circles about it at
     *  100,000 km and 1, 10 and 100 million km say how far the zoom has come: they run in to it on the way out, and out from it on the way in. (Of a sphere about the body, so
     *  a circle from any side, in the lines of the Interstellar view's rings.) */
    function drawWay(ctx, text) {
      const g = glide, P = V.P;
      if (!g || !g.old || Math.abs(Math.log(V.framing().scale / g.s0)) < LONG) return;
      const q = g.at, km = P.scale / V.unitKm(V.rung), seen = clamp(Math.min(g.u / 0.12, (1 - g.u) / 0.3), 0, 1), full = Math.hypot(P.W, P.H) / 2;
      for (const [R, name] of RINGS) {
        const r = R * km, a = seen * clamp((r - 14) / 40, 0, 1) * clamp((2.2 * full - r) / full, 0, 1);
        if (a <= 0.01) continue;
        ctx.globalAlpha = a;
        V.arc(ctx, q[0], q[1], r); ctx.setLineDash([]); ctx.lineWidth = 0.8; ctx.strokeStyle = "rgba(165,165,175,0.42)"; ctx.stroke();
        // its name where the circle is on the figure: above the body, else to its sides or under it
        const spot = [[0, -1], [0.7071, -0.7071], [-0.7071, -0.7071], [1, 0], [-1, 0], [0, 1]].map(([u, v]) => [q[0] + u * r, q[1] + v * r]).find(s => s[0] > 60 && s[0] < P.W - 60 && s[1] > P.top + 40 && s[1] < P.H - 60);
        if (spot && r > 34) text(name, spot[0], spot[1] - 8, "rgba(200,200,208,0.8)");
        ctx.globalAlpha = 1;
      }
    }

    // ── a planet outside the Sun view's own framing ──
    let sign = null, signAt = null;                         // its sign at the figure's edge: { to, x, y, w, title }; the place found for it: { key, t, r: px from the Sun }
    /** At its own framing the Sun view ends at 1.8 AU, so that Jupiter is not on it, and nobody could zoom in on it without zooming out first. Its name
     *  stands at the edge then, in its direction from the Sun, and a zoom in there brings it. q: where it would be; from: the Sun. */
    function edgeSign(ctx, { key, name, color, q, from, au, text }) {
      sign = null;
      const P = V.P, inside = (p, m) => p[0] > m && p[0] < P.W - m && p[1] > P.top + m && p[1] < P.H - m;
      if (!linked() || glide || V.zoomOf("sun") > 3 || !V.has(key) || inside(q, 0) || !inside(from, 0)) return;
      const d = [q[0] - from[0], q[1] - from[1]], l = Math.hypot(d[0], d[1]), u = [d[0] / l, d[1] / l], side = Math.abs(u[0]) > 0.5, w = 30;
      // the name's middle for a tip at k of the way: inside the tip, so that the arrow points away from it
      const at = (k) => [from[0] + d[0] * k - (side ? Math.sign(u[0]) * (w + 4) : 0), from[1] + d[1] * k - (side ? 0 : Math.sign(u[1]) * 14)];
      const free = (k) => {                                 // whether nothing of the page lies there, nor the axes at the lower left
        const [x, y] = at(k), r = V.cv.getBoundingClientRect();
        if (!inside([x, y], 14) || x - w < 8 || x + w > P.W - 8 || (x < 150 && y > P.H - 170)) return false;
        const ends = side ? [-w, 0, w, Math.sign(u[0]) * (w + 10)] : [-w, 0, w];       // its name and its arrow, their whole height: it stood in the gap between two cards
        return ends.every(dx => [-10, 0, 10].every(dy => document.elementFromPoint(r.left + x + dx, r.top + y + dy) === V.cv));
      };
      const now = performance.now(), mark = [Math.round(u[0] * 50), Math.round(u[1] * 50), P.W, P.H, Math.round(from[0]), Math.round(from[1])].join();
      if (!signAt || signAt.key !== mark || now - signAt.t > 700) {      // (asked of the page, so not for every frame)
        let k = Math.min(u[0] ? ((u[0] > 0 ? P.W - 14 : 14) - from[0]) / d[0] : 1, u[1] ? ((u[1] > 0 ? P.H - 14 : P.top + 14) - from[1]) / d[1] : 1, 1), n = 0;
        while (k > 0 && n++ < 60 && !free(k)) k -= 10 / l;
        signAt = { key: mark, t: now, r: k * l > 90 && n < 60 ? k * l : 0 };   // (px, not a part of the way: the way grows with the zoom)
      }
      if (!signAt.r) return;
      const k = Math.min(1, signAt.r / l), [x, y] = at(k), tip = [from[0] + d[0] * k, from[1] + d[1] * k];
      sign = { to: key, x, y, w, title: `${name.replace(/^\S+ /, "")} is ${au.toFixed(1)} AU from the Sun, outside this view. Zoom in here for its own view.` };
      ctx.beginPath();
      for (const s of [1, -1]) { ctx.moveTo(tip[0], tip[1]); ctx.lineTo(tip[0] - u[0] * 6 - s * u[1] * 3.6, tip[1] - u[1] * 6 + s * u[0] * 3.6); }
      ctx.setLineDash([]); ctx.lineWidth = 1.2; ctx.strokeStyle = color; ctx.stroke();
      text(name, x, y, color);
    }

    // ── the line under the view buttons ──
    const line = document.createElement("p");
    line.className = "hso-zhint"; line.hidden = true;
    line.setAttribute("role", "status");
    line.innerHTML = "<span></span><i></i>";
    let hintT = 0, fadeT = 0;
    // (beside the rows of buttons, not in them: they are centered with `translate`, and nothing in them can lie over a planet's card)
    if (V.rows) (V.rows.closest(".hso-head") || V.rows).appendChild(line);
    /** The line that names the view past this one's end, and how far the push has come (0–1); null takes it off. */
    function hint(str, push = 0) {
      if (!V.rows) return;
      clearTimeout(hintT); clearTimeout(fadeT);
      const opens = str && line.hidden;
      line.hidden = !str;
      if (opens) {
        let y = V.rows.offsetTop + V.rows.offsetHeight + 7;
        const words = V.words && V.words();                 // the present's sentence stands there on a phone: under it
        if (words && line.offsetParent) { const r = words.getBoundingClientRect(), o = line.offsetParent.getBoundingClientRect(); if (r.height && Math.abs(r.left + r.width / 2 - o.left - o.width / 2) < 20 && r.top < o.top + y + 26 && r.bottom > o.top + y) y = r.bottom - o.top + 6; }
        line.style.top = `${y}px`;
      }
      if (opens) {                                          // under a data window that lies there, but over a planet's card
        const r = line.getBoundingClientRect(), at = (x) => document.elementFromPoint(x, r.top + r.height / 2);
        line.classList.toggle("under", [r.left + 2, r.left + r.width / 2, r.right - 2].some(x => { const e = at(x); return !!(e && e.closest(".stage-wins")); }));
      }
      if (!str) return;
      if (line.firstChild.textContent !== str) line.firstChild.textContent = str;
      line.style.setProperty("--push", push.toFixed(3));
      if (push > 0) fadeT = setTimeout(() => line.style.setProperty("--push", "0"), ZT.FORGET);   // (what was pushed is forgotten then: the bar says so)
      hintT = setTimeout(() => hint(null), 2200);
    }

    // ── the keys: + and − zoom about the pointer (the middle, where it is elsewhere), 0 goes back to the view's own framing ──
    let at = null;
    V.cv.addEventListener("pointermove", (e) => { if (e.pointerType === "touch") return; const r = V.cv.getBoundingClientRect(); at = [e.clientX - r.left, e.clientY - r.top]; });
    V.cv.addEventListener("pointerleave", () => { at = null; });
    document.addEventListener("keydown", (e) => {
      const el = e.target;
      if (!V.P || !linked() || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      if ((el && el.closest && el.closest("input:not([type=checkbox]):not([type=range]), select, textarea, [contenteditable], dialog")) || document.querySelector("dialog[open]")) return;
      const dir = e.key === "+" || e.key === "=" ? 1 : e.key === "-" || e.key === "_" ? -1 : 0;
      if (e.key === "0") { if (!glide) { owed = held = null; V.reset(); } }
      else if (dir) zoom(dir * ZT.KEY, at ? at[0] : undefined, at ? at[1] : undefined, "key", { t: ZT.eventTime(e, performance.now()), begin: !e.repeat });
      else return;
      e.preventDefault();
    });

    return {
      zoom, camera, drawn, stop, drawWay, edgeSign,
      get glide() { return glide; },
      get passing() { return passing; },
      get on() { return linked(); },
      /** The sign at (x, y), for the pointer: { title }, or null. */
      signUnder: (x, y) => (sign && V.rung === "sun" && Math.abs(x - sign.x) <= sign.w && Math.abs(y - sign.y) <= 14 ? sign : null),
      /** A pinch or a touch begins. */
      begin() { gate.begin(); held = held && held.reel ? held : null; },
    };
  }
  root.ZoomView = { create };
})(window);

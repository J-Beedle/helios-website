/* Names that lie on a turning globe like print on it: for the present's globe (js/now-light.js), with nothing in it of what they name.
 *
 *   GlobeNames.create({ calm(), redraw() }) → once a frame: begin(ctx, V, panels), seat(wants, taken) for each group of names, the first the strongest, then end();
 *     shown() → what stands there, { key, text, at, x, y, box, alpha } each; draw(); boxOf(key); width(want); still
 *   V: the view (js/hsoview.js, leoView). panels, taken: the boxes [x, y, w, h] of the page's own parts and of what is drawn already; the names join `taken`.
 *   A want: { key, text, font, size [px], color, plate: a dark ground under it, or null, shadow,
 *     seats(): the places it can have, { id, at: [lat, lon, lift], dx, dy (from the place to the middle of the text, px), cost, never: it may not be taken },
 *     at: its place, where it has but one; or follow(at): where the line it belongs to runs now at that longitude, null where it is not there any more,
 *     least: the depth from which it is in sight (0 the limb, 1 the middle), rides: it may come in while the globe turns (a town has one place; a line has many),
 *     room, high: free ground at its sides, and the height it takes, px; mark: half the size of the dot at its place, must: nothing pushes it out, soon: it comes back at once, cap: { left } the room for its group, sig: looked at again only when this changes, dot(ctx, x, y, alpha) }
 *
 * How they behave
 *   - A name has a place on the ground and a side of it, and keeps both while the globe moves. Where it leaves the front of the globe, comes under a panel or over a
 *     stronger name, it fades; it does not look for another place.
 *   - Once the globe has rested for REST ms, a name whose place is no longer good, or for which another one is better by BETTER, fades there and comes in here.
 *   - What has gone does not come back within BACK ms, so nothing flickers.
 *   - The words of a name do not change while a hand is on the globe. Words of another time than the one shown fade.
 *   - The texts are pictures, painted once. Moving, they are laid between the pixels, so that they glide; at rest on whole pixels, so that they are sharp.
 */
(function (root) {
  "use strict";
  const REST = 250, IN = 220, OUT = 180, BACK = 1200, BETTER = 0.5, KEEP = 160;
  const meets = (boxes, x, y, w, h) => boxes.some(t => x < t[0] + t[2] && x + w > t[0] && y < t[1] + t[3] && y + h > t[1]);
  function create({ calm, redraw }) {
    const live = new Map(), leaving = [], gone = new Map(), pictures = new Map();
    let ctx = null, V = null, panels = [], dpr = 1, now = 0, last = NaN, was = null, moved = -Infinity, still = true, rested = false, frame = 0, timer = 0, due = Infinity, all = [], own = [];

    /** The picture of a text: { cv, w, h (the picture's), wide (the text's) }. */
    function picture(q) {
      const key = [q.text, q.font, q.color, q.plate || "", q.shadow || 4, dpr].join("|");
      let p = pictures.get(key);
      if (p) { pictures.delete(key); pictures.set(key, p); return p; }   // (the last used stand at the end)
      const cv = document.createElement("canvas"), c = cv.getContext("2d"), pad = 7;
      c.font = q.font;
      const wide = c.measureText(q.text).width, high = Math.ceil(q.size * 1.35), W = Math.ceil((wide + 2 * pad) * dpr), H = Math.ceil((high + 2 * pad) * dpr);
      cv.width = W; cv.height = H; c.scale(dpr, dpr);
      if (q.plate) { const [side, over, round, fill] = q.plate; c.beginPath(); c.roundRect(pad - side, H / dpr / 2 - over, wide + 2 * side, 2 * over, round); c.fillStyle = fill; c.fill(); }
      c.font = q.font; c.textAlign = "left"; c.textBaseline = "middle"; c.fillStyle = q.color;
      c.shadowColor = "rgba(0,0,0,0.95)"; c.shadowBlur = q.shadow || 4;   // twice over a dark shadow, so that it can be read on bright light
      c.fillText(q.text, pad, H / dpr / 2); if (!q.shadow) c.fillText(q.text, pad, H / dpr / 2);
      pictures.set(key, p = { cv, w: W / dpr, h: H / dpr, wide, high });
      if (pictures.size > KEEP) pictures.delete(pictures.keys().next().value);
      return p;
    }
    const width = (q) => picture(q).wide;

    function begin(c, view, over) {
      ctx = c; V = view; panels = over; dpr = c.getTransform().a || 1; now = performance.now(); frame++;
      const is = [V.e[0], V.e[1], V.r, ...V.toward.map(v => v * V.r), ...V.right.map(v => v * V.r), V.W, V.H], step = was ? Math.max(...is.map((v, i) => Math.abs(v - was[i]))) : 0;
      // (the view of the night side goes on by a pixel or two once a minute: that is no movement)
      if (step > (V.moving || now - moved < REST ? 0.02 : 4)) moved = was ? now : moved;
      was = is;
      const before = still;
      still = now - moved >= REST; rested = still && !before;
      all = []; own = [];
    }
    /** Where a name stands now: its middle, its box, and whether that is a place for it. ease: how far it may touch others, px; below 0 how far it keeps off them. */
    function put(L) {
      const p = V.at(...L.at);
      L.x = p[0] + L.dx; L.y = p[1] + L.dy; L.px = p[0]; L.py = p[1]; L.depth = p[2];
      const w = L.pic.wide + 2 * L.want.room, h = L.want.high; L.box = [L.x - w / 2, L.y - h / 2, w, h];
      if (L.want.mark) { const m = L.want.mark, x = Math.min(L.box[0], L.px - m); L.box[2] = Math.max(L.box[0] + w, L.px + m) - x; L.box[0] = x; }   // (with the dot of the place)
    }
    function good(L, taken, ease, others = []) {
      if (L.want.must) return L.depth > 0;
      const [x, y, w, h] = L.box, edge = ease > 0 ? 2 : 6;
      if (L.depth < L.want.least * (ease > 0 ? 0.75 : 1) || x < edge || x + w > V.W - edge || y < edge || y + h > V.H - 4) return false;
      return !meets(panels, x + ease, y + ease, w - 2 * ease, h - 2 * ease) && !meets(others, x + ease, y + ease, w - 2 * ease, h - 2 * ease)
        && !meets(taken, x + Math.max(ease, 0), y + Math.max(ease, 0), w - 2 * Math.max(ease, 0), h - 2 * Math.max(ease, 0));   // (off what is drawn there it need not keep: its own mark is among that)
    }
    const make = (q, s) => { const L = { key: q.key, want: q, text: q.text, time: V.time, id: s.id, at: s.at, dx: s.dx, dy: s.dy, pic: picture(q), old: null, mix: 1, alpha: 0, sig: q.sig }; put(L); return L; };
    function go(L, back = false) { if (live.get(L.key) === L) live.delete(L.key); if (!calm() && L.alpha > 0) leaving.push(L); if (!back) gone.set(L.key, now); }
    /** The best of a want's places that is free, as a name to stand there. */
    function best(q, taken, ease, others) {
      let top = null;
      for (const s of q.seats().sort((a, b) => a.cost - b.cost)) { if (s.never) continue; const L = make(q, s); if (good(L, taken, ease, others)) { top = L; top.cost = s.cost; break; } }
      return top;
    }
    function keep(L, taken) { L.seen = frame; if (live.get(L.key) !== L) live.set(L.key, L); if (L.want.cap) L.want.cap.left--; taken.push(L.box); own.push(L.box); }
    function seat(wants, taken) {
      // while the globe moves those that stand have their places first
      for (const q of still ? wants : [...wants.filter(q => live.has(q.key)), ...wants.filter(q => !live.has(q.key))]) {
        q.room = q.room ?? 3; q.high = q.high ?? 14; q.least = q.least ?? 0.2;
        const L = live.get(q.key), full = q.cap && q.cap.left <= 0;
        if (!L) {
          const left = now - (gone.get(q.key) ?? -Infinity);
          if (left < BACK && !q.soon) { wake(BACK - left); continue; }
          if (full || (!still && !q.rides)) continue;
          const N = still ? best(q, taken, 0) : best(q, taken, -8, [...live.values()].map((o) => { if (o.seen !== frame) put(o); return o.box; }));
          if (N) keep(N, taken);
          continue;
        }
        const style = picture({ ...q, text: L.text }), other = Math.abs(V.time - L.time) > 300;
        L.want = q;
        if (style !== L.pic) { L.old = L.pic; L.pic = style; L.mix = 0; }   // (a town that comes into sight of the aurora is white from then on)
        let ok = true, words = false;
        if (q.at) L.at = q.at; else if (q.follow) { const at = q.follow(L.at); if (at) L.at = at; else ok = false; }
        if (q.text !== L.text) { if (still && (!V.moving || other)) words = true; else if (other) ok = false; }
        else if (still) L.time = V.time;
        put(L);
        ok = ok && !(full && still) && good(L, still ? taken : own, 2);   // (over a camera's mark it may ride, not over another name)
        if (!still) { if (ok) keep(L, taken); else go(L); continue; }
        if (ok && !words && q.sig !== undefined && q.sig === L.sig && !rested) { keep(L, taken); continue; }
        const N = full ? null : best(q, taken, 0), here = q.seats().find(s => s.id === L.id && !s.never);
        L.sig = q.sig;
        if (here) { L.dx = here.dx; L.dy = here.dy; put(L); }
        if (N && (!ok || !here || N.cost + BETTER < here.cost)) { go(L, true); keep(N, taken); }
        else if (ok && words && here) { go(L, true); keep(make(q, here), taken); }
        else if (ok && !words) keep(L, taken); else go(L);
      }
    }
    /** The figure again in so many ms; the earliest wish stands. */
    function wake(ms) { const at = now + ms + 16; if (at >= due) return; due = at; clearTimeout(timer); timer = setTimeout(() => { due = Infinity; redraw(); }, ms + 16); }
    /** After the last group: what nobody wants any more goes, and the fades go on. */
    function end() {
      for (const L of [...live.values()]) if (L.seen !== frame) { put(L); go(L); }
      const dt = Math.min(50, now - last || 0), quick = calm(); last = now;
      let on = false;
      for (const L of live.values()) {
        L.alpha = quick ? 1 : Math.min(1, L.alpha + dt / IN); L.mix = quick ? 1 : Math.min(1, L.mix + dt / IN); if (L.mix >= 1) L.old = null;
        on = on || L.alpha < 1 || L.mix < 1;
      }
      for (let i = leaving.length - 1; i >= 0; i--) { const L = leaving[i]; L.alpha -= dt / OUT; if (L.alpha <= 0 || quick) leaving.splice(i, 1); else { put(L); if (L.depth <= 0) leaving.splice(i, 1); else on = true; } }
      for (const [k, t] of gone) if (now - t > BACK) gone.delete(k);
      all = [...leaving, ...live.values()];
      if (on) requestAnimationFrame(redraw); else if (!still) wake(moved + REST - now);
    }
    const soft = (a) => a * a * (3 - 2 * a), snap = (v) => (still ? Math.round(v * dpr) / dpr : v);
    function draw() {
      for (const L of all) {
        const a = soft(L.alpha);
        ctx.save(); ctx.globalAlpha *= a; ctx.imageSmoothingEnabled = true;
        if (L.want.dot) L.want.dot(ctx, L.px, L.py);
        const x = snap(L.x - L.pic.w / 2), y = snap(L.y - L.pic.h / 2);
        if (L.old) ctx.drawImage(L.old.cv, x, y, L.old.w, L.old.h);
        ctx.globalAlpha *= L.old ? L.mix : 1; ctx.drawImage(L.pic.cv, x, y, L.pic.w, L.pic.h);
        ctx.restore();
      }
    }
    return { begin, seat, end, draw, width, meets, shown: () => all.map(L => ({ key: L.key, text: L.text, at: L.at, x: L.x, y: L.y, box: L.box, alpha: soft(L.alpha), stays: live.get(L.key) === L, line: L.want.line })),
      boxOf: (key) => { const L = live.get(key); return L ? L.box : null; }, has: (key) => live.has(key), get still() { return still; } };
  }
  root.GlobeNames = { create, REST };
})(window);

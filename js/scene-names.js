/* The names on Helios Live's scene (js/hsoview.js), kept off each other. The views draw their marks as before and hand the
 * names in; once the frame's marks are all down, `flush` places the names by priority, each at the first free place about
 * its mark, clear of the other names, of the other marks, of the buttons and cards over the scene and of its edges.
 * A name that found a place keeps it while it stays free, so names do not jump while the view plays or turns; a name that
 * has to move glides there. A name with no free place is left out (its mark and its hover title stay), unless it must
 * show: then it takes the least crowded place.
 * Nothing here knows the scene: rectangles, circles and texts only, in the canvas's CSS px. */
(function () {
  "use strict";
  const HALO = "rgba(10, 10, 14, 0.78)";
  // the places about a mark, by letter: A above, B below, R right, L left, and the corners E (up right), W (up left), S (down right), T (down left)
  const hits = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  /** How far a circle reaches into a rectangle (px, 0 when clear). */
  const into = (m, b) => { const dx = Math.max(b[0] - m[0], 0, m[0] - b[2]), dy = Math.max(b[1] - m[1], 0, m[1] - b[3]); return Math.max(0, m[2] - Math.hypot(dx, dy)); };
  function boxAt(side, d, q, w, h) {
    const x = q[0], y = q[1], k = d * 0.62;
    switch (side) {
      case "A": return [x - w / 2, y - d - h, x + w / 2, y - d];
      case "B": return [x - w / 2, y + d, x + w / 2, y + d + h];
      case "R": return [x + d, y - h / 2, x + d + w, y + h / 2];
      case "L": return [x - d - w, y - h / 2, x - d, y + h / 2];
      case "E": return [x + k, y - k - h, x + k + w, y - k];
      case "W": return [x - k - w, y - k - h, x - k, y - k];
      case "S": return [x + k, y + k, x + k + w, y + k + h];
      default: return [x - k - w, y + k, x - k, y + k + h];                                  // T
    }
  }
  /** One view's names. `calm()`: whether the reader asked for less motion (names then take their places at once). */
  window.SceneNames = function (calm) {
    let W = 0, H = 0, room = [0, 0, 0, 0], items = [], blocks = [], marks = [], taken = [], last = 0, frame = 0;
    const kept = new Map(), widths = new Map();            // key → its last place and how far it has glided; font + text → width
    const still = () => !!(calm && calm());
    function width(ctx, font, s) {
      const k = font + "\n" + s;
      let w = widths.get(k);
      if (w === undefined) { if (widths.size > 900) widths.clear(); ctx.font = font; w = ctx.measureText(s).width; widths.set(k, w); }
      return w;
    }
    const N = {
      /** A new frame on a W × H canvas; names stay `inset` = [left, top, right, bottom] px inside it. */
      begin(w, h, inset) {
        W = w; H = h; frame++;
        const i = inset || [4, 4, 4, 4];
        room = [i[0], i[1], W - i[2], H - i[3]];
        items = []; blocks = []; marks = []; taken = [];
      },
      /** A rectangle no name may enter (a card, a button, a caption already drawn). */
      block(b) { blocks.push(b); },
      /** A mark's place, kept clear: a circle. */
      mark(x, y, r) { marks.push([x, y, r]); },
      /** A name to place. key: what it is (a name keeps its place by it); q: its mark; r: the mark's radius [px];
       *  rows: [{ s, font, color, h }]; sides: the places in order of liking; gaps: how far from the mark, in order;
       *  prio: higher is placed first; must: drawn even where nothing is free; leader: a color for a thin line to the mark once the
       *  name stands away from it; size and draw(ctx, box, alpha): a mark of its own in place of rows; at: centers [x, y] to
       *  try instead of the sides, or before them where sides are given too; or: another name to try where this one has no
       *  place; alpha. */
      add(it) { items.push(it); },
      width,
      /** Whether these rectangles are free of names, marks (`own` = a mark's index to leave out) and blocks. */
      free(boxes) {
        for (const b of boxes) {
          if (b[0] < room[0] || b[1] < room[1] || b[2] > room[2] || b[3] > room[3]) return false;
          for (const t of taken) if (hits(t, b)) return false;
          for (const t of blocks) if (hits(t, b)) return false;
          for (const m of marks) if (into(m, b) > 0) return false;
        }
        return true;
      },
      take(boxes) { for (const b of boxes) taken.push(b); },
      /** Where the names went: [{ key, box }], as last placed (checks). */
      get placed() { return [...kept].filter(([, k]) => k.frame === frame).map(([key, k]) => ({ key, box: k.box.map(v => Math.round(v * 10) / 10) })); },
      get blocks() { return blocks; },
      /** Places and draws what was handed in. True while a name is still gliding, fading in or about to go back to a better place: draw another frame. */
      flush(ctx, now) {
        const dt = Math.min(Math.max(now - last, 0), 100), quiet = still();
        last = now;
        const out = [];
        let waits = false;                                  // a better place is free: frames go on until the name has gone there
        items.forEach((it, i) => { it.n = i; });
        const queue = items.slice().sort((a, b) => (b.prio || 0) - (a.prio || 0) || a.n - b.n);
        for (const it of queue) {
          let w = 0, h = 0;
          if (it.size) [w, h] = it.size;
          else for (const r of it.rows) { r.w = width(ctx, r.font, r.s); r.h = r.h || 11; w = Math.max(w, r.w); h += r.h; }
          const q = it.q, r0 = it.r || 0, cand = [];
          for (const c of it.at || []) cand.push({ b: [c[0] - w / 2, c[1] - h / 2, c[0] + w / 2, c[1] + h / 2], side: "" });
          if (!it.at || it.sides) for (const g of it.gaps || [3]) for (const s of it.sides || "ABRLEWST") cand.push({ b: boxAt(s, r0 + g, q, w, h), side: s });
          const ok = (b) => {
            if (b[0] < room[0] || b[1] < room[1] || b[2] > room[2] || b[3] > room[3]) return false;
            const p = [b[0] - 2, b[1] - 1, b[2] + 2, b[3] + 1];
            for (const t of taken) if (hits(t, p)) return false;
            for (const t of blocks) if (hits(t, p)) return false;
            for (const m of marks) if (into(m, b) > 0.5 && !(Math.abs(m[0] - q[0]) < 0.6 && Math.abs(m[1] - q[1]) < 0.6)) return false;
            return true;
          };
          const was = kept.get(it.key);
          let at = -1;
          // the place it had, if that is still free: the first choice only comes back once it has been free for a while
          if (was && was.at >= 0 && was.at < cand.length && ok(cand[was.at].b)) {
            at = was.at;
            if (at > 0) {
              const home = cand.findIndex(c => ok(c.b));
              if (home >= 0 && home < at) { was.home = was.home === undefined ? now : was.home; if (now - was.home > 900) { at = home; was.home = undefined; } }
              else was.home = undefined;
            }
          } else { at = cand.findIndex(c => ok(c.b)); if (was) was.home = undefined; }   // (it moves now: nothing to wait for, else frames would go on without end)
          if (at < 0 && it.must) {                          // nowhere free: the least crowded place on the canvas
            let best = Infinity;
            cand.forEach((c, i) => {
              const b = c.b, off = Math.max(0, room[0] - b[0]) + Math.max(0, b[2] - room[2]) + Math.max(0, room[1] - b[1]) + Math.max(0, b[3] - room[3]);
              let cost = off * 40 + i * 0.5;
              for (const t of taken) cost += overlap(t, b) * 2;
              for (const t of blocks) cost += overlap(t, b) * 2;
              for (const m of marks) if (!(Math.abs(m[0] - q[0]) < 0.6 && Math.abs(m[1] - q[1]) < 0.6)) cost += into(m, b) * 8;
              if (was && was.at === i) cost -= 6;
              if (cost < best) { best = cost; at = i; }
            });
          }
          if (at < 0) { kept.delete(it.key); if (it.or) queue.splice(queue.indexOf(it) + 1, 0, it.or); continue; }
          const c = cand[at], dx = c.b[0] - q[0], dy = c.b[1] - q[1];
          taken.push(c.b);
          // from where it stood to where it goes, as an offset from its mark: the mark's own motion is followed exactly
          const k = was && was.frame >= frame - 1 ? was : { a: was || quiet || frame < 3 ? 1 : 0, dx, dy };
          if (quiet) { k.dx = dx; k.dy = dy; k.a = 1; }
          else {
            const e = 1 - Math.exp(-dt / 70);
            k.dx += (dx - k.dx) * e; k.dy += (dy - k.dy) * e;
            if (Math.abs(dx - k.dx) < 0.4 && Math.abs(dy - k.dy) < 0.4) { k.dx = dx; k.dy = dy; }
            k.a = Math.min(1, k.a + dt / 140);
          }
          k.at = at; k.frame = frame; k.box = c.b;
          kept.set(it.key, k);
          out.push({ it, k, w, h, side: c.side });
          if (k.home !== undefined) waits = true;
        }
        for (const [key, k] of kept) if (k.frame < frame - 1) kept.delete(key);
        let moving = waits;
        for (const { it, k, w, h, side } of out) {
          const x = it.q[0] + k.dx, y = it.q[1] + k.dy, a = k.a * (it.alpha === undefined ? 1 : it.alpha);
          if (k.a < 1 || k.dx !== k.box[0] - it.q[0] || k.dy !== k.box[1] - it.q[1]) moving = true;
          if (it.leader) {                                   // from the mark's edge to the nearest point of the name
            const nx = Math.min(Math.max(it.q[0], x), x + w), ny = Math.min(Math.max(it.q[1], y), y + h), L = Math.hypot(nx - it.q[0], ny - it.q[1]), r0 = it.r || 0;
            if (L > r0 + 9) {
              const ux = (nx - it.q[0]) / L, uy = (ny - it.q[1]) / L;
              ctx.beginPath(); ctx.moveTo(it.q[0] + ux * r0, it.q[1] + uy * r0); ctx.lineTo(nx - ux * 2, ny - uy * 2);
              ctx.setLineDash([]); ctx.lineWidth = 0.8; ctx.strokeStyle = it.leader; ctx.globalAlpha = a; ctx.stroke(); ctx.globalAlpha = 1;
            }
          }
          if (it.draw) { it.draw(ctx, [x, y, x + w, y + h], a); continue; }
          const left = side === "R" || side === "E" || side === "S", right = side === "L" || side === "W" || side === "T";
          let yy = y;
          ctx.textBaseline = "middle"; ctx.lineJoin = "round"; ctx.setLineDash([]); ctx.globalAlpha = a;
          ctx.textAlign = left ? "left" : right ? "right" : "center";
          const tx = left ? x : right ? x + w : x + w / 2;
          for (const r of it.rows) {
            ctx.font = r.font;
            if (it.halo !== false) { ctx.lineWidth = 2.6; ctx.strokeStyle = HALO; ctx.strokeText(r.s, tx, yy + r.h / 2); }
            ctx.fillStyle = r.color; ctx.fillText(r.s, tx, yy + r.h / 2);
            yy += r.h;
          }
          ctx.globalAlpha = 1;
        }
        items = [];
        return moving;
      },
      /** A new view or a jump: names take their first places again. */
      forget() { kept.clear(); },
    };
    return N;
  };
  window.SceneNames.boxAt = boxAt;
})();

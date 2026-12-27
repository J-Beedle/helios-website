/* A boundary of Helios Live's near-Earth view (the magnetopause, the bow shock) as a surface: a mesh from the profiles the
 * models give at evenly spaced azimuths about the Sun–Earth line, its normals, and from them the outline the surface has as
 * seen from any side (its limb: where the surface turns away from the viewer), and which parts of it face the viewer.
 * Drawing is js/hsoview.js's. The profiles are the models' own; between azimuths the radius is interpolated (Catmull–Rom). */
(function () {
  "use strict";
  const TAU = 2 * Math.PI;
  /**
   * profiles: M arrays of the same length, each [[x, ρ], …] from the nose down the tail, at the azimuths g0 + 2πk/M;
   * at: the stations (indices into a profile) the mesh keeps; map: a point [x, y, z] of the model's frame → the view's.
   * The mesh has M·fine azimuths. pts and nrm hold x, y, z a vertex, station by station.
   */
  function make(profiles, g0, at, map, fine = 3) {
    const M = profiles.length, nA = M * fine, nS = at.length, pts = new Float64Array(nS * nA * 3), nrm = new Float64Array(nS * nA * 3);
    const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
    for (let s = 0; s < nS; s++) for (let k = 0; k < nA; k++) {
      const j = Math.floor(k / fine), t = (k - j * fine) / fine, p = (n) => profiles[(j + n + M) % M][at[s]];
      const A = p(-1), B = p(0), C = p(1), D = p(2), x = t ? cr(A[0], B[0], C[0], D[0], t) : B[0], r = t ? cr(A[1], B[1], C[1], D[1], t) : B[1];
      const g = g0 + TAU * k / nA, q = map([x, r * Math.cos(g), r * Math.sin(g)]), i = 3 * (s * nA + k);
      pts[i] = q[0]; pts[i + 1] = q[1]; pts[i + 2] = q[2];
    }
    const nose = map([1, 0, 0]), far = map([0, 0, 0]), tip = [];
    for (let s = 0; s < nS; s++) for (let k = 0; k < nA; k++) {
      const i = 3 * (s * nA + k), a = 3 * (Math.min(s + 1, nS - 1) * nA + k), b = 3 * (Math.max(s - 1, 0) * nA + k), c = 3 * (s * nA + (k + 1) % nA), d = 3 * (s * nA + (k + nA - 1) % nA);
      const u = [pts[a] - pts[b], pts[a + 1] - pts[b + 1], pts[a + 2] - pts[b + 2]], v = [pts[c] - pts[d], pts[c + 1] - pts[d + 1], pts[c + 2] - pts[d + 2]];
      const n = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]], l = Math.hypot(n[0], n[1], n[2]);
      if (l < 1e-9) { tip.push(i); continue; }
      nrm[i] = n[0] / l; nrm[i + 1] = n[1] / l; nrm[i + 2] = n[2] / l;
    }
    // the normals point outward: the station a quarter of the way down has its own away from the axis
    { const s = nS >> 2, i = 3 * s * nA, o = 3 * (s * nA + (nA >> 1)); if ((pts[i] - pts[o]) * nrm[i] + (pts[i + 1] - pts[o + 1]) * nrm[i + 1] + (pts[i + 2] - pts[o + 2]) * nrm[i + 2] < 0) for (let j = 0; j < nrm.length; j++) nrm[j] = -nrm[j]; }
    for (const i of tip) { const l = Math.hypot(...nose.map((v, j) => v - far[j])); for (let j = 0; j < 3; j++) nrm[i + j] = (nose[j] - far[j]) / l; }      // the nose itself: along the axis
    return { nA, nS, pts, nrm };
  }
  const point = (S, s, k) => { const i = 3 * (s * S.nA + (k % S.nA + S.nA) % S.nA); return [S.pts[i], S.pts[i + 1], S.pts[i + 2]]; };
  /** For each vertex, how squarely it faces the viewer (`toward`, a unit vector): 1 head on, 0 on the limb, −1 turned away. */
  function facing(S, toward) {
    const f = new Float32Array(S.nS * S.nA), n = S.nrm;
    for (let i = 0, j = 0; i < f.length; i++, j += 3) f[i] = n[j] * toward[0] + n[j + 1] * toward[1] + n[j + 2] * toward[2];
    return f;
  }
  /** The limb as polylines of points: the lines on the surface where `f` (facing) crosses zero, longest first. */
  function limb(S, f) {
    const { nA, nS } = S, cross = new Map(), next = new Map();
    // an edge of the mesh by its number: along the azimuth 2(s·nA + k), down the tail 2(s·nA + k) + 1
    const cut = (e, s0, k0, s1, k1) => {
      if (cross.has(e)) return;
      const a = f[s0 * nA + k0], b = f[s1 * nA + k1], t = a / (a - b), p = point(S, s0, k0), q = point(S, s1, k1);
      cross.set(e, [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
    };
    const join = (a, b) => { for (const [p, q] of [[a, b], [b, a]]) { const l = next.get(p); if (l) l.push(q); else next.set(p, [q]); } };
    for (let s = 0; s + 1 < nS; s++) for (let k = 0; k < nA; k++) {
      const k1 = (k + 1) % nA, a = f[s * nA + k] >= 0, b = f[s * nA + k1] >= 0, c = f[(s + 1) * nA + k1] >= 0, d = f[(s + 1) * nA + k] >= 0;
      if (a === b && b === c && c === d) continue;
      const e = [];
      if (a !== b) { const id = 2 * (s * nA + k); cut(id, s, k, s, k1); e.push(id); }
      if (b !== c) { const id = 2 * (s * nA + k1) + 1; cut(id, s, k1, s + 1, k1); e.push(id); }
      if (c !== d) { const id = 2 * ((s + 1) * nA + k); cut(id, s + 1, k, s + 1, k1); e.push(id); }
      if (d !== a) { const id = 2 * (s * nA + k) + 1; cut(id, s, k, s + 1, k); e.push(id); }
      for (let i = 0; i + 1 < e.length; i += 2) join(e[i], e[i + 1]);
    }
    const seen = new Set(), out = [];
    const walk = (from) => {
      const run = [cross.get(from)];
      let at = from;
      seen.add(at);
      for (;;) {
        const n = (next.get(at) || []).find(x => !seen.has(x));
        if (n === undefined) { if (run.length > 2 && (next.get(at) || []).includes(from)) run.push(run[0]); break; }
        seen.add(n); run.push(cross.get(n)); at = n;
      }
      return run;
    };
    for (const [id, l] of next) if (!seen.has(id) && l.length === 1) out.push(walk(id));     // from the open ends first
    for (const id of next.keys()) if (!seen.has(id)) out.push(walk(id));
    return out.filter(r => r.length > 2).map(even).sort((a, b) => b.length - a.length);
  }
  /** A run with its points evened out. Where the limb passes close to a corner of the mesh it crosses two edges at nearly one place, and
   *  a curve through such a pair has a kink: the pair becomes the point between them. The ends stay. */
  function even(run) {
    const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), n = run.length;
    if (n < 6) return run;
    const out = [run[0]];
    for (let i = 1; i < n - 1; i++) {
      const p = run[i], q = run[i + 1], gap = d(p, q), wide = Math.max(d(run[i - 1], p), i + 2 < n ? d(q, run[i + 2]) : 0);
      if (i + 1 < n - 1 && gap < 0.45 * wide) { out.push([0, 1, 2].map(k => (p[k] + q[k]) / 2)); i++; } else out.push(p);
    }
    out.push(run[n - 1]);
    return out;
  }
  /** A line of the mesh, cut where it turns toward or away from the viewer: { near: [runs], far: [runs] } of points.
   *  vertices: [s, k] pairs along it. */
  function split(S, f, vertices) {
    const near = [], far = [];
    let run = null, was = null, last = null;
    for (const [s, k] of vertices) {
      const p = point(S, s, k), to = f[s * S.nA + (k % S.nA + S.nA) % S.nA] >= 0;
      if (to !== was) { run = last ? [last] : []; (to ? near : far).push(run); was = to; }
      run.push(p); last = p;
    }
    return { near: near.filter(r => r.length > 1), far: far.filter(r => r.length > 1) };
  }
  const api = { make, point, facing, limb, split };
  if (typeof window !== "undefined") window.SceneShell = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

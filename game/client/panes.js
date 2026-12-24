// The windows of a place that has them (town windows, 2026-12-24): which
// blocks of `glass` and `lit` make up one window, so the renderer can draw a
// room behind each (render.js, PANES_GLSL: no geometry, the eye's ray
// followed into a box made up from the window's own numbers). Pure: no page,
// no WebGL.
//
//   Panes.of(b) → { count, of, rows } or null when the place has none
//     of: Uint16Array, one a block: its window's number (0: none)
//     rows: Float32Array, 8 a window (row 0 unused):
//       the middle along the wall, the foot, half the width, the height (m);
//       its seed (0..1), 1 lit by night / 0 dark, its plane (m), and which way
//       that lies (0: across z, 1: across x)
//
// A window is the thin upright slabs of glass in one plane with no more than
// a bar's or a mullion's width between them. Too small a one (a lamp's pane,
// a bottle, a mirror) or one indoors (the plan's `dry` boxes) is none, and is
// drawn as it always was.
window.Panes = (() => {
  const THIN = 130; // mm: a pane no thicker than this
  const PLANE = 60; // mm: panes this near one another's plane are in one wall
  const GAP = 130; // mm: a bar or a mullion between two panes
  const LEAST = [360, 480], MOST = 16000; // mm: a window's least width and height, and its most of either
  const NAMES = { glass: 0, lit: 1 };

  function of(b) {
    if (!b || !b.plan || !b.plan.wear || !b.plan.wear.town) return null; // (a town's windows alone)
    const kinds = new Map();
    b.plan.materials.forEach((m, i) => { if (m.name in NAMES) kinds.set(i, NAMES[m.name]); });
    if (!kinds.size) return null;
    const B = b.blocks, dry = b.plan.dry || [];
    const indoors = (x, y, z) => dry.some(([lo, hi]) => x > lo[0] && y > lo[1] && z > lo[2] && x < hi[0] && y < hi[1] && z < hi[2]);
    // each pane: its block, which way it lies (0 across x, 1 across z), its
    // plane and its rectangle in it
    const panes = [];
    for (let id = b.groundCount || 0; id < b.count; id++) {
      const o = 7 * id, kind = kinds.get(B[o + 6]);
      if (kind === undefined) continue;
      const dx = B[o + 3] - B[o], dz = B[o + 5] - B[o + 2], along = dx < dz ? 1 : 0;
      if (Math.min(dx, dz) > THIN) continue;
      const u0 = B[o + (along ? 2 : 0)], u1 = B[o + (along ? 5 : 3)], at = (B[o + (along ? 0 : 2)] + B[o + (along ? 3 : 5)]) / 2;
      panes.push({ id, along, kind, at, u0, u1, v0: B[o + 1], v1: B[o + 4], up: panes.length });
    }
    // those of one plane next to each other joined, found by a grid of 2 m
    const root = (i) => { while (panes[i].up !== i) i = panes[i].up = panes[panes[i].up].up; return i; };
    const grid = new Map(), CELL = 2000;
    const cellKey = (along, q, u, v) => (((q + 32768) * 1024 + u + 512) * 1024 + v + 16) * 2 + along; // (a number: quicker than a text)
    panes.forEach((p, i) => {
      const near = new Set();
      for (let q = Math.floor((p.at - PLANE) / PLANE); q <= Math.floor((p.at + PLANE) / PLANE); q++) {
        for (let u = Math.floor((p.u0 - GAP) / CELL); u <= Math.floor((p.u1 + GAP) / CELL); u++) for (let v = Math.floor((p.v0 - GAP) / CELL); v <= Math.floor((p.v1 + GAP) / CELL); v++) {
          const key = cellKey(p.along, q, u, v), list = grid.get(key);
          if (list) for (const j of list) near.add(j);
          if (q === Math.floor(p.at / PLANE)) { if (list) list.push(i); else grid.set(key, [i]); }
        }
      }
      for (const j of near) {
        const o = panes[j];
        if (Math.abs(o.at - p.at) > PLANE || o.u0 > p.u1 + GAP || p.u0 > o.u1 + GAP || o.v0 > p.v1 + GAP || p.v0 > o.v1 + GAP) continue;
        // (side by side or one over the other: panes corner to corner are two windows)
        if (Math.min(o.u1, p.u1) <= Math.max(o.u0, p.u0) && Math.min(o.v1, p.v1) <= Math.max(o.v0, p.v0)) continue;
        panes[root(i)].up = root(j);
      }
    });
    const windows = new Map();
    panes.forEach((p, i) => {
      const r = root(i), w = windows.get(r);
      if (!w) windows.set(r, { ...p, ids: [p.id], lit: p.kind });
      else { w.ids.push(p.id); w.lit = Math.max(w.lit, p.kind); w.u0 = Math.min(w.u0, p.u0); w.u1 = Math.max(w.u1, p.u1); w.v0 = Math.min(w.v0, p.v0); w.v1 = Math.max(w.v1, p.v1); }
    });
    const rows = [0, 0, 0, 0, 0, 0, 0, 0], ofBlock = new Uint16Array(b.count);
    let n = 0;
    for (const w of windows.values()) {
      const wide = w.u1 - w.u0, tall = w.v1 - w.v0, u = (w.u0 + w.u1) / 2, v = (w.v0 + w.v1) / 2;
      if (wide < LEAST[0] || tall < LEAST[1] || wide > MOST || tall > MOST || n >= 65535) continue;
      if (w.along ? indoors(w.at, v, u) : indoors(u, v, w.at)) continue;
      n++;
      for (const id of w.ids) ofBlock[id] = n;
      const seed = window.Place.hash(Math.round(u / 50), Math.round(w.at / 50), Math.round(w.v0 / 50)) / 4294967296;
      rows.push(u / 1000, w.v0 / 1000, wide / 2000, tall / 1000, seed, w.lit, w.at / 1000, w.along);
    }
    return n ? { count: n, of: ofBlock, rows: new Float32Array(rows) } : null;
  }

  return { of };
})();

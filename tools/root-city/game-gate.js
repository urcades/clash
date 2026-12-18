// (Clash) The canal gate, for the game only (tools/root-city/vendor.py
// splices this file into the copy of city.js; build(..., { game: true })).
//
// Where the bridge lands on the south bank, the diorama has a house with a
// passage cut through its ground floor: a rectilinear hallway. In the game
// it is the quarter's gate to the Tower Road, so it is a gate of honour:
// a stone block (10 m wide, as the plot, 14 m deep) pierced by a round arch
// 6 m wide and 9 m to its crown, a coffered barrel vault through it, and on
// both faces marble columns with gilded capitals on pedestals, a moulded
// archivolt with a gilt fillet, a keystone, gilded roundels in the
// spandrels, an entablature with dentils that breaks forward over the
// columns, and an attic with a gilt inscription between gilded finials. On
// the canal face two round-headed niches flank the arch for saints
// (B.statues, carved by the statues thread). The iron gates stand open
// against the vault's walls; lanterns light both faces and the vault.
//
// z0 is the plot's canal front (the diorama's ZS0); the block runs south to
// z0 - 14, x -5..5.
function gateHouse(B, z0) {
  const HW = 5, D = 14, zb = z0 - D, AW = 3.0, SP = 6.0, CROWN = SP + AW, TOP = 15.0, G = "gold";
  const NICHE = { a: 3.12, b: 4.37, v0: 0.6, v1: 3.2, deep: 0.6 }; // |x| a..b, sill to head
  const COLX = 4.68, COLR = 0.34; // the columns' middles (|x|) and radius
  const inArch = (x, y) => Math.abs(x) < AW && (y < SP || x * x + (y - SP) ** 2 < AW * AW);
  const inNiche = (x, y) => { const ax = Math.abs(x); return inOpen({ u0: NICHE.a, u1: NICHE.b, v0: NICHE.v0, v1: NICHE.v1, arch: "round" }, ax, y); };
  // a slab of the block from za to zb2, its cross-section less the arch (and the niches)
  const slab = (za, zz, niches, noPiers) => {
    const nu = Math.round(2 * HW / CELL), nv = Math.round(TOP / CELL), g = new Uint8Array(nu * nv);
    for (let j = 0; j < nv; j++) { const y = (j + 0.5) * CELL; for (let i = 0; i < nu; i++) { const x = -HW + (i + 0.5) * CELL; if (!inArch(x, y) && !(niches && inNiche(x, y)) && !(noPiers && Math.abs(x) >= AW)) g[j * nu + i] = 1; } }
    greedy(g, nu, nv, (L, i0, j0, i1, j1) => B.box(-HW + i0 * CELL, j0 * CELL, za, -HW + i1 * CELL, j1 * CELL, zz, "stone", 0.45));
  };
  // the quay's arcade (the south row's houses stand back 3.6 m behind open
  // arches) goes on through both piers: a round-headed passage 2.6 m wide
  // and 4.2 m high, crossing the vault, from z0 - 0.9 to z0 - 3.5
  const ARC = { z0: z0 - 3.5, z1: z0 - 0.9, top: 4.2 }, arcO = { u0: ARC.z0, u1: ARC.z1, v0: 0, v1: ARC.top, arch: "round" };
  slab(z0 - NICHE.deep, z0, true);
  slab(ARC.z1, z0 - NICHE.deep, false);
  slab(ARC.z0, ARC.z1, false, true);
  { // the piers over that z span, their passage cut (a grid across z and y, run along x)
    const nu = Math.round((ARC.z1 - ARC.z0) / CELL), nv = Math.round(TOP / CELL), g = new Uint8Array(nu * nv);
    for (let j = 0; j < nv; j++) { const y = (j + 0.5) * CELL; for (let i = 0; i < nu; i++) if (!inOpen(arcO, ARC.z0 + (i + 0.5) * CELL, y)) g[j * nu + i] = 1; }
    greedy(g, nu, nv, (L, i0, j0, i1, j1) => { for (const s of [-1, 1]) B.box(s * AW, j0 * CELL, ARC.z0 + i0 * CELL, s * HW, j1 * CELL, ARC.z0 + i1 * CELL, "stone", 0.45); });
    // a moulded ring round each mouth, on the vault's walls and the piers' outer ends
    const r = (ARC.z1 - ARC.z0) / 2, zc = (ARC.z0 + ARC.z1) / 2, spg = ARC.top - r, n = Math.round(2 * (r + 0.2) / CELL), m = Math.round((r + 0.2) / CELL), h = new Uint8Array(n * m);
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const dz = (i + 0.5) * CELL - r - 0.2, dy = (j + 0.5) * CELL, d = Math.hypot(dz, dy); if (d >= r && d < r + 0.2) h[j * n + i] = 1; }
    greedy(h, n, m, (L, i0, j0, i1, j1) => { for (const s of [-1, 1]) B.box(s * (AW - 0.08), spg + j0 * CELL, zc - r - 0.2 + i0 * CELL, s * AW, spg + j1 * CELL, zc - r - 0.2 + i1 * CELL, "trim"); });
    for (const s of [-1, 1]) for (const zz of [ARC.z0 - 0.2, ARC.z1]) B.box(s * (AW - 0.08), 0, zz, s * AW, spg, zz + 0.2, "trim");
  }
  slab(zb, ARC.z0, false);

  // shapes in a face's plane: x across, y up, w outward from the face
  for (const nz of [1, -1]) {
    const zf = nz > 0 ? z0 : zb, north = nz > 0;
    const fb = (x0, x1, y0, y1, w0, w1, m, t) => B.box(x0, y0, zf + nz * w0, x1, y1, zf + nz * w1, m, t);
    const both = (x0, x1, y0, y1, w0, w1, m, t) => { fb(x0, x1, y0, y1, w0, w1, m, t); fb(-x1, -x0, y0, y1, w0, w1, m, t); };
    // a ring (r0..r1 round cx, cy; the upper half if `half`) in the face, w0..w1
    const ring = (cx, cy, r0, r1, w0, w1, m, half) => {
      const n = Math.round(2 * r1 / CELL), g = new Uint8Array(n * n);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const dx = (i + 0.5) * CELL - r1, dy = (j + 0.5) * CELL - r1, d = Math.hypot(dx, dy); if (d >= r0 && d < r1 && (!half || dy >= 0)) g[j * n + i] = 1; }
      greedy(g, n, n, (L, i0, j0, i1, j1) => fb(cx - r1 + i0 * CELL, cx - r1 + i1 * CELL, cy - r1 + j0 * CELL, cy - r1 + j1 * CELL, w0, w1, m));
    };
    // a rusticated base course and a plinth moulding
    both(AW, HW, 0, 1.1, 0, 0.12, "plinth");
    both(AW, HW, 1.1, 1.25, 0, 0.2, "trim");
    // the archivolt: two fasciae and a gilt fillet, the arch's own reveal moulded
    ring(0, SP, AW, AW + 0.45, 0, 0.14, "trim", true);
    ring(0, SP, AW + 0.45, AW + 0.78, 0, 0.24, "trim", true);
    ring(0, SP, AW + 0.78, AW + 0.88, 0, 0.3, G, true);
    ring(0, SP, AW - 0.12, AW, -0.4, 0.06, G, true);
    both(AW - 0.12, AW, 0.2, SP, -0.4, 0.06, "trim");
    // the imposts: a moulded band from the arch to the columns at the springing
    both(AW, COLX - COLR, SP - 0.45, SP - 0.25, 0, 0.18, "trim"); both(AW - 0.1, COLX - COLR, SP - 0.25, SP, 0, 0.28, "trim"); both(AW, COLX - COLR, SP - 0.3, SP - 0.25, 0.18, 0.3, G);
    // the keystone, its face a gilded boss
    fb(-0.42, 0.42, CROWN - 0.15, 10.2, 0, 0.42, "marble"); fb(-0.52, 0.52, 9.9, 10.2, 0, 0.5, "trim");
    fb(-0.22, 0.22, CROWN + 0.15, CROWN + 0.7, 0.42, 0.5, G); fb(-0.12, 0.12, CROWN + 0.25, CROWN + 0.6, 0.5, 0.56, G);
    // gilded roundels (wreaths) in the spandrels
    for (const s of [-1, 1]) { ring(s * 2.72, 9.38, 0.28, 0.46, 0, 0.14, G); ring(s * 2.72, 9.38, 0, 0.28, 0, 0.06, "marble"); fb(s * 2.72 - 0.08, s * 2.72 + 0.08, 9.3, 9.46, 0.06, 0.14, G); }
    // columns: pedestals, marble shafts (half sunk in the piers), gilded bases and capitals
    for (const s of [-1, 1]) {
      const c = s * COLX;
      fb(c - 0.55, c + 0.55, 0, 1.6, 0, 0.9, "stone"); fb(c - 0.62, c + 0.62, 0, 0.22, 0, 0.98, "trim"); fb(c - 0.62, c + 0.62, 1.5, 1.68, 0, 0.98, "trim");
      fb(c - 0.3, c + 0.3, 0.45, 1.25, 0.9, 0.94, G); // a gilt panel on the pedestal
      const w = 0.45, shaft = (r, y0, y1, m) => { for (let x = -r; x < r - 1e-6; x += 0.1) { const h = Math.sqrt(Math.max(0, r * r - (x + 0.05) ** 2)); fb(c + x, c + x + 0.1, y0, y1, Math.max(0, w - h), w + h, m); } };
      shaft(COLR + 0.1, 1.68, 1.84, G); shaft(COLR + 0.04, 1.84, 1.98, "trim");
      shaft(COLR, 1.98, 9.2, "marble");
      for (let k = 0; k < 4; k++) fb(c - 0.025 + (k - 1.5) * 0.16, c + 0.025 + (k - 1.5) * 0.16, 2.1, 9.1, w + COLR - 0.04, w + COLR + 0.0, "trim"); // fluting's fillets
      shaft(COLR + 0.03, 9.2, 9.32, G); shaft(COLR + 0.12, 9.32, 9.62, G); shaft(COLR + 0.22, 9.62, 9.9, G);
      fb(c - 0.6, c + 0.6, 9.9, 10.2, 0, w + 0.6, "trim");
    }
    // niches for saints on the canal face: round heads, gilt conches, sills
    if (north) for (const s of [-1, 1]) {
      const a = NICHE.a, b = NICHE.b, m = (a + b) / 2, r = (b - a) / 2, spg = NICHE.v1 - r;
      ring(s * m, spg, 0, r, -NICHE.deep, -NICHE.deep + 0.06, G, true);
      ring(s * m, spg, r, r + 0.16, 0, 0.1, "trim", true);
      fb(s * m - r - 0.16, s * m - r, NICHE.v0, spg, 0, 0.1, "trim"); fb(s * m + r, s * m + r + 0.16, NICHE.v0, spg, 0, 0.1, "trim");
      fb(s * m - r - 0.2, s * m + r + 0.2, NICHE.v0 - 0.16, NICHE.v0, -NICHE.deep, 0.22, "trim");
      fb(s * m - 0.3, s * m + 0.3, NICHE.v0 - 0.5, NICHE.v0 - 0.2, 0, 0.08, G); // a gilt tablet under the sill
      (B.statues || (B.statues = [])).push([s * m, NICHE.v0, z0 - NICHE.deep / 2, "saint", 1.0, 0]);
    } else for (const s of [-1, 1]) { // a gilt tablet in a moulded frame on each pier of the Tower face
      const m = (NICHE.a + NICHE.b) / 2; fb(s * m - 0.55, s * m + 0.55, 2.2, 3.9, 0, 0.1, "trim"); fb(s * m - 0.42, s * m + 0.42, 2.33, 3.77, 0.1, 0.14, "marble");
      for (let y = 2.55; y < 3.6; y += 0.22) fb(s * m - 0.3, s * m + 0.3, y, y + 0.08, 0.14, 0.16, G);
    }
    // lanterns on bronze brackets over the niches / tablets
    for (const s of [-1, 1]) {
      const x = s * (NICHE.a + NICHE.b) / 2, y = 4.4;
      fb(x - 0.04, x + 0.04, y - 0.3, y, 0, 0.55, "bronze"); fb(x - 0.04, x + 0.04, y - 0.3, y + 0.05, 0.5, 0.58, "bronze");
      fb(x - 0.17, x + 0.17, y - 0.75, y - 0.3, 0.37, 0.71, "lamp"); fb(x - 0.2, x + 0.2, y - 0.3, y - 0.22, 0.34, 0.74, G); fb(x - 0.2, x + 0.2, y - 0.83, y - 0.75, 0.34, 0.74, G);
      B.lights.push([x, y - 0.5, zf + nz * 0.54]);
    }
    // the entablature, breaking forward over the columns: architrave, frieze with a gilt band, a dentilled cornice
    const ent = (x0, x1, f) => {
      fb(x0, x1, 10.2, 10.62, 0, 0.3 + f, "trim");
      fb(x0, x1, 10.62, 11.08, 0, 0.24 + f, "stone", 0.3); fb(x0, x1, 10.79, 10.9, 0.24 + f, 0.28 + f, G);
      fb(x0, x1, 11.08, 11.22, 0, 0.42 + f, "trim");
      for (let x = x0 + 0.04; x < x1 - 0.1; x += 0.22) fb(x, x + 0.12, 11.22, 11.4, 0.36 + f, 0.52 + f, "trim");
      fb(x0, x1, 11.22, 11.4, 0, 0.36 + f, "trim");
      fb(x0, x1, 11.4, 11.62, 0, 0.7 + f, "trim"); fb(x0, x1, 11.62, 11.7, 0, 0.62 + f, G);
    };
    ent(-COLX + 0.62, COLX - 0.62, 0); for (const s of [-1, 1]) ent(s > 0 ? COLX - 0.62 : -HW - 0.05, s > 0 ? HW + 0.05 : -COLX + 0.62, 0.6);
    // the attic: pedestals over the columns, an inscription in gilt letters between them
    both(COLX - 0.62, HW + 0.05, 11.7, 14.3, 0, 0.6, "stone"); both(COLX - 0.4, HW - 0.15, 12.3, 13.7, 0.6, 0.66, G);
    fb(-3.0, 3.0, 11.7, 11.95, 0, 0.22, "trim"); fb(-2.9, 2.9, 11.95, 14.0, 0, 0.12, "marble"); fb(-3.0, 3.0, 14.0, 14.3, 0, 0.22, "trim");
    for (let line = 0; line < 2; line++) { const y = 13.25 - line * 0.72; let x = -2.55; let k = 0; while (x < 2.45) { const w = 0.1 + 0.16 * h1j(k + line * 31 + (north ? 0 : 97), 3.7); if (h1j(k, line + (north ? 1 : 5)) > 0.18) fb(x, Math.min(2.55, x + w), y - 0.42, y, 0.12, 0.16, G); x += w + 0.08; k++; } }
    // the crowning cornice, a blocking course, gilded finials on the pedestals
    fb(-HW - 0.05, HW + 0.05, 14.3, 14.5, 0, 0.45, "trim"); both(COLX - 0.62, HW + 0.05, 14.3, 14.5, 0, 1.05, "trim");
    fb(-HW - 0.05, HW + 0.05, 14.5, 14.75, 0, 0.6, "trim"); both(COLX - 0.62, HW + 0.05, 14.5, 14.75, 0, 1.2, "trim"); fb(-HW - 0.05, HW + 0.05, 14.75, 14.82, 0, 0.5, G);
    fb(-HW, HW, 15.0, 15.7, -0.4, 0, "stone"); fb(-HW, HW, 15.7, 15.82, -0.45, 0.05, "trim");
    for (const s of [-1, 1]) { const c = s * COLX, w = 0.3; fb(c - 0.4, c + 0.4, 15.0, 15.35, w - 0.4, w + 0.4, "trim"); fb(c - 0.28, c + 0.28, 15.35, 15.55, w - 0.28, w + 0.28, G); fb(c - 0.2, c + 0.2, 15.55, 16.25, w - 0.2, w + 0.2, G); fb(c - 0.28, c + 0.28, 15.75, 16.05, w - 0.28, w + 0.28, G); fb(c - 0.08, c + 0.08, 16.25, 16.75, w - 0.08, w + 0.08, G); }
    fb(-0.5, 0.5, 15.82, 16.4, -0.3, 0.1, "trim"); fb(-0.3, 0.3, 16.4, 16.6, -0.2, 0.0, G); // a crest over the keystone
  }
  // the roof: a stone terrace inside the parapets
  B.box(-HW, TOP, zb + 0.4, HW, TOP + 0.3, z0 - 0.4, "stone", 0.5);

  // the vault: moulded transverse ribs on pilaster strips, gilded bosses between them, lamps hung from the crown
  const RIBS = [z0 - 4.6, z0 - 7.0, z0 - 9.4, zb + 1.2];
  for (const zr of RIBS) {
    const n = Math.round(2 * AW / CELL), nv = Math.round(AW / CELL), g = new Uint8Array(n * nv);
    for (let j = 0; j < nv; j++) for (let i = 0; i < n; i++) { const dx = (i + 0.5) * CELL - AW, dy = (j + 0.5) * CELL, d = Math.hypot(dx, dy); if (d >= AW - 0.16 && d < AW) g[j * n + i] = 1; }
    greedy(g, n, nv, (L, i0, j0, i1, j1) => B.box(-AW + i0 * CELL, SP + j0 * CELL, zr - 0.25, -AW + i1 * CELL, SP + j1 * CELL, zr + 0.25, "trim"));
    for (const s of [-1, 1]) { B.box(s * (AW - 0.16), 0, zr - 0.3, s * AW, SP, zr + 0.3, "trim"); B.box(s * (AW - 0.22), SP - 0.3, zr - 0.35, s * AW, SP, zr + 0.35, "trim"); }
  }
  for (let k = 0; k < RIBS.length - 1; k++) {
    const za = RIBS[k + 1] + 0.25, zz = RIBS[k] - 0.25, zm = (za + zz) / 2;
    for (const a of [Math.PI / 6, Math.PI / 3, Math.PI / 2, Math.PI * 2 / 3, Math.PI * 5 / 6]) { const x = Math.cos(a) * (AW - 0.04), y = SP + Math.sin(a) * (AW - 0.04); for (const z of [zm - (zz - za) / 4, zm + (zz - za) / 4]) B.box(x - 0.09, y - 0.09, z - 0.09, x + 0.09, y + 0.09, z + 0.09, G); }
    if (k === 1 || k === 2) { B.box(-0.01, CROWN - 2.2, zm - 0.01, 0.01, CROWN - 0.05, zm + 0.01, "iron"); B.box(-0.2, CROWN - 2.75, zm - 0.2, 0.2, CROWN - 2.2, zm + 0.2, "lamp"); B.box(-0.24, CROWN - 2.25, zm - 0.24, 0.24, CROWN - 2.15, zm + 0.24, G); B.box(-0.24, CROWN - 2.82, zm - 0.24, 0.24, CROWN - 2.72, zm + 0.24, G); B.lights.push([0, CROWN - 2.5, zm]); }
  }
  // the iron gates, opened back against the vault's walls by the canal mouth, gilt spear heads
  for (const s of [-1, 1]) {
    const x = s * (AW - 0.3), za = z0 - 3.75, zz = za - (AW - 0.35);
    for (let z = za; z > zz; z -= 0.15) { B.box(x - 0.016, 0.05, z - 0.016, x + 0.016, 4.9, z + 0.016, "iron"); B.box(x - 0.035, 4.9, z - 0.035, x + 0.035, 5.1, z + 0.035, G); }
    for (const y of [0.2, 1.4, 2.6, 4.6]) B.box(x - 0.025, y, zz, x + 0.025, y + 0.06, za, "iron");
  }
}

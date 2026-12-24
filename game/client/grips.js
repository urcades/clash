// The hands on a gun, for main.js: a hand model of its own, a fist closed
// round a pistol's grip, a palm cupping a long gun's fore-end, a hand
// wrapped over the other, drawn in place of the body's own hand (whose
// fingers are one slab on one joint and can hold nothing) while the gun is
// held in its pose. Each is a set of cells CELL_MM across in the gun's own
// frame (x down its grip, y along its bore, z to its right), so it is on
// the gun whatever the arm does; Gun.pose brings the arm's wrist to WRIST.
// A body whose hand has lost much of itself keeps its own. Pure; assigns
// window.Grips.
window.Grips = (() => {
  const CELL_MM = 10;
  // Where the wrist joint is (m, the gun's frame, for a right hand; z is
  // turned over for a left one) from what the hand holds: the middle of the
  // grip `deep` m from its middle to its front and back ("fist", "over"),
  // the middle of the fore-end's under side `half` m wide each way ("cup").
  const WRIST = {
    fist: (deep) => [0.05, -deep - 0.075, 0.012],
    over: (deep) => [0.075, -deep - 0.055, 0.05],
    cup: (half) => [0.055, -0.09, half + 0.012],
  };

  // The cells of hand `kind` ("fist", "over", "cup") of `side` ("right",
  // "left"), `size` (mm: the grip's half depth, or the fore-end's half
  // width): [{ x, y, z, tone, finger }], tone a share of the hand's colour
  // (darker between the fingers), finger whether it is one (else the palm).
  const CACHE = new Map();
  function hand(kind, side, size) {
    const s = Math.round(size), key = `${kind}|${side}|${s}`;
    if (!CACHE.has(key)) CACHE.set(key, build(kind, side, s));
    return CACHE.get(key);
  }
  function build(kind, side, s) {
    const cells = new Map(), C = CELL_MM;
    const put = (x, y, z, tone, finger) => cells.set(`${x},${y},${z}`, { x, y, z: side === "left" ? -z : z, tone, finger });
    // a box (mm, lo..hi each way)
    const box = (x0, x1, y0, y1, z0, z1, tone = 1, finger = false) => {
      for (let x = Math.ceil(x0 / C); x < x1 / C - 1e-9; x++) for (let y = Math.ceil(y0 / C); y < y1 / C - 1e-9; y++) for (let z = Math.ceil(z0 / C); z < z1 / C - 1e-9; z++) put(x, y, z, tone, finger);
    };
    // a limb from a to b (mm), ra to rb thick (flat: its z that share of it)
    const limb = (a, b, ra, rb, flat = 1) => {
      const r = Math.max(ra, rb), lo = a.map((v, k) => Math.floor((Math.min(v, b[k]) - r) / C)), hi = a.map((v, k) => Math.ceil((Math.max(v, b[k]) + r) / C));
      const d = b.map((v, k) => v - a[k]), l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1;
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
        const p = [x * C - a[0], y * C - a[1], z * C - a[2]], u = Math.max(0, Math.min(1, (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / l2));
        const q = p.map((v, k) => v - d[k] * u);
        if (Math.hypot(q[0], q[1], q[2] / flat) <= ra + (rb - ra) * u) put(x, y, z, 1, false);
      }
    };
    const W = WRIST[kind](s / 1000).map((v) => 1000 * v), T = 10;
    if (kind === "fist") {
      // the heel behind the grip, on down to the wrist; the palm along its
      // right side; the web and the ball of the thumb over the back of it
      limb([18, -s - 14, 14], W, 30, 24, 0.85);
      box(-18, 58, -s - 20, s - 8, T, T + 20);
      box(-22, 8, -s - 28, -s, -T - 8, T + 20);
      // three fingers round the front and back along the left side
      for (let k = 0; k < 3; k++) {
        const x = 2 + 20 * k, tip = -s + 14 + 6 * k;
        box(x, x + 20, s - 12, s + 20, T, T + 20, 1, true);
        box(x, x + 20, s, s + 20, -T - 18, T + 20, 1, true);
        box(x, x + 20, tip, s + 20, -T - 20, -T, 1, true);
      }
      // the first finger along the frame, its tip on the trigger
      box(-20, 0, s - 12, s + 32, T, T + 20, 1, true);
      box(-14, 4, s + 14, s + 32, -T + 2, T + 10, 1, true);
      // the thumb forward along the other side
      box(-26, -6, -s - 10, s + 12, -T - 20, -T, 1, true);
    } else if (kind === "over") {
      limb([30, -s + 2, T + 34], W, 28, 24, 0.85);
      box(-4, 62, -s - 6, s + 14, T + 20, T + 40);
      for (let k = 0; k < 4; k++) {
        const x = 0 + 18 * k, y = s + 20, far = k === 3 ? 8 : 0;
        box(x, x + 18, y - 12, y + 18, T + 14, T + 38, 1, true);
        box(x, x + 18, y, y + 18, -T - 30, T + 38, 1, true);
        box(x, x + 18, y - 30 + far, y + 18, -T - 38, -T - 20, 1, true);
      }
      box(-22, -2, -s + 8, s + 40, T + 18, T + 38, 1, true); // (its thumb under the other's, along the frame)
    } else {
      // the palm flat under the fore-end, the wrist behind and to its side
      limb([22, -34, s * 0.4], W, 26, 23, 0.95);
      box(4, 26, -40, 40, -s - 8, s + 12);
      // four fingers up its far side, the thumb up the near one
      for (let k = 0; k < 4; k++) box(-26 + (k === 0 || k === 3 ? 8 : 0), 22, -38 + 20 * k, -18 + 20 * k, -s - 22, -s - 2, 1, true);
      box(-24, 22, -26, -4, s + 2, s + 22, 1, true);
    }
    // the creases between the fingers, and their joints, a little darker
    const out = [];
    for (const c of cells.values()) {
      if (c.finger) {
        const across = kind === "cup" ? c.y * C + 38 : c.x * C - (kind === "over" ? 0 : 2), pitch = kind === "over" ? 18 : 20;
        const near = Math.abs(across / pitch - Math.round(across / pitch));
        c.tone = near < 0.05 ? 0.8 : 1;
      }
      out.push(c);
    }
    return out;
  }
  // The cells as Voxels.put's rows, in colours `palm` and `fingers` (rgb).
  function voxels(kind, side, size, palm, fingers) {
    return hand(kind, side, size).map((c) => ({ x: c.x, y: c.y, z: c.z, rgb: (c.finger ? fingers : palm).map((v) => Math.round(Math.min(255, v * c.tone))) }));
  }
  // The matrix (column-major, into `out`) such a hand is drawn with: the
  // gun's (`gun`), moved to `at` (m, the gun's frame), each cell CELL_MM
  // where the body's are `m` metres.
  function matrix(gun, at, m, out) {
    const k = CELL_MM / 1000 / m;
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) out[4 * c + r] = gun[4 * c + r] * k;
    for (let r = 0; r < 3; r++) out[12 + r] = gun[12 + r] + gun[r] * at[0] + gun[4 + r] * at[1] + gun[8 + r] * at[2];
    out[3] = out[7] = out[11] = 0;
    out[15] = 1;
    return out;
  }

  // A limb seen close to (the viewer's own forearm): its cells `cells`
  // ([{ x, y, z, rgb }], a body part's, whole) again at half their size, its
  // steps rounded off: a half cell is kept where at least half of what is
  // within ROUND of it is the limb. Wounds and armour stay as they are in
  // the cells. Each is drawn by the part's bone × FINE (`fineMatrix`).
  const BALL = [];
  for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) for (let z = -3; z <= 3; z++) if (Math.hypot(x, y, z) <= 2.9) BALL.push([x, y, z]);
  function fine(cells) {
    const at = new Map(), key = (x, y, z) => ((x + 128) * 256 + y + 128) * 256 + z + 128, seen = new Set(), out = [];
    for (const c of cells) at.set(key(c.x, c.y, c.z), c);
    for (const c of cells) for (let dx = -1; dx <= 2; dx++) for (let dy = -1; dy <= 2; dy++) for (let dz = -1; dz <= 2; dz++) {
      const x = 2 * c.x + dx, y = 2 * c.y + dy, z = 2 * c.z + dz, k = key(x, y, z);
      if (seen.has(k)) continue;
      seen.add(k);
      let n = 0, near = null, best = Infinity;
      for (const b of BALL) {
        const o = at.get(key((x + b[0]) >> 1, (y + b[1]) >> 1, (z + b[2]) >> 1));
        if (!o) continue;
        n++;
        const d = b[0] * b[0] + b[1] * b[1] + b[2] * b[2];
        if (d < best) { best = d; near = o; }
      }
      if (2 * n >= BALL.length) out.push({ x, y, z, rgb: near.rgb });
    }
    return out;
  }
  // Bone `b` of `bones` for such a limb, into `out`.
  function fineMatrix(bones, b, m, out) {
    const o = 16 * b;
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) out[4 * c + r] = bones[o + 4 * c + r] / 2;
    for (let r = 0; r < 3; r++) out[12 + r] = bones[o + 12 + r] - ((bones[o + r] + bones[o + 4 + r] + bones[o + 8 + r]) * m) / 4;
    out[3] = out[7] = out[11] = 0;
    out[15] = 1;
    return out;
  }

  return { CELL_MM, WRIST, hand, voxels, matrix, fine, fineMatrix };
})();

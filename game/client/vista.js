// The tower greybox's far view (docs/superpowers/specs/2026-12-17-tower-
// greybox.md): what lies past the place's field, and the cloud deck. The
// place is 1.3 km across; past it the land of the locked coarse model
// (the diorama "The Tower, coarse", its "Sea to Sierra"): the ocean west,
// golden coastal hills, a farmed valley, a snowy range ~4.6 km high far
// inland east; and over all of it the cloud deck of the early climb,
// floors 21 to 40 (1.92 to 3.94 km up), heavy with small breaks.
//
// Two passes, each drawn by Render.draw when `frame.vista` is given:
//   Vista.far(V, gl, f): after the sky, before the place: the land and the
//     sea, with its own projection (5 m .. 400 km), then the depth cleared,
//     so the place (always nearer: it is inside the field) draws over it.
//     f: { view, proj, eye ([x, y, z] m), light (Sky.at's) }.
//     (the title's far shot, title.js) optional: f.near (m: the nearest
//     drawn; far off, a near of 5 m leaves the depth too coarse for the
//     Tower's face), f.haze (the air's haze, x its own), f.keyed (true: lit
//     from light.key, the moon by night, not from the sun under the land),
//     f.glint (toward what the sea throws back; none: the light), f.lamps
//     (the lit windows' brightness, x their own), f.keepDepth (true: the depth left for the clouds after it).
//   Vista.near(V, gl, f): after the place and the see-through things, over
//     the scene: the clouds marched along each pixel's ray up to what is
//     solid there (the scene's depth, texture unit f.depthUnit), and the
//     haze of the air by distance. f: { invViewProj, eye, light, depthUnit,
//     t (s), fb (the scene's framebuffer, bound again after), size ([w, h]) }.
//   Vista.create(opts) → V: { cover (0..1: the deck's cover; heavy by
//     default), clouds (false: none), div (the clouds marched at 1 / div of
//     the screen's size, 2 by default) }; its programs are made on the first
//     pass (Vista.far or near), on that gl.
//     (the Tower's world, 2026-12-18) opts.lift (m): the place stands this
//     high up the Tower (a floor of it, as Shellshock's yard): the land and
//     the clouds drawn as if the eye were that much higher; opts.drum
//     ({ r, below, above } m): the Tower's drum round that floor, drawn
//     from the land up to the top but for the floor's own band (from
//     `below` under the place's 0 to `above` over it).
//     (the meadow, 2026-12-20) opts.at ({ x, z } m): the place stands this
//     far from the Tower's axis on the land, out in the country: the land
//     there smoothed under the place's ground (its 0 the land's height
//     there, `Vista.groundAt`), and the Tower and its town drawn whole far
//     off, as from the ground (its floor band filled), the clouds stopping
//     at it. opts.bare (true): without the meadow's road and farms
//     (title.js: from too far to see them).
//   Vista.DECK: [bottom, top] m, the deck's slab; Vista.weather(y) → the
//     conditions at height y m ({ tempC, windMs, pressure (kPa) }: the real
//     lapse rate from a 16 °C day at the foot, the wind rising with height).
window.Vista = (() => {
  const FLOOR = 96;
  const DECK = [20 * FLOOR, 41 * FLOOR]; // the slab the deck's clouds live in (m)
  const HEAVY = 0.72 - 0.84 * 0.42; // the diorama's "Early climb: heavy cover"
  const DECK_OVER = 170; // (the Tower's world, 2026-12-19) a floor's deck foot: this high over the floor (m), clear of its ceiling

  // ---- the land (the diorama's heightAt / colourAt, Sea to Sierra, in its 4 m units) ----
  function hash(a, b, c, d) { let h = (a | 0) * 374761393 + (b | 0) * 668265263 + (c | 0) * 1274126177 + (d | 0) * 2246822519; h = (h ^ (h >>> 13)) * 1274126177; h = h ^ (h >>> 16); return (h >>> 0) / 4294967296; }
  function vnoise(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash(xi, yi, s, 1), b = hash(xi + 1, yi, s, 1), c = hash(xi, yi + 1, s, 1), d = hash(xi + 1, yi + 1, s, 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm2(x, y, s) { let t = 0, a = 0.5; for (let i = 0; i < 5; i++) { t += a * vnoise(x, y, s + i); x *= 2.03; y *= 2.03; a *= 0.5; } return t; }
  function heightAt(x, y) {
    const d = Math.hypot(x, y), flat = Math.min(1, Math.max(0, (d - 500) / 900));
    const hills = (fbm2(x / 3000, y / 3000, 5) - 0.45) * 90;
    let h = 0, water = false;
    const coast = -1300 + (fbm2(0, y / 2600, 6) - 0.5) * 1800 + (fbm2(x / 900, y / 900, 4) - 0.5) * 200;
    if (x < coast) water = true;
    else {
      const cx = x - coast;
      h = hills * 0.4;
      if (cx < 250) h += 20 + (cx / 250) * 30;
      const coastal = Math.max(0, 1 - Math.abs(x - 3500) / 3800);
      h += coastal * (fbm2(x / 1400, y / 1400, 12) * 190);
      const sierra = Math.max(0, x - 19000) / 9000;
      h += Math.min(1, sierra) * sierra * 700 * (0.6 + fbm2(x / 3000, y / 3000, 13) * 0.7) + (fbm2(x / 800, y / 800, 14) - 0.5) * sierra * 120;
      h = Math.min(h, 1150);
    }
    return { h: water ? -2 : Math.max(-1, h) * flat - 0.05, water };
  }
  function colourAt(x, y, h, water) {
    if (water) return [44, 74, 94];
    const d = Math.hypot(x, y);
    const forest = fbm2(x / 1800, y / 1800, 11) > 0.56;
    if (h > 650) return [236, 238, 242];
    if (h > 380) return [118, 112, 106];
    if (x < 8000 && !(d < 2200)) return forest ? [58, 72, 40] : [170, 150, 88];
    if (x > 19000 && h > 120) return forest ? [34, 56, 36] : [64, 86, 52];
    if (forest) return [42, 66, 38];
    if (d < 2200 || (x >= 8000 && x < 19500)) {
      const P = [[93, 122, 58], [122, 138, 68], [163, 154, 90], [79, 106, 51], [140, 128, 72], [110, 98, 60]];
      return P[Math.floor(hash(Math.floor(x / 70), Math.floor(y / 70), 3, 91) * P.length)];
    }
    return [74, 98, 52];
  }
  // the land's mesh (m): a fine grid 12 km across, and a coarse one out to
  // 240 km whose rows crowd toward the middle; what lies inside the field
  // (FIELD m round the middle) sunk under the place's own ground
  const FIELD = 640;
  // (the meadow) the land's height (m) at land point x, z (m)
  const groundAt = (x, z) => { const t = heightAt(x / 4, z / 4); return t.water ? -1.6 : t.h * 4; };
  // (the meadow) a place out in the country at `at`: its patch, 4 km
  // across at 20 m, rolling hills of grass and straw (Ed: "rolling green
  // hills, or maybe yellow-green hills") laid over the land, smoothed flat
  // under the place's ground (PATCH_IN m round it), kept low toward the
  // Tower (the view the place is for) and fading into the land's own by the
  // patch's edge; the big grids sunk out of sight under it
  // (Ed 2026-12-20) the city round, out to TOWN_R (m), its wall round it;
  // its gates by bearing (a: rad, from +x toward +z; w: the opening, m):
  // the four great gates and four posterns between
  const TOWN_R = 478;
  const GATES = [
    { name: "north", a: Math.atan2(478, -28), w: 8, great: true }, { name: "east", a: 0, w: 8, great: true },
    { name: "south", a: -Math.PI / 2, w: 8, great: true }, { name: "sea", a: Math.PI, w: 8, great: true },
    { name: "ne", a: Math.PI / 4, w: 4 }, { name: "se", a: -Math.PI / 4, w: 4 }, { name: "sw", a: (-3 * Math.PI) / 4, w: 4 }, { name: "nw", a: (3 * Math.PI) / 4, w: 4 },
  ];
  const PATCH = 2000, PATCH_IN = 40, PATCH_ROLL = 220;
  // the meadow's down: its top RAISE m over the land there, square under
  // the place (its field, PATCH_IN m each way) and falling away from its
  // edge, steep first, to the rolling land DOME m out: from the field's edge
  // the town is seen far below past the brow
  const RAISE = 180, DOME = 1100;
  function rollAt(at, wx, wz) {
    const dx = wx - at.x, dz = wz - at.z, r = Math.hypot(dx, dz);
    const near = Math.min(1, Math.max(0, (r - PATCH_IN) / (PATCH_ROLL - PATCH_IN)));
    const edge = Math.min(1, Math.max(0, (PATCH - 80 - Math.max(Math.abs(dx), Math.abs(dz))) / 500));
    // toward the Tower (from the place to the axis) the hills kept low
    const tx = -at.x, tz = -at.z, tl = Math.hypot(tx, tz) || 1, along = (dx * tx + dz * tz) / tl, across = Math.abs(dx * tz - dz * tx) / tl;
    const view = along > 0 ? Math.min(1, Math.max(0, (across - along * 0.12 - 60) / 300)) : 1;
    const roll = (fbm2(wx / 400, wz / 400, 31) - 0.42) * 130 + (fbm2(wx / 150, wz / 150, 32) - 0.5) * 26;
    const sm = (k) => k * k * (3 - 2 * k);
    return { lift: roll * sm(near) * sm(edge) * (0.25 + 0.75 * view), flat: sm(near), edge: sm(edge) };
  }
  // the fields round the meadow: a patchwork of plots (leaning off the
  // grid), each its own green, yellow-green, straw or fallow, hedged with
  // dark lines, over a slow wash that yellows whole slopes
  const FIELDS_R = 9000;
  const FIELD_KINDS = [[84, 122, 50], [100, 136, 58], [124, 146, 64], [150, 152, 74], [176, 162, 88], [70, 104, 44], [128, 108, 70]];
  // the patch's ground at (wx, wz) (m): flat at the place's own height under
  // it, falling off the down to the land's (and the hills on it) beyond
  function patchAt(at, wx, wz) {
    const t = heightAt(wx / 4, wz / 4);
    const ground = t.water ? -1.6 : t.h * 4, R = rollAt(at, wx, wz);
    const ax = Math.abs(wx - at.x), az = Math.abs(wz - at.z), r = Math.hypot(ax, az), sq = Math.min(1, Math.max(0, (r - 40) / 400));
    const rr = Math.max(ax, az) + (r - Math.max(ax, az)) * sq * sq * (3 - 2 * sq), w = Math.min(1, Math.max(0, (rr - PATCH_IN) / (DOME - PATCH_IN)));
    return { gy: at.y - 0.2 + (ground + R.lift - at.y + 0.2) * (1 - (1 - w) * (1 - w)), rr };
  }
  const PATCH_N = 301, INNER_N = 241;
  // the drawn land's height at (wx, wz) (m), as its triangles have it: the
  // patch's round the meadow, else the finer grid's
  function landY(at, wx, wz) {
    const tri = (x0, step, n, h, x, z) => {
      const fi = (x - x0) / step, fj = (z - (at && h === hp ? at.z - PATCH : -12000)) / step;
      const i = Math.max(0, Math.min(n - 2, Math.floor(fi))), j = Math.max(0, Math.min(n - 2, Math.floor(fj))), fx = fi - i, fz = fj - j;
      const X = (k) => x0 + k * step, Z = (k) => (at && h === hp ? at.z - PATCH : -12000) + k * step;
      if (fx + fz <= 1) { const a = h(X(i), Z(j)); return a + fx * (h(X(i + 1), Z(j)) - a) + fz * (h(X(i), Z(j + 1)) - a); }
      const d = h(X(i + 1), Z(j + 1)); return d + (1 - fx) * (h(X(i), Z(j + 1)) - d) + (1 - fz) * (h(X(i + 1), Z(j)) - d);
    };
    const hp = (x, z) => patchAt(at, x, z).gy;
    const hi = (x, z) => { const t = heightAt(x / 4, z / 4); return t.water ? -1.6 : t.h * 4; };
    if (at && Math.abs(wx - at.x) < PATCH - 200 && Math.abs(wz - at.z) < PATCH - 200) return tri(at.x - PATCH, (2 * PATCH) / (PATCH_N - 1), PATCH_N, hp, wx, wz);
    return tri(-12000, 24000 / (INNER_N - 1), INNER_N, hi, wx, wz);
  }
  // (the meadow, Ed 2026-12-20: "a dirt road leading out from the field,
  // winding out towards the city, maybe spindly windmills or other sensible
  // structures in the landscape between the meadow and the city/tower, all
  // to convey the sense of scale") the road's line: from the field's edge
  // on the Tower's side, winding, to the town's wall
  function roadLine(at) {
    // from the field's edge, winding, to the North Gate; its last stretch straight in from the north
    const G = [-28 - 0.0586 * 130, TOWN_R + 130], dx = G[0] - at.x, dz = G[1] - at.z, tl = Math.hypot(dx, dz), ux = dx / tl, uz = dz / tl, vx = -uz, vz = ux;
    const L = tl - 40, pts = [];
    for (let d = 0; d <= L; d += 8) {
      const t = d / L, env = Math.sin(Math.PI * t);
      const off = (240 * Math.sin(t * Math.PI * 3.1 + 0.6) + 70 * Math.sin(t * Math.PI * 9.3 + 2.1)) * env * Math.min(1, d / 260);
      pts.push([at.x + ux * (40 + d) + vx * off, at.z + uz * (40 + d) + vz * off]);
    }
    for (let d = 120; d >= 0; d -= 8) pts.push([-28 - 0.0586 * (6 + d), TOWN_R + 6 + d]); // (out of the gate, along its bearing)
    return pts;
  }
  // the farmsteads (their lights, their houses): out over the country and
  // along the road
  function farmsOf(at) {
    const farms = [];
    let seed = 500;
    const R = () => hash(seed++, 11, 43, 9);
    const ok = (x, z) => !heightAt(x / 4, z / 4).water && Math.hypot(x, z) > TOWN_R + 150 && (!at || Math.hypot(x - at.x, z - at.z) > 300);
    for (let f = 0; f < 140; f++) {
      const a = R() * Math.PI * 2, r = TOWN_R + 300 + R() * 9500, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (ok(x, z)) farms.push({ x, z, a: R() * Math.PI, n: 1 + Math.floor(R() * 4), mill: R() < 0.18 });
    }
    if (at) {
      const line = roadLine(at);
      for (let k = 30; k < line.length - 20; k += 22 + Math.floor(R() * 26)) {
        const [x, z] = line[k], [x2, z2] = line[k + 1], dx = x2 - x, dz = z2 - z, dl = Math.hypot(dx, dz) || 1, side = R() < 0.5 ? -1 : 1, o = 40 + R() * 160;
        const fx = x - (dz / dl) * o * side, fz = z + (dx / dl) * o * side;
        if (ok(fx, fz)) farms.push({ x: fx, z: fz, a: Math.atan2(dz, dx) + (R() - 0.5) * 0.6, n: 1 + Math.floor(R() * 3), mill: R() < 0.45 });
      }
    }
    return farms;
  }
  // the road, the farmsteads, the windmills, the trees by the road: the
  // tower mesh's format (pos, nrm, col with its flag, ix), in the land's frame
  function countryMesh(at) {
    const pos = [], nrm = [], col = [], ix = [];
    const vert = (p, n, c) => { pos.push(p[0], p[1], p[2]); nrm.push(n[0], n[1], n[2]); col.push(c[0], c[1], c[2], 0); return pos.length / 3 - 1; };
    const quad = (a, b, c, e, n, cl) => { const i = vert(a, n, cl), j = vert(b, n, cl), k = vert(c, n, cl), l = vert(e, n, cl); ix.push(i, j, k, i, k, l, i, k, j, i, l, k); };
    const sh = (c, k) => c.map((v) => Math.min(255, Math.round(v * k)));
    // a box at (x, y, z) turned a, w (along) by d (across), y..y+h; a roof ridge of rise r along it
    const box = (x, y, z, a, w, d, h, c, roof = 0, rc = null) => {
      const ux = Math.cos(a), uz = Math.sin(a), vx = -uz, vz = ux;
      const P = (s, t, yy) => [x + ux * s + vx * t, yy, z + uz * s + vz * t];
      const hw = w / 2, hd = d / 2, y1 = y + h;
      quad(P(hw, -hd, y), P(hw, hd, y), P(hw, hd, y1), P(hw, -hd, y1), [ux, 0, uz], c);
      quad(P(-hw, hd, y), P(-hw, -hd, y), P(-hw, -hd, y1), P(-hw, hd, y1), [-ux, 0, -uz], c);
      quad(P(-hw, -hd, y), P(hw, -hd, y), P(hw, -hd, y1), P(-hw, -hd, y1), [-vx, 0, -vz], sh(c, 0.85));
      quad(P(hw, hd, y), P(-hw, hd, y), P(-hw, hd, y1), P(hw, hd, y1), [vx, 0, vz], sh(c, 0.85));
      if (!roof) { quad(P(-hw, -hd, y1), P(hw, -hd, y1), P(hw, hd, y1), P(-hw, hd, y1), [0, 1, 0], sh(c, 1.05)); return; }
      const r = rc || [96, 60, 44], k = Math.hypot(hd, roof);
      quad(P(-hw - 0.4, -hd - 0.4, y1), P(hw + 0.4, -hd - 0.4, y1), P(hw + 0.4, 0, y1 + roof), P(-hw - 0.4, 0, y1 + roof), [-vx * roof / k, hd / k, -vz * roof / k], r);
      quad(P(hw + 0.4, hd + 0.4, y1), P(-hw - 0.4, hd + 0.4, y1), P(-hw - 0.4, 0, y1 + roof), P(hw + 0.4, 0, y1 + roof), [vx * roof / k, hd / k, vz * roof / k], sh(r, 0.85));
      quad(P(hw, -hd, y1), P(hw, hd, y1), P(hw, 0, y1 + roof), P(hw, 0, y1 + roof), [ux, 0, uz], c);
      quad(P(-hw, hd, y1), P(-hw, -hd, y1), P(-hw, 0, y1 + roof), P(-hw, 0, y1 + roof), [-ux, 0, -uz], c);
    };
    const WALL = [196, 184, 158], TIMBER = [92, 70, 50], THATCH = [150, 124, 70], TILE = [128, 70, 52], SAIL = [222, 214, 196], LEAF = [52, 78, 40], DIRT = [184, 160, 116];
    // the road: a ribbon a little over the land
    if (at) {
      const line = roadLine(at);
      let prev = null;
      for (let k = 0; k < line.length - 1; k++) {
        const [x, z] = line[k], [x2, z2] = line[k + 1], dx = x2 - x, dz = z2 - z, dl = Math.hypot(dx, dz) || 1, nx = -dz / dl, nz = dx / dl;
        const far = Math.hypot(x - at.x, z - at.z), lift = 0.5 + far * 0.003, hw = 3 + far * 0.0025, hw2 = 3 + Math.hypot(x2 - at.x, z2 - at.z) * 0.0025, // (wider the farther: it reads as a road out to the town)
          y = landY(at, x, z) + lift, y2 = landY(at, x2, z2) + lift;
        const a = prev || [[x - nx * hw, y, z - nz * hw], [x + nx * hw, y, z + nz * hw]];
        const b = [[x2 - nx * hw2, y2, z2 - nz * hw2], [x2 + nx * hw2, y2, z2 + nz * hw2]];
        quad(a[0], a[1], b[1], b[0], [0, 1, 0], sh(DIRT, 0.92 + 0.12 * hash(k, 3, 44, 9)));
        prev = b;
        // trees by the road, here and there in a row
        if (hash(Math.floor(k / 9), 5, 45, 9) < 0.35 && k % 3 === 0 && far > 120) {
          const side = hash(Math.floor(k / 9), 6, 46, 9) < 0.5 ? -1 : 1, tx = x + nx * (hw + 5) * side, tz = z + nz * 8 * side, ty = landY(at, tx, tz) + lift * 0.5;
          box(tx, ty, tz, 0, 0.8, 0.8, 3, TIMBER);
          box(tx, ty + 2.5, tz, 0.4, 5 + hash(k, 7, 47, 9) * 2, 5, 5 + hash(k, 8, 48, 9) * 3, sh(LEAF, 0.85 + 0.3 * hash(k, 9, 49, 9)));
        }
      }
    }
    // the farmsteads: a house, a barn, now and then a windmill on its rise
    for (const f of farmsOf(at)) {
      const y = landY(at, f.x, f.z) - 0.5, ca = Math.cos(f.a), sa = Math.sin(f.a), k = hash(Math.round(f.x), Math.round(f.z), 50, 9);
      box(f.x, y, f.z, f.a, 10, 6, 4.5, WALL, 3.2, k < 0.5 ? THATCH : TILE);
      box(f.x - sa * 12, landY(at, f.x - sa * 12, f.z + ca * 12) - 0.5, f.z + ca * 12, f.a, 14, 8, 6, sh(TIMBER, 1.2), 4, sh(TIMBER, 0.9));
      if (k > 0.7) box(f.x + ca * 12, y, f.z + sa * 12, 0, 4, 4, 3, THATCH, 2, THATCH); // (a rick)
      if (f.mill) {
        // spindly: a tall tapering tower of timber, a cap, four long sails
        const mx = f.x + ca * 30 + sa * 10, mz = f.z + sa * 30 - ca * 10, my = landY(at, mx, mz) - 0.5, H = 17;
        for (let i = 0; i < 4; i++) box(mx, my + (i * H) / 4, mz, f.a, 4.2 - i * 0.7, 4.2 - i * 0.7, H / 4 + 0.05, i % 2 ? sh(WALL, 0.95) : WALL);
        box(mx, my + H, mz, f.a, 2.6, 3, 1.4, TIMBER, 1.4, TIMBER);
        const face = f.a + Math.PI / 2, hx = mx + Math.cos(face) * 2.2, hz = mz + Math.sin(face) * 2.2, hy = my + H + 0.4, spin = k * 6.28;
        for (let i = 0; i < 4; i++) {
          const g = spin + (i * Math.PI) / 2, ex = Math.cos(f.a) * Math.cos(g), ey = Math.sin(g), ez = Math.sin(f.a) * Math.cos(g);
          const px = -Math.sin(g) * Math.cos(f.a), py = Math.cos(g), pz = -Math.sin(g) * Math.sin(f.a), W = 1.6, Lo = 12;
          const P = (l, s) => [hx + ex * l + px * s, hy + ey * l + py * s, hz + ez * l + pz * s];
          quad(P(1, -W / 2), P(Lo, -W / 2), P(Lo, W / 2), P(1, W / 2), [Math.cos(face), 0, Math.sin(face)], SAIL);
        }
      }
    }
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), col: new Uint8Array(col), ix: new Uint32Array(ix) };
  }
  function meadowColour(wx, wz) {
    const a = 0.35, u = wx * Math.cos(a) + wz * Math.sin(a), v = -wx * Math.sin(a) + wz * Math.cos(a);
    const cu = Math.floor(u / 170), cv = Math.floor((v + (hash(cu, 0, 35, 9) * 60)) / 120);
    const h = hash(cu, cv, 36, 9), g = fbm2(wx / 900, wz / 900, 33);
    let c = FIELD_KINDS[Math.min(FIELD_KINDS.length - 1, Math.floor(h * 6.2 + (g - 0.5) * 2))] || FIELD_KINDS[0];
    if (h > 0.96) c = FIELD_KINDS[6]; // (fallow, ploughed)
    const fu = u / 170 - cu, fv = (v + hash(cu, 0, 35, 9) * 60) / 120 - cv;
    const hedge = Math.min(fu, 1 - fu) * 170 < 7 || Math.min(fv, 1 - fv) * 120 < 6;
    const k = 0.92 + 0.16 * hash(Math.floor(wx / 23), Math.floor(wz / 23), 37, 9);
    if (hedge && hash(cu, cv, 38, 9) > 0.15) c = [52, 74, 38];
    return [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)];
  }
  function land(lifted = false, at = null) {
    const pos = [], col = [], ix = [];
    function grid(n, map, inner) {
      const base = pos.length / 3;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const x = map((i / (n - 1)) * 2 - 1), y = map((j / (n - 1)) * 2 - 1);
          const t = heightAt(x, y), wx = x * 4, wz = y * 4;
          const sunk = !lifted && Math.abs(wx) < FIELD + 30 && Math.abs(wz) < FIELD + 30; // (a Tower floor: the town stands on the land there)
          const hole = (!inner && Math.abs(x) < 3000 && Math.abs(y) < 3000) || (at && Math.abs(wx - at.x) < PATCH - 200 && Math.abs(wz - at.z) < PATCH - 200); // the finer grid's (under it)
          pos.push(wx, (t.water ? -1.6 : t.h * 4) - (sunk ? 6 : 0) - (hole ? 30 : 0), wz);
          let c = colourAt(x, y, t.h, t.water);
          if (at && !t.water) {
            // (the meadow) the fields carried on out over the land round it, fading
            const k = Math.min(1, Math.max(0, (FIELDS_R - Math.hypot(wx - at.x, wz - at.z)) / 2500)) * Math.min(1, Math.max(0, (Math.hypot(wx, wz) - TOWN_R - 60) / 300));
            if (k > 0) { const m = meadowColour(wx, wz); c = c.map((v, q) => Math.round(v + (m[q] - v) * k)); }
          }
          col.push(c[0], c[1], c[2], t.water ? 255 : 0);
        }
      }
      for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = base + j * n + i; ix.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    }
    grid(260, (u) => Math.sign(u) * Math.pow(Math.abs(u), 2.2) * 60000, false);
    grid(INNER_N, (u) => u * 3000, true);
    if (at) gridAt(PATCH_N);
    function gridAt(n) {
      const base = pos.length / 3;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const wx = at.x + ((i / (n - 1)) * 2 - 1) * PATCH, wz = at.z + ((j / (n - 1)) * 2 - 1) * PATCH;
        const t = heightAt(wx / 4, wz / 4), { gy, rr } = patchAt(at, wx, wz);
        pos.push(wx, gy, wz);
        let c = t.water ? colourAt(wx / 4, wz / 4, t.h, true) : meadowColour(wx, wz);
        // (the down's own slopes, under the field's edge: its grass, rough, before the fields below)
        const gk = Math.min(1, Math.max(0, (rr - 260) / 400));
        if (!t.water && gk < 1) { const n = 0.9 + 0.2 * hash(Math.floor(wx / 11), Math.floor(wz / 11), 39, 9), G = [90 * n, 128 * n, 54 * n]; c = c.map((v, q) => Math.round(G[q] + (v - G[q]) * gk)); }
        col.push(c[0], c[1], c[2], t.water ? 255 : 0);
      }
      for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = base + j * n + i; ix.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    }
    return { pos: new Float32Array(pos), col: new Uint8Array(col), ix: new Uint32Array(ix) };
  }

  // ---- shaders ----
  const LAND_VS = `#version 300 es
in vec3 aPos; in vec4 aCol;
uniform mat4 uVP; uniform vec3 uEye;
out vec3 vCol; out vec3 vWorld; flat out float vWater;
void main() { vCol = aCol.rgb; vWater = aCol.a; vWorld = aPos; gl_Position = uVP * vec4(aPos, 1.0); }`;
  const LAND_FS = `#version 300 es
precision highp float;
in vec3 vCol; in vec3 vWorld; flat in float vWater;
uniform vec3 uEye, uFrom, uGlint, uKey, uSky, uHor, uZen;
uniform float uGain, uHaze; // (the meadow: the land near, lit as the place's own ground is, and hazed)
uniform float uSnow, uWet; // (the meadow: the weather where you stand carried out over the far land, coarsely)
out vec4 o;
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (n.y < 0.0) n = -n;
  vec3 c = vCol * (1.0 - 0.3 * uWet);
  if (vWater < 0.5) c = mix(c, vec3(0.62, 0.64, 0.69) * (0.9 + 0.1 * vCol.g / max(vCol.r, 0.01)), uSnow * (0.5 + 0.4 * smoothstep(0.75, 0.95, n.y)));
  vec3 lit = c * (uKey * max(dot(n, uFrom), 0.0) * 0.9 + uSky * 0.55) * uGain;
  vec3 v = vWorld - uEye; float d = length(v);
  if (vWater > 0.5) {
    vec3 r = reflect(normalize(v), vec3(0, 1, 0));
    lit = mix(c * (0.35 + 0.4 * uSky), mix(uHor, uZen, 0.3), 0.35) + uKey * pow(max(dot(r, uGlint), 0.0), 120.0) * 1.5;
  }
  // the air's haze, thinner the higher the eye and the land
  float hAvg = max(0.0, (uEye.y + vWorld.y) * 0.5);
  float fo = 1.0 - exp(-d * 0.0000125 * exp(-hAvg / 9600.0) * 3.0 * uHaze);
  o = vec4(mix(lit, uHor, clamp(fo, 0.0, 1.0)), 1.0);
}`;
  const FULL_VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 q;
void main() { q = P[gl_VertexID]; gl_Position = vec4(q, 0.0, 1.0); }`;
  // the pixel of the screen whose depth stands for pixel p of the clouds'
  // pass: neighbours fall elsewhere in the dots of leaves and the like
  // (render.js: DOTS), so some see them and some see through their gaps
  const LOW_AT = `uniform highp sampler2D uDepth;
uniform int uDiv;
ivec2 lowAt(ivec2 p) { return min(p * uDiv + (p & (uDiv - 1)), textureSize(uDepth, 0) - 1); }`;
  const CLOUD_FS = `#version 300 es
precision highp float;
${LOW_AT}
in vec2 q;
uniform mat4 uIV; uniform vec3 uEye, uSun, uKey, uHor, uZen;
uniform float uCover, uTime, uY0, uY1, uLift, uDrum, uLow, uRise, uBand;
out vec4 o;
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z); }
// (the Tower's world, 2026-12-19) a floor of the Tower (uLow 1): the deck
// broken in places and heaped up in others, so the sky between its masses
// shows and its tops stand at many heights; and under the floor a few
// fair-weather heaps far below over the land (LOW)
const vec2 LOW = vec2(700.0, 1350.0);
float dens(vec3 p, int oct) {
  vec3 q = (p + vec3(uTime * 6.0, 0.0, uTime * 2.0)) * vec3(1.0 / 6000.0, 1.0 / 2080.0, 1.0 / 6000.0) + vec3(11.3, 0.0, 4.7);
  float s = 0.0, a = 0.55;
  for (int i = 0; i < 4; i++) { if (i >= oct) break; s += a * n3(q); q *= 2.07; a *= 0.5; }
  float h = (p.y - uY0) / (uY1 - uY0), cover = uCover;
  if (uLow > 0.5) {
    float reg = n3(vec3(p.xz / 26000.0 + 3.1, 0.5));
    cover += (0.5 - reg) * 0.34; // (breaks and heaps by region)
    float topH = 0.3 + 0.7 * reg; // (where it is heaped, its tops tower)
    float prof = smoothstep(0.0, 0.1, h) * smoothstep(topH, topH * 0.45, h);
    return max(0.0, (s - cover) * prof) * 3.2;
  }
  float prof = smoothstep(0.0, 0.22, h) * smoothstep(1.0, 0.5, h);
  return max(0.0, (s - cover) * prof) * 3.2;
}
float densLow(vec3 p, int oct) {
  vec3 q = (p + vec3(uTime * 4.0, 0.0, uTime * 1.5)) * vec3(1.0 / 1500.0, 1.0 / 650.0, 1.0 / 1500.0) + vec3(2.7, 0.0, 9.1);
  float s = 0.0, a = 0.55;
  for (int i = 0; i < 4; i++) { if (i >= oct) break; s += a * n3(q); q *= 2.07; a *= 0.5; }
  float h = (p.y - LOW.x) / (LOW.y - LOW.x);
  float prof = smoothstep(0.0, 0.15, h) * smoothstep(1.0, 0.35, h);
  return max(0.0, (s - 0.56) * prof) * 4.0;
}
// the Tower's own bulk (m, land frame): what a ray stops at (its radius by height)
float towerR(float y) {
  if (y < 0.0 || y > 9720.0) return 0.0; // (to the crown over the 100th floor)
  if (y < 40.0) return 232.0;
  if (y < 388.0) return 202.0;
  if (y < 1156.0) return 172.0;
  if (y < uLift - 59.0) return 142.0;
  if (y < uLift + 100.0) return uBand; // (the floor itself: the place's; seen from far off, the drum)
  return uDrum;
}
// where the ray first meets the Tower's outside (its stacked drums and
// their terraces), from outside it: what no cloud is drawn past
float drumHit(vec3 ro, vec3 rd, float r, float y0, float y1) {
  float t = 1e9;
  float a2 = dot(rd.xz, rd.xz), b2 = dot(ro.xz, rd.xz), c2 = dot(ro.xz, ro.xz) - r * r, disc = b2 * b2 - a2 * c2;
  if (c2 > 0.0 && a2 > 1e-8 && disc >= 0.0) { float tt = (-b2 - sqrt(disc)) / a2, y = ro.y + rd.y * tt; if (tt > 0.0 && y > y0 && y < y1) t = tt; }
  if (ro.y > y1 && rd.y < 0.0) { float tt = (y1 - ro.y) / rd.y; vec2 p = ro.xz + rd.xz * tt; if (dot(p, p) < r * r) t = min(t, tt); }
  return t;
}
float towerHit(vec3 ro, vec3 rd) {
  float t = drumHit(ro, rd, 232.0, 0.0, 40.0);
  t = min(t, drumHit(ro, rd, 202.0, 40.0, 388.0));
  t = min(t, drumHit(ro, rd, 172.0, 388.0, 1156.0));
  t = min(t, drumHit(ro, rd, 142.0, 1156.0, uLift - 59.0));
  t = min(t, drumHit(ro, rd, uDrum, uLift - 59.0, uLift - 3.0));
  t = min(t, drumHit(ro, rd, uDrum, uLift + 100.0, 9720.0));
  if (uBand > 0.0) t = min(t, drumHit(ro, rd, uBand, uLift - 3.0, uLift + 100.0));
  return t;
}
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec4 a = uIV * vec4(q, -1.0, 1.0), b = uIV * vec4(q, 1.0, 1.0);
  vec3 ro = uEye + vec3(0.0, uRise, 0.0), rd = normalize(b.xyz / b.w - a.xyz / a.w); // (the Tower's world: the eye as high as the floor)
  float dz = texelFetch(uDepth, lowAt(ivec2(gl_FragCoord.xy)), 0).r, tS = 1e9;
  if (dz < 1.0) { vec4 w = uIV * vec4(q, dz * 2.0 - 1.0, 1.0); tS = length(w.xyz / w.w - uEye); }
  float jit = h2(gl_FragCoord.xy);
  vec3 acc = vec3(0.0); float T = 1.0;
  // the haze over what is solid: the place far off fades into the air
  float haze = 0.0;
  if (tS < 1e8) {
    float hAvg = max(0.0, ro.y + rd.y * tS * 0.5);
    haze = 1.0 - exp(-tS * 0.0000125 * exp(-hAvg / 9600.0) * 3.0);
  }
  vec3 amb = mix(uHor, uZen, 0.45) * (0.7 + 0.55 * smoothstep(0.1, -0.05, uSun.y)); // (by night the clouds no darker than the sky round them)
  float ph = 0.55 + 0.9 * pow(max(dot(rd, uSun), 0.0), 5.0);
  bool tower = uLow > 0.5;
  float tT = tower ? min(tS, towerHit(ro, rd)) : tS; // (the Tower in front: no cloud past it)
  // (the Tower's world) inside the drum: no cloud till the ray leaves its ring
  float tIn = 0.0;
  if (uDrum > 0.0) {
    vec2 o2 = uEye.xz, d2 = rd.xz; float a2 = dot(d2, d2), b2 = dot(o2, d2), c2 = dot(o2, o2) - uDrum * uDrum;
    float disc = b2 * b2 - a2 * c2;
    if (c2 < 0.0) tIn = (a2 > 1e-8 && disc >= 0.0) ? (-b2 + sqrt(disc)) / a2 : 1e9;
  }
  // the low heaps, under a floor of the Tower: marched first (nearer, looking down)
  if (tower && rd.y < -0.01) {
    float la = (LOW.y - ro.y) / rd.y, lb = (LOW.x - ro.y) / rd.y;
    float t0 = max(la, 0.0), t1 = min(min(lb, tT), t0 + 60000.0);
    const int NL = 28;
    float span = max(t1 - t0, 0.0), prev = t0;
    for (int i = 1; i <= NL; i++) {
      if (span <= 0.0) break;
      float t = t0 + span * (float(i) - jit) / float(NL), dt = t - prev; prev = t;
      vec3 p = ro + rd * t;
      if (length(p.xz) < towerR(p.y) + 4.0) break; // (the Tower in front)
      float d = densLow(p, 4);
      if (d > 0.005) {
        float ld = densLow(p + uSun * 120.0, 2) + densLow(p + uSun * 400.0, 2);
        float Tl = exp(-ld * 1.4);
        vec3 L = uKey * 1.25 * Tl * ph + amb * (0.75 + 0.35 * (p.y - LOW.x) / (LOW.y - LOW.x)) + uKey * 0.12;
        float al = 1.0 - exp(-d * dt * 0.006);
        acc += T * al * L; T *= 1.0 - al;
        if (T < 0.02) break;
      }
    }
    float fo = 1.0 - exp(-t0 * 0.0000125 * exp(-max(ro.y, 0.0) / 9600.0) * 3.0);
    acc = mix(acc, uHor * (1.0 - T), fo);
  }
  float t0, t1;
  if (abs(rd.y) < 1e-4) { t0 = 0.0; t1 = (ro.y > uY0 && ro.y < uY1) ? 120000.0 : -1.0; }
  else { float ta = (uY0 - ro.y) / rd.y, tb = (uY1 - ro.y) / rd.y; t0 = max(min(ta, tb), 0.0); t1 = max(ta, tb); }
  t0 = max(t0, tIn);
  t1 = min(min(t1, tT), t0 + 100000.0);
  if (t1 > t0 && T > 0.02) {
    const int N = 56;
    float span = t1 - t0, prev = t0;
    vec3 acc2 = vec3(0.0); float T2 = 1.0;
    for (int i = 1; i <= N; i++) {
      float s = (float(i) - jit) / float(N);
      float t = t0 + span * s * s; // close steps near the eye (inside the deck: a whiteout tens of metres deep)
      float dt = t - prev; prev = t;
      vec3 p = ro + rd * t;
      if (tower && length(p.xz) < towerR(p.y) + 2.0) break; // (the Tower in front: no cloud past it)
      float d = dens(p, 4);
      if (d > 0.005) {
        float ld = 0.0;
        for (int j = 1; j <= 3; j++) ld += dens(p + uSun * float(j * j) * 180.0, 2);
        float Tl = exp(-ld * 1.1);
        float hh = (p.y - uY0) / (uY1 - uY0);
        // the sun through it, the sky's light (more of it under a floor of
        // the Tower: the deck's foot lit from the land and the gaps), a
        // little light scattered on through the mass
        vec3 L = uKey * 1.1 * Tl * ph + amb * (tower ? 0.85 + 0.35 * hh : 0.55 + 0.45 * hh) + (tower ? uKey * 0.18 * exp(-ld * 0.25) : vec3(0.0));
        float al = 1.0 - exp(-d * dt * 0.0045);
        acc2 += T2 * al * L; T2 *= 1.0 - al;
        if (T2 < 0.02) break;
      }
    }
    float fo = 1.0 - exp(-t0 * 0.0000125 * exp(-max(ro.y, 0.0) / 9600.0) * (tower ? 3.0 : 1.0));
    acc2 = mix(acc2, uHor * (1.0 - T2), fo);
    acc += T * acc2; T *= T2;
  }
  // over the scene: its haze first, then the clouds in front of it
  o = vec4(acc + uHor * haze * T, 1.0 - T * (1.0 - haze));
}`;

  // the clouds, marched at 1 / V.div of the screen's size, joined over it:
  // of the four round a pixel, those that saw as far as it does (else the
  // sky's haze in the gaps of a tree is laid on its leaves too, a pale blue
  // film over them); where none did, the nearest to it of some further out
  const JOIN_FS = `#version 300 es
precision highp float;
${LOW_AT}
in vec2 q; uniform sampler2D uLow; uniform mat4 uIV; out vec4 o;
float ahead(ivec2 p) {
  float z = texelFetch(uDepth, p, 0).r;
  return z >= 1.0 ? 1e6 : min(1.0 / max((uIV * vec4(q, z * 2.0 - 1.0, 1.0)).w, 1e-6), 1e6);
}
void main() {
  ivec2 size = textureSize(uLow, 0);
  float d = ahead(ivec2(gl_FragCoord.xy)), wsum = 0.0, least = 1e9;
  vec2 lf = (q * 0.5 + 0.5) * vec2(size) - 0.5, f = fract(lf);
  ivec2 i0 = ivec2(floor(lf));
  vec4 sum = vec4(0.0), best = vec4(0.0);
  for (int k = 0; k < 4; k++) {
    ivec2 at = ivec2(k & 1, k >> 1), p = clamp(i0 + at, ivec2(0), size - 1);
    float err = abs(ahead(lowAt(p)) - d) / d;
    float w = (at.x == 1 ? f.x : 1.0 - f.x) * (at.y == 1 ? f.y : 1.0 - f.y) * exp(-err * 30.0);
    vec4 s = texelFetch(uLow, p, 0);
    sum += s * w; wsum += w;
    if (err < least) { least = err; best = s; }
  }
  if (least > 0.2) for (int k = 0; k < 24; k++) {
    int far = 2 << (k >> 3), a = k & 7;
    ivec2 at = ivec2(a < 2 || a == 7 ? 1 : a == 2 || a == 6 ? 0 : -1, a == 0 || a == 4 ? 0 : a < 4 ? 1 : -1);
    ivec2 p = clamp(i0 + at * far + (k & 1), ivec2(0), size - 1);
    float err = abs(ahead(lowAt(p)) - d) / d;
    if (err < least) { least = err; best = texelFetch(uLow, p, 0); }
  }
  o = wsum > 1e-3 ? sum / wsum : best;
}`;

  function compile(gl, vs, fs, attrs) {
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("vista: " + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    (attrs || []).forEach((a, i) => gl.bindAttribLocation(p, i, a));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("vista: " + gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { prog: p, u };
  }

  // (the Tower's world, Ed 2026-12-19: "the tower itself isn't fully
  // faked... our cylinder is floating in the void... there is no upper
  // tower") The Tower round a floor of it, and the town at its foot, as
  // their own mesh (land frame, m: the foot at y 0, the floor at `lift`),
  // lit by the sun with its own normals: a flag per vertex (colour's
  // alpha) says 0 out of doors, 1 indoors (no sun), 2 an opening seen from
  // within (the sky's light), 3 a window lit at night, 4 water.
  //   Below the floor: its undercroft (the drum, `r`) down to a broad
  //   terrace TERRACE m under the floor (the floor's ground, far below, is
  //   the terrace's top: a fall lands there), then the Tower widening in
  //   setbacks to its plinth in the moat; the town round it in rings.
  //   Above: the drum on up past the cloud deck's foot, narrowing in
  //   setbacks to a crown at the top (TOP), floors inside it every FLOOR m
  //   torn open over the shaft (seen up through the floor's torn ceiling).
  //   Every face of it in storeys: a cornice at each floor, pilasters, a
  //   great arch to each bay (dark: what is in it), windows over them.
  const TOP = 100 * FLOOR + 4; // (the design's 100 floors, 2026-12-20: was 41 floors')
  const TERRACE = 59; // m under the floor (the yard's ground: tools/yard-wheel.py ABYSS + 1 m)
  function hashN(a, b) { return hash(Math.floor(a * 97), Math.floor(b * 131), 17, 29); }
  function towerMesh(d, lift) {
    const pos = [], nrm = [], col = [], ix = [];
    const vert = (x, y, z, n, c, f) => { pos.push(x, y, z); nrm.push(n[0], n[1], n[2]); col.push(c[0], c[1], c[2], f); return pos.length / 3 - 1; };
    const quad = (a, b, c, e, n, cl, f) => { const i = vert(...a, n, cl, f), j = vert(...b, n, cl, f), k = vert(...c, n, cl, f), l = vert(...e, n, cl, f); ix.push(i, j, k, i, k, l); };
    const shade = (c, k) => [Math.min(255, Math.round(c[0] * k)), Math.min(255, Math.round(c[1] * k)), Math.min(255, Math.round(c[2] * k))];
    // a band of a cylinder r from a0 to a1 (rad), y0..y1, facing out (or in)
    const band = (r, a0, a1, y0, y1, c, f, inward = false) => {
      const am = (a0 + a1) / 2, n = inward ? [-Math.cos(am), 0, -Math.sin(am)] : [Math.cos(am), 0, Math.sin(am)];
      const p = (a, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
      if (inward) quad(p(a0, y0), p(a1, y0), p(a1, y1), p(a0, y1), n, c, f);
      else quad(p(a1, y0), p(a0, y0), p(a0, y1), p(a1, y1), n, c, f);
    };
    // a flat ring r0..r1 at y over a0..a1, facing up (or down)
    const flat = (r0, r1, a0, a1, y, c, f, down = false) => {
      const p = (r, a) => [Math.cos(a) * r, y, Math.sin(a) * r];
      if (down) quad(p(r0, a0), p(r1, a0), p(r1, a1), p(r0, a1), [0, -1, 0], c, f);
      else quad(p(r0, a1), p(r1, a1), p(r1, a0), p(r0, a0), [0, 1, 0], c, f);
    };
    // a box turned to face out from the middle at angle a: from r0 to r1
    // out, w wide across, y0..y1 (its top and four sides)
    const boxR = (a, r0, r1, w, y0, y1, c, f = 0, cs = null) => {
      const ux = Math.cos(a), uz = Math.sin(a), vx = -uz, vz = ux, hw = w / 2;
      const P = (r, s, y) => [ux * r + vx * s, y, uz * r + vz * s];
      const side = cs || shade(c, 0.9);
      quad(P(r1, -hw, y0), P(r1, hw, y0), P(r1, hw, y1), P(r1, -hw, y1), [ux, 0, uz], c, f);
      quad(P(r0, hw, y0), P(r0, -hw, y0), P(r0, -hw, y1), P(r0, hw, y1), [-ux, 0, -uz], c, f);
      quad(P(r0, -hw, y0), P(r1, -hw, y0), P(r1, -hw, y1), P(r0, -hw, y1), [-vx, 0, -vz], side, f);
      quad(P(r1, hw, y0), P(r0, hw, y0), P(r0, hw, y1), P(r1, hw, y1), [vx, 0, vz], side, f);
      quad(P(r0, -hw, y1), P(r1, -hw, y1), P(r1, hw, y1), P(r0, hw, y1), [0, 1, 0], shade(c, 1.06), f);
    };
    const STONE = [172, 162, 144], CORNICE = [178, 168, 150], DARK = [34, 32, 34], PAVE = [146, 136, 116], GREEN = [70, 92, 50];
    // a stretch of the Tower's face: r, y0..y1, nb bays; storeys every FLOOR
    // from the foot; out-facing (and, `inside`, its inner face r - 6 dark
    // with the arches open to the sky's light)
    const face = (r, y0, y1, nb, inside = false) => {
      const bay = (Math.PI * 2) / nb, segs = 4;
      for (let fl = Math.floor(y0 / FLOOR); fl * FLOOR < y1; fl++) {
        const b0 = Math.max(y0, fl * FLOOR + 4), b1 = Math.min(y1, (fl + 1) * FLOOR + 4);
        if (b1 - b0 < 0.5) continue;
        const tone = 0.86 + 0.16 * hashN(fl, r) - 0.08 * Math.max(0, 1 - (fl * FLOOR) / 900);
        for (let k = 0; k < nb * segs; k++) {
          const a0 = (k * bay) / segs, a1 = ((k + 1) * bay) / segs;
          const streak = 0.94 + 0.1 * hashN(k + fl * 7, r);
          band(r, a0, a1, b0, b1, shade(STONE, tone * streak), 0);
          if (inside) band(r - 6, a0, a1, b0, b1, shade(STONE, 0.7 * tone), 1, true);
        }
        const yb = fl * FLOOR + 4;
        // the cornice at the storey's foot
        if (yb >= y0 + 0.5 && yb <= y1 - 2) for (let k = 0; k < nb * segs; k++) {
          const a0 = (k * bay) / segs, a1 = ((k + 1) * bay) / segs;
          band(r + 1.6, a0, a1, yb - 1.6, yb + 1.2, shade(CORNICE, tone), 0);
          flat(r, r + 1.6, a0, a1, yb + 1.2, shade(CORNICE, tone * 1.05), 0);
          band(r + 1.6, a0, a1, yb - 1.6, yb + 1.2, shade(CORNICE, 0.7 * tone), 0, true); // (its underside seen from below, near enough)
        }
        // the great arch in each bay, and the windows over it
        const aw = 0.55, ah0 = yb + 10, ah1 = yb + 56;
        for (let k = 0; k < nb; k++) {
          const am = (k + 0.5) * bay, hw = (bay * aw) / 2;
          if (ah0 >= b0 && ah1 <= b1) {
            band(r + 0.2, am - hw, am + hw, ah0, ah1, DARK, 0);
            if (inside) band(r - 6.2, am - hw, am + hw, ah0, ah1, [255, 255, 255], 2, true);
            const R = hw * r; // the head: round, in steps
            for (let st = 0; st < 6; st++) {
              const yA = ah1 + (st * R) / 6, yB = ah1 + ((st + 1) * R) / 6, hh = (Math.sqrt(Math.max(0, R * R - ((st + 0.5) * R / 6) ** 2)) / r);
              if (yB > b1) break;
              band(r + 0.2, am - hh, am + hh, yA, yB, DARK, 0);
              if (inside) band(r - 6.2, am - hh, am + hh, yA, yB, [255, 255, 255], 2, true);
            }
          }
          const wy0 = yb + 78, wy1 = yb + 87;
          if (wy0 >= b0 && wy1 <= b1) for (let q = -1; q <= 1; q++) {
            const wa = am + q * bay * 0.27, ww = 1.4 / r;
            band(r + 0.2, wa - ww, wa + ww, wy0, wy1, DARK, hashN(k * 3 + q, fl) > 0.72 ? 3 : 0);
          }
        }
      }
      // pilasters at the bays' ends, the whole height
      for (let k = 0; k < nb; k++) boxR(k * bay, r - 0.5, r + 2.4, 3.2, y0, y1, shade(STONE, 0.98), 0);
    };
    // a terrace: the ring r0..r1 at y, paved, gardens and a parapet at its rim
    const terrace = (r0, r1, y, nb, seed) => {
      const segs = nb * 4, da = (Math.PI * 2) / segs;
      const g0 = r0 + (r1 - r0) * 0.3, g1 = r0 + (r1 - r0) * 0.7;
      for (let k = 0; k < segs; k++) {
        const pave = shade(PAVE, 0.92 + 0.12 * hashN(seed, k)), path = k % 4 === 0;
        flat(r0, g0, k * da, (k + 1) * da, y, pave, 0);
        flat(g0, g1, k * da, (k + 1) * da, y, path ? shade(PAVE, 0.85) : shade(GREEN, 0.9 + 0.2 * hashN(k, seed + 7)), 0);
        flat(g1, r1, k * da, (k + 1) * da, y, pave, 0);
        band(r1, k * da, (k + 1) * da, y, y + 1.3, shade(STONE, 0.95), 0);
        band(r1 - 0.6, k * da, (k + 1) * da, y, y + 1.3, shade(STONE, 0.8), 0, true);
        flat(r1 - 0.6, r1, k * da, (k + 1) * da, y + 1.3, CORNICE, 0);
      }
      // trees and kiosks on it
      for (let k = 0; k < segs; k++) {
        const a = (k + 0.5) * da, rr = r0 + (r1 - r0) * (0.35 + 0.3 * hashN(k, seed + 3));
        if (k % 4 !== 0 && hashN(k, seed + 1) > 0.45) boxR(a, rr - 2.5, rr + 2.5, 5, y, y + 6 + 4 * hashN(k, seed + 2), [60 + 20 * hashN(k, 9), 86, 46], 0);
        else if (hashN(k, seed + 5) > 0.8) { boxR(a, rr - 3, rr + 3, 6, y, y + 5, shade(STONE, 1.02), 0); boxR(a, rr - 3.6, rr + 3.6, 7.2, y + 5, y + 6.5, [150, 82, 50], 0); }
      }
    };
    const r = d.r, under = lift - TERRACE;
    // below: the undercroft, the terrace (where a fall lands), the setbacks
    face(r, under, lift - d.below, 16);
    terrace(r, 142, under, 24, 1);
    const STEPS = [[142, 12 * FLOOR + 4, 28], [172, 4 * FLOOR + 4, 34], [202, 40, 40]];
    let top = under;
    STEPS.forEach(([rr, y0, nb], i) => {
      face(rr, y0, top, nb);
      const next = STEPS[i + 1];
      terrace(rr, next ? next[0] : 232, y0, nb, 10 + i);
      top = y0;
    });
    // the plinth at the foot: its face, a stair at each axis down to the moat's ring
    face(232, 0, 40, 48);
    for (let k = 0; k < 4; k++) for (let s2 = 0; s2 < 10; s2++) boxR((k * Math.PI) / 2, 232 + s2 * 3, 235 + s2 * 3, 24, 0, 40 - s2 * 4, shade(PAVE, 1 - s2 * 0.02), 0);
    // above: the drum on up, narrowing, floors inside it torn over the shaft
    const UP = [[r, lift + d.above, 80 * FLOOR + 4, 16], [r - 10, 80 * FLOOR + 4, 90 * FLOOR + 4, 16], [r - 22, 90 * FLOOR + 4, TOP, 12]]; // (tools/tower-plan.py: the drum one width, 164 m, to the ringworks and the spire, narrower)
    UP.forEach(([rr, y0, y1, nb], i) => {
      face(rr, y0, y1, nb, true);
      if (i > 0) { const pr = UP[i - 1][0]; for (let k = 0; k < 64; k++) flat(rr, pr, (k * Math.PI) / 32, ((k + 1) * Math.PI) / 32, y0, shade(PAVE, 0.9), 0); }
      // the floors inside, torn open over the shaft
      for (let fl = Math.ceil((y0 - 4) / FLOOR); fl * FLOOR + 4 < y1; fl++) {
        const y = fl * FLOOR + 4;
        if (y < lift + FLOOR * 1.5) continue; // (the floor's own ceiling is the place's)
        const segs = 48;
        for (let k = 0; k < segs; k++) {
          const a0 = (k * Math.PI * 2) / segs, a1 = ((k + 1) * Math.PI * 2) / segs;
          const hole = Math.min(rr - 12, 16 + 20 * hashN(k >> 2, fl) + 6 * hashN(k, fl + 50));
          flat(hole, rr - 6, a0, a1, y, shade(STONE, 0.66), 1, true);
          flat(hole, rr - 6, a0, a1, y + 3, shade(STONE, 0.72), 1);
          band(hole, a0, a1, y, y + 3, shade(STONE, 0.6), 1, true);
        }
      }
    });
    // the crown over the top: the roof, three stages and a spire
    const cr = UP[UP.length - 1][0];
    for (let k = 0; k < 48; k++) flat(0, cr, (k * Math.PI) / 24, ((k + 1) * Math.PI) / 24, TOP, shade(PAVE, 0.9), 0);
    [[cr * 0.7, 60], [cr * 0.48, 90], [cr * 0.3, 120]].reduce((y, [rr, hh]) => { face(rr, y, y + hh, 12); for (let k = 0; k < 24; k++) flat(0, rr, (k * Math.PI) / 12, ((k + 1) * Math.PI) / 12, y + hh, [150, 82, 50], 0); return y + hh; }, TOP);
    // the town: a moat round the plinth, then houses in rings out to its wall
    for (let k = 0; k < 96; k++) flat(236, 262, (k * Math.PI) / 48, ((k + 1) * Math.PI) / 48, 0.4, [44, 74, 94], 4);
    const WALLS = [[205, 190, 160], [190, 160, 118], [214, 204, 184], [176, 150, 120], [198, 176, 140]];
    const ROOFS = [[150, 82, 50], [166, 96, 58], [132, 70, 44], [158, 90, 64], [120, 110, 104]];
    const avenue = (a) => { const m = ((a % (Math.PI / 6)) + Math.PI / 6) % (Math.PI / 6); return Math.min(m, Math.PI / 6 - m); };
    // (Ed 2026-12-20: the city round, its wall round it: as the town in the
    // place stands, out to TOWN_R)
    for (let rr = 282; rr < TOWN_R - 12; rr += 19 + Math.floor((rr - 282) / 220) * 3) {
      if (Math.abs(rr - 380) < 8) continue; // (the ring street)
      const step = (13 + (rr - 282) / 120) / rr;
      for (let a = hashN(rr, 1) * step; a < Math.PI * 2; a += step * (0.9 + 0.3 * hashN(rr, a))) {
        if (avenue(a) * rr < 9 + rr * 0.008) continue;
        const u = hashN(rr * 3.1, a * 11.3), v = hashN(a * 7.7, rr * 1.3);
        if (u < 0.12) { if (v > 0.6) boxR(a, rr - 5, rr + 5, 10, 0, 5 + 5 * v, [64, 92, 52], 0); continue; } // (a yard, a garden)
        const w = 9 + 6 * v, dd = 10 + 5 * u, near = Math.max(0, 1 - (rr - 282) / 400), ht = 7 + 10 * u * (0.5 + near) + (u > 0.97 ? 26 : 0);
        const c = WALLS[Math.floor(v * 5)], rf = ROOFS[Math.floor(u * 5)];
        boxR(a, rr - dd / 2, rr + dd / 2, w, 0, ht, shade(c, 0.9 + 0.15 * u), 0);
        boxR(a, rr - dd / 2 + 0.6, rr + dd / 2 - 0.6, w - 1.2, ht, ht + 1.6, rf, 0);
        boxR(a, rr - dd / 4, rr + dd / 4, w - 3, ht + 1.6, ht + 3, shade(rf, 0.92), 0);
        if (v > 0.55) boxR(a, rr + dd / 2 - 0.1, rr + dd / 2 + 0.1, 1.6, ht * 0.5, ht * 0.5 + 1.2, [255, 210, 140], 3); // (a window, lit at night)
        if (u > 0.985) { boxR(a, rr - 3, rr + 3, 6, ht, ht + 14, shade(c, 0.95), 0); boxR(a, rr - 3.5, rr + 3.5, 7, ht + 14, ht + 16, rf, 0); } // (a campanile)
      }
    }
    // domes on the quarters' great halls, the aqueduct out east, the town wall
    for (let k = 0; k < 9; k++) {
      const a = (k + 0.37) * (Math.PI * 2 / 9), rr = 320 + 120 * hashN(k, 77);
      [[16, 0, 18], [13, 18, 26], [10, 26, 31], [6, 31, 34], [2, 34, 39]].forEach(([w, y0, y1], j) => boxR(a, rr - w, rr + w, 2 * w, y0, y1, j ? [92, 132, 112] : [214, 204, 184], 0));
    }
    // the aqueduct: out of the Tower north (x -36), over the wall and away into the country
    for (let z = 270; z < 2400; z += 14) { const a = Math.atan2(z, -36), r = Math.hypot(z, 36); boxR(a, r, r + 3, 5, 0, 36, shade(STONE, 0.95), 0); boxR(a, r - 11, r + 3, 5, 30, 37, shade(STONE, 0.9), 0); }
    // the wall, round, its towers, and its gates (GATES: the four great
    // gates' twin towers; the posterns a plain arch)
    const NW = 192;
    for (let k = 0; k < NW; k++) {
      const a0 = (k * Math.PI * 2) / NW, a1 = ((k + 1) * Math.PI * 2) / NW, am = (a0 + a1) / 2;
      const g = GATES.find((q) => Math.abs(Math.atan2(Math.sin(am - q.a), Math.cos(am - q.a))) * TOWN_R < q.w / 2 + 4);
      if (g) { band(TOWN_R + 4, a0, a1, 9, 16, shade(STONE, 0.85), 0); flat(TOWN_R - 1, TOWN_R + 4, a0, a1, 16, CORNICE, 0); continue; } // (over the arch)
      band(TOWN_R + 4, a0, a1, 0, 16, shade(STONE, 0.9), 0);
      band(TOWN_R - 1, a0, a1, 0, 16, shade(STONE, 0.75), 0, true);
      flat(TOWN_R - 1, TOWN_R + 4, a0, a1, 16, CORNICE, 0);
      if (k % 6 === 3) boxR(am, TOWN_R - 4, TOWN_R + 7, 11, 0, 22, shade(STONE, 0.92), 0), boxR(am, TOWN_R - 4.5, TOWN_R + 7.5, 12, 22, 24, [150, 82, 50], 0);
    }
    for (const g of GATES) for (const sd of g.great ? [-1, 1] : []) {
      const a = g.a + (sd * (g.w / 2 + 6)) / TOWN_R;
      boxR(a, TOWN_R - 6, TOWN_R + 9, 12, 0, 30, shade(STONE, 0.95), 0);
      boxR(a, TOWN_R - 6.5, TOWN_R + 9.5, 13, 30, 33, [150, 82, 50], 0);
    }
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), col: new Uint8Array(col), ix: new Uint32Array(ix) };
  }

  // (the meadow, Ed 2026-12-20: "something that reads well as lighting at a
  // distance, maybe individual pixels drawn as though they are lights") the
  // town's windows and lamps, the Tower's lit windows up its drums, and the
  // farmsteads out over the country: points a pixel or two across, lit by
  // night, each its own warmth and flicker, hid by the land in front of them
  const LIGHT_VS = `#version 300 es
in vec4 aPos;
uniform mat4 uVP; uniform vec3 uEye; uniform float uTime, uNight, uHaze, uLamps;
out vec3 vC; out float vA;
float h1(float x) { return fract(sin(x * 91.17) * 43758.5453); }
void main() {
  vec3 p = aPos.xyz; float k = aPos.w; // (its seed)
  gl_Position = uVP * vec4(p, 1.0);
  float d = length(p - uEye);
  gl_PointSize = clamp(5000.0 / d, 1.5, 3.5);
  float lit = step(h1(k * 3.1), 0.35 + 0.65 * uNight); // (the town lights up as the dusk comes)
  float fl = 0.85 + 0.15 * sin(uTime * (1.5 + 3.0 * h1(k)) + k * 7.0);
  vC = mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.84, 0.55), h1(k * 1.7)) * (2.4 + 2.6 * h1(k * 5.3)) * fl * uLamps;
  float fo = 1.0 - exp(-d * 0.0000125 * 3.0 * uHaze * 0.3);
  vA = uNight * lit * (1.0 - fo);
}`;
  const LIGHT_FS = `#version 300 es
precision highp float;
in vec3 vC; in float vA;
out vec4 o;
void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0 || vA < 0.01) discard; o = vec4(vC * vA * (1.0 - 0.5 * r), 1.0); }`;
  function lightsMesh(at) {
    const out = [];
    let seed = 1;
    const R = () => hash(seed++, 7, 41, 9);
    // the town: thickest toward the hub and the quays, thinning to the wall
    for (let i = 0; i < 2600; i++) {
      const a = R() * Math.PI * 2, r = 285 + Math.pow(R(), 1.2) * (TOWN_R - 295), y = 3 + R() * R() * 22;
      out.push(Math.cos(a) * r, y, Math.sin(a) * r, i + 1);
    }
    // the Tower: its lit windows up the drums, fewer the higher
    const DR = [[232, 0, 40], [202, 40, 388], [172, 388, 1156], [142, 1156, 1865], [82, 1865, 2596], [82, 2596, 7684], [72, 7684, 8644], [60, 8644, 9604]]; // (on to the 100th floor, the drum's width: tools/tower-plan.py)
    for (let i = 0; i < 1300; i++) {
      const y = Math.pow(R(), 1.8) * 9604, d = DR.find((q) => y >= q[1] && y < q[2]) || DR[DR.length - 1], a = R() * Math.PI * 2;
      out.push(Math.cos(a) * (d[0] + 1.5), y, Math.sin(a) * (d[0] + 1.5), 5000 + i);
    }
    // the farmsteads out over the country: a few lit windows together
    let fk = 0;
    for (const f of farmsOf(at)) {
      const gy = landY(at, f.x, f.z);
      for (let j = 0; j < f.n; j++) out.push(f.x + (R() - 0.5) * 14, gy + 1.5 + R() * 3, f.z + (R() - 0.5) * 14, 9000 + fk++);
    }
    return new Float32Array(out);
  }
  const TOWER_VS = `#version 300 es
in vec3 aPos; in vec3 aNrm; in vec4 aCol;
uniform mat4 uVP;
out vec3 vCol; out vec3 vWorld; out vec3 vN; flat out float vFlag;
void main() { vCol = aCol.rgb; vFlag = floor(aCol.a * 255.0 + 0.5); vN = aNrm; vWorld = aPos; gl_Position = uVP * vec4(aPos, 1.0); }`;
  const TOWER_FS = `#version 300 es
precision highp float;
in vec3 vCol; in vec3 vWorld; in vec3 vN; flat in float vFlag;
uniform vec3 uEye, uSun, uFrom, uKey, uSky, uHor, uZen;
uniform float uHaze;
out vec4 o;
void main() {
  vec3 n = normalize(vN), c = vCol;
  float night = smoothstep(0.12, -0.02, uSun.y);
  vec3 lit;
  if (vFlag > 3.5) { // water
    vec3 v = normalize(vWorld - uEye), r = reflect(v, vec3(0, 1, 0));
    lit = mix(c * (0.35 + 0.4 * uSky), mix(uHor, uZen, 0.3), 0.35) + uKey * pow(max(dot(r, uFrom), 0.0), 120.0) * 1.5;
  } else if (vFlag > 2.5) lit = mix(c * 0.06, c * 1.4, night); // a window, lit at night
  else if (vFlag > 1.5) lit = mix(uHor, uZen, 0.4) * 1.1; // an opening onto the sky, from within
  else if (vFlag > 0.5) lit = c * (uSky * 1.0 + uKey * 0.22 * (0.7 - 0.3 * n.y)); // indoors: the day in through the arches
  else {
    // the sun, the sky's light (less on faces looking down), the ground's bounce
    float sky = 0.8 + 0.2 * n.y;
    lit = c * (uKey * max(dot(n, uFrom), 0.0) * 0.95 + uSky * sky * 0.8 + uKey * 0.1 * max(-n.y, 0.0) + uKey * 0.08);
  }
  vec3 v = vWorld - uEye; float d = length(v);
  float hAvg = max(0.0, (uEye.y + vWorld.y) * 0.5);
  float fo = 1.0 - exp(-d * 0.0000125 * exp(-hAvg / 9600.0) * 3.0 * uHaze);
  o = vec4(mix(lit, uHor, clamp(fo, 0.0, 1.0)), 1.0);
}`;

  function make(V, gl) {
    if (V.gl === gl) return !V.failed;
    V.gl = gl;
    try {
      V.land = compile(gl, LAND_VS, LAND_FS, ["aPos", "aCol"]);
      V.cloud = compile(gl, FULL_VS, CLOUD_FS);
      V.join = compile(gl, FULL_VS, JOIN_FS);
      const m = land(!!V.lift, V.at);
      if (V.drum || V.at) {
        V.tower = compile(gl, TOWER_VS, TOWER_FS, ["aPos", "aNrm", "aCol"]);
        const t = V.drum ? towerMesh(V.drum, V.lift) : towerMesh(FAR_DRUM, FAR_LIFT);
        V.towerVao = gl.createVertexArray();
        gl.bindVertexArray(V.towerVao);
        [[t.pos, 3, gl.FLOAT, false], [t.nrm, 3, gl.FLOAT, false], [t.col, 4, gl.UNSIGNED_BYTE, true]].forEach(([data, n, type, norm], i) => {
          const b = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, b);
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
          gl.enableVertexAttribArray(i);
          gl.vertexAttribPointer(i, n, type, norm, 0, 0);
        });
        const tb = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, tb);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, t.ix, gl.STATIC_DRAW);
        V.towerCount = t.ix.length;
        gl.bindVertexArray(null);
      }
      if (V.at && !V.bare) {
        const c = countryMesh(V.at);
        V.countryVao = gl.createVertexArray();
        gl.bindVertexArray(V.countryVao);
        [[c.pos, 3, gl.FLOAT, false], [c.nrm, 3, gl.FLOAT, false], [c.col, 4, gl.UNSIGNED_BYTE, true]].forEach(([data, n, type, norm], i) => {
          const b = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, b);
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
          gl.enableVertexAttribArray(i);
          gl.vertexAttribPointer(i, n, type, norm, 0, 0);
        });
        const cb = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cb);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, c.ix, gl.STATIC_DRAW);
        V.countryCount = c.ix.length;
        gl.bindVertexArray(null);
      }
      if (V.at) {
        V.lights = compile(gl, LIGHT_VS, LIGHT_FS, ["aPos"]);
        const lp = lightsMesh(V.at);
        V.lightVao = gl.createVertexArray();
        gl.bindVertexArray(V.lightVao);
        const b = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, lp, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
        V.lightCount = lp.length / 4;
        gl.bindVertexArray(null);
      }
      V.vao = gl.createVertexArray();
      gl.bindVertexArray(V.vao);
      const pb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, pb);
      gl.bufferData(gl.ARRAY_BUFFER, m.pos, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      const cb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, cb);
      gl.bufferData(gl.ARRAY_BUFFER, m.col, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0);
      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.ix, gl.STATIC_DRAW);
      V.count = m.ix.length;
      gl.bindVertexArray(null);
      V.empty = gl.createVertexArray();
    } catch (e) {
      console.error(e);
      V.failed = true;
    }
    return !V.failed;
  }

  // (the meadow) the Tower seen whole from far off: drawn as from a floor
  // of its (FAR_LIFT) with that floor's band filled in
  const LAND_GAIN = 1.45;
  const FAR_LIFT = 20 * FLOOR + 4, FAR_DRUM = { r: 82, below: -100, above: 100 };
  function create(opts = {}) {
    const at = opts.at ? { x: opts.at.x, z: opts.at.z, y: groundAt(opts.at.x, opts.at.z) + RAISE } : null;
    return { gl: null, failed: false, cover: opts.cover ?? HEAVY, clouds: opts.clouds !== false, div: Math.max(1, Math.min(4, opts.div || 2)), low: null, lift: opts.lift || 0, drum: opts.drum || null, at, bare: !!opts.bare };
  }

  const lightOf = (light) => ({ sun: light.sun, key: light.color, sky: light.sky, hor: light.horizon, zen: light.zenith });

  function far(V, gl, f) {
    if (!make(V, gl)) return;
    // the game's projection, its near and far put out to the land's
    const p = f.proj, near = f.near || 5, farM = 400000;
    const P = new Float32Array(p);
    P[10] = (farM + near) / (near - farM);
    P[14] = (2 * farM * near) / (near - farM);
    // (the Tower's world) the eye lifted: the land moved down under it
    // (the meadow) and moved out to where the place stands on it
    const O = V.at ? [V.at.x, V.at.y, V.at.z] : [0, 0, 0];
    const T = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -O[0], -V.lift - O[1], -O[2], 1]);
    const vp = window.Mat.multiply(P, V.lift || V.at ? window.Mat.multiply(f.view, T) : f.view);
    const eyeL = [f.eye[0] + O[0], f.eye[1] + V.lift + O[1], f.eye[2] + O[2]];
    const L = lightOf(f.light), u = V.land.u, from = f.keyed ? f.light.key : L.sun, air = f.haze ?? 1;
    gl.useProgram(V.land.prog);
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform3fv(u.uEye, eyeL);
    gl.uniform1f(u.uGain, V.at ? LAND_GAIN : 1);
    const murk = V.at ? Math.min(1, V.murk || 0) : 0;
    gl.uniform1f(u.uHaze, (V.at ? 3.5 * (1 + 2.5 * murk) : 1) * air);
    gl.uniform1f(u.uSnow, V.at ? Math.min(1, V.snowLie || 0) : 0);
    gl.uniform1f(u.uWet, V.at ? Math.min(1, V.wet || 0) : 0);
    gl.uniform3fv(u.uFrom, from);
    gl.uniform3fv(u.uGlint, f.glint || from);
    gl.uniform3fv(u.uKey, L.key);
    gl.uniform3fv(u.uSky, L.sky);
    gl.uniform3fv(u.uHor, L.hor);
    gl.uniform3fv(u.uZen, L.zen);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(V.vao);
    gl.drawElements(gl.TRIANGLES, V.count, gl.UNSIGNED_INT, 0);
    if (V.towerVao) {
      const t = V.tower.u;
      gl.useProgram(V.tower.prog);
      gl.uniformMatrix4fv(t.uVP, false, vp);
      gl.uniform3fv(t.uEye, eyeL);
      gl.uniform3fv(t.uSun, L.sun);
      gl.uniform3fv(t.uFrom, from);
      gl.uniform3fv(t.uKey, L.key);
      gl.uniform3fv(t.uSky, L.sky);
      gl.uniform3fv(t.uHor, L.hor);
      gl.uniform3fv(t.uZen, L.zen);
      gl.uniform1f(t.uHaze, (V.at ? 1.6 * (1 + 2.5 * murk) : 1) * air);
      gl.bindVertexArray(V.towerVao);
      gl.drawElements(gl.TRIANGLES, V.towerCount, gl.UNSIGNED_INT, 0);
      if (V.countryVao) {
        gl.bindVertexArray(V.countryVao);
        gl.drawElements(gl.TRIANGLES, V.countryCount, gl.UNSIGNED_INT, 0);
      }
    }
    if (V.lightVao) {
      const night = Math.min(1, Math.max(0, (0.12 - L.sun[1]) / 0.14));
      if (night > 0.01) {
        const q = V.lights.u;
        gl.useProgram(V.lights.prog);
        gl.uniformMatrix4fv(q.uVP, false, vp);
        gl.uniform3fv(q.uEye, eyeL);
        gl.uniform1f(q.uLamps, f.lamps ?? 1);
        gl.uniform1f(q.uTime, performance.now() / 1000);
        gl.uniform1f(q.uNight, night * night * (3 - 2 * night));
        gl.uniform1f(q.uHaze, 3.5 * (1 + 2.5 * murk) * air);
        gl.depthMask(false);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.bindVertexArray(V.lightVao);
        gl.drawArrays(gl.POINTS, 0, V.lightCount);
        gl.disable(gl.BLEND);
        gl.depthMask(true);
      }
    }
    gl.bindVertexArray(null);
    if (!f.keepDepth) gl.clear(gl.DEPTH_BUFFER_BIT);
  }

  // the low target, w × h at 1 / div
  function lowTarget(V, gl, w, h) {
    const lw = Math.max(1, Math.ceil(w / V.div)), lh = Math.max(1, Math.ceil(h / V.div));
    if (V.low && V.low.w === lw && V.low.h === lh) return V.low;
    if (V.low) { gl.deleteFramebuffer(V.low.fb); gl.deleteTexture(V.low.tex); }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, lw, lh);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    V.low = { w: lw, h: lh, tex, fb };
    return V.low;
  }

  function near(V, gl, f) {
    if (!V.clouds || !make(V, gl)) return;
    const L = lightOf(f.light), u = V.cloud.u;
    const low = lowTarget(V, gl, f.size[0], f.size[1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, low.fb);
    gl.viewport(0, 0, low.w, low.h);
    gl.useProgram(V.cloud.prog);
    // (the meadow: out where the place stands, the rays in the land's frame)
    const O = V.at ? [V.at.x, V.at.y, V.at.z] : null;
    gl.uniform1i(u.uDiv, V.div);
    gl.uniformMatrix4fv(u.uIV, false, O ? window.Mat.multiply(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, O[0], O[1], O[2], 1]), f.invViewProj) : f.invViewProj);
    gl.uniform3fv(u.uEye, O ? [f.eye[0] + O[0], f.eye[1] + O[1], f.eye[2] + O[2]] : f.eye);
    gl.uniform3fv(u.uSun, L.sun);
    gl.uniform3fv(u.uKey, L.key);
    gl.uniform3fv(u.uHor, L.hor);
    gl.uniform3fv(u.uZen, L.zen);
    gl.uniform1i(u.uDepth, f.depthUnit);
    gl.uniform1f(u.uCover, V.cover);
    gl.uniform1f(u.uTime, f.t || 0);
    gl.uniform1f(u.uY0, V.drum ? V.lift + DECK_OVER : DECK[0]); // (a floor of the Tower: the deck's foot just over its ceiling)
    gl.uniform1f(u.uLow, V.drum || V.at ? 1 : 0);
    gl.uniform1f(u.uY1, DECK[1]);
    gl.uniform1f(u.uLift, V.drum ? V.lift : V.at ? FAR_LIFT : V.lift);
    gl.uniform1f(u.uRise, V.lift);
    gl.uniform1f(u.uBand, V.at && !V.drum ? FAR_DRUM.r : 0);
    gl.uniform1f(u.uDrum, V.drum ? V.drum.r : V.at ? FAR_DRUM.r : 0);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(V.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // joined over the scene (premultiplied: what is behind × the clouds' T)
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb);
    gl.viewport(0, 0, f.size[0], f.size[1]);
    gl.useProgram(V.join.prog);
    gl.activeTexture(gl.TEXTURE10);
    gl.bindTexture(gl.TEXTURE_2D, low.tex);
    gl.uniform1i(V.join.u.uLow, 10);
    gl.uniform1i(V.join.u.uDepth, f.depthUnit);
    gl.uniform1i(V.join.u.uDiv, V.div);
    gl.uniformMatrix4fv(V.join.u.uIV, false, f.invViewProj);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE10);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }

  // the conditions at height y (m): a 16 °C day at the foot, the
  // atmosphere's lapse of 6.5 °C a km; the wind ~3 m/s at the foot rising
  // as the log of height, strongest through and over the deck
  function weather(y) {
    const h = Math.max(0, y);
    const tempC = 16 - 0.0065 * h;
    const windMs = 3 + 2.2 * Math.log(1 + h / 10) * (h > DECK[0] ? 1.35 : 1);
    const pressure = 101.3 * Math.pow(1 - 2.25577e-5 * h, 5.25588);
    return { tempC, windMs, pressure };
  }

  return { create, far, near, weather, DECK, HEAVY, heightAt, groundAt };
})();

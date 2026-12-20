// (Clash) The far city's facades and skyline, for the game only
// (tools/root-city/vendor.py splices this file into the copy of city.js;
// build(..., { game: true })).
//
// The diorama's ring city round the moat is a plaster box and a roof slab a
// house: fine under its own fog, bare from the canal bridge in the game.
// Here each of those houses gets a facade on the sides that face the hub
// (the Canal Quarter): a plinth, an arcade or doors on the street, a string
// course a floor, windows with sills and hoods (their glass lit by night:
// tools/tower-city.mjs lights two in five), balconies on the piano nobile, a
// cornice, a hipped roof in steps, and now and then a roof terrace, a
// cupola or a tower house rising from it. Detail falls off with distance
// from the hub (the far chunks are drawn coarse anyway: game/client/lod.js):
// within RICH m every piece, within MID m windows, courses and cornices,
// beyond only windows, so the skyline still lights up at night.
//
// Over the houses stand the skyline's landmarks, set on the sight lines out
// of the hub (west under the aqueduct, east along the canal, north over the
// Hall and up the aqueduct's lane): domed churches on drums ringed with
// windows, campaniles with belfries lit by night, and palaces with long
// loggias. Domes go through dome(), so the statues thread's angels land on
// them (B.statues); spires and campanile caps push their own angel sites.

// windows and lanterns lit by night whatever the hour's draw (the plan's `lit`:
// dark glass by day, glowing by night), a name of the game's own
NAMES.push("nightlit"); MAT.nightlit = NAMES.length - 1;
const SKY_HUB = [0, 15]; // the hub's middle (the piazza), diorama metres
const SKY_RICH = 190, SKY_MID = 280;

function skyRng(x, z) { return rng(((Math.floor(x * 7.31) * 73856093) ^ (Math.floor(z * 5.17) * 19349663)) >>> 0); }
function skyStatue(B, x, y, z, kind, s) { (B.statues = B.statues || []).push([x, y, z, kind, s]); }
// a disc in rows a quarter of its radius deep (seen from afar: few boxes)
function skyDisc(B, cx, cz, r, y0, y1, mat) {
  const n = Math.max(2, Math.round(r / 1.1)), st = 2 * r / n;
  for (let i = 0; i < n; i++) { const zz = -r + st * (i + 0.5), o = Math.sqrt(Math.max(0, r * r - zz * zz)) + st * 0.15; B.box(cx - o, y0, cz + zz - st / 2, cx + o, y1, cz + zz + st / 2, mat); }
}
// a dome for the far skyline: a few rings of copper in coarse rows, a lantern lit by night, an angel on it
function skyDome(B, cx, y, cz, r, angel) {
  const n = Math.max(4, Math.min(7, Math.round(r / 1.4)));
  for (let k = 0; k < n; k++) { const a0 = (k / n) * Math.PI / 2, a1 = ((k + 1) / n) * Math.PI / 2; skyDisc(B, cx, cz, r * Math.cos(a0), y + r * Math.sin(a0), y + r * Math.sin(a1), "copperA"); }
  const top = y + r, lr = Math.max(0.7, r * 0.2);
  skyDisc(B, cx, cz, lr, top - 0.2, top + 1.6, "trim"); B.box(cx - lr - 0.05, top + 0.2, cz - lr * 0.55, cx + lr + 0.05, top + 1.4, cz + lr * 0.55, "nightlit"); B.box(cx - lr * 0.55, top + 0.2, cz - lr - 0.05, cx + lr * 0.55, top + 1.4, cz + lr + 0.05, "nightlit");
  skyDisc(B, cx, cz, lr * 1.2, top + 1.6, top + 1.9, "copperA"); skyDisc(B, cx, cz, lr * 0.6, top + 1.9, top + 2.6, "copperA");
  B.box(cx - 0.1, top + 2.6, cz - 0.1, cx + 0.1, top + 3.0, cz + 0.1, "gold");
  if (angel) skyStatue(B, cx, top + 3.0, cz, "angel", Math.min(1.6, 0.5 + r / 10));
  return top + 3.0;
}

// the landmarks: [kind, x, z, size, height]
const SKY_MARKS = [
  // west: past the aqueduct, along the canal and the moat's bend
  ["campanile", -92, 14, 5.2, 44], ["church", -150, 24, 9, 0], ["palace", -122, 52, 30, 0], ["church", -215, -8, 11, 0], ["campanile", -262, 44, 6, 52], ["church", -300, -70, 8, 0],
  // east: along the canal past the quarter's gate
  ["church", 116, 14, 8.5, 0], ["campanile", 152, 34, 5.5, 46], ["palace", 128, 60, 28, 0], ["church", 222, 6, 12, 0], ["campanile", 286, -22, 6, 50], ["church", 300, -90, 9, 0],
  // north: over the Hall and up the aqueduct's lane
  ["campanile", -14, 104, 5, 40], ["church", 42, 124, 9.5, 0], ["palace", -78, 120, 30, 0], ["church", -2, 214, 14, 0], ["campanile", 92, 168, 5.5, 46], ["church", -82, 196, 10, 0],
  ["campanile", -58, 262, 6, 50], ["church", 120, 250, 10, 0], ["campanile", 52, 300, 5.5, 44], ["church", -170, 150, 9, 0], ["campanile", 186, 120, 5.5, 44],
  // south-east and south-west, seen over the Tower Road's flanks
  // (the Tower widened, 2026-12-20: these four moved out past the wider moat)
  ["church", 234, -190, 10, 0], ["church", -234, -170, 10, 0], ["campanile", 200, -268, 5.5, 46], ["campanile", -210, -272, 5.5, 46],
];
// and more about the rings: every 60-odd m round each, a church, a campanile or a palace
{ const R = rng(4242), TZ0 = TZ, free = (x, z, r) => !(x + r > -72 && x - r < 72 && z + r > -33 && z - r < 84) && !(Math.abs(x + 36) < 16 + r && z > TZ0) && !(Math.abs(x) < 18 + r && z < 6 && z > TZ0)
    && octHalf(MOAT + 28 + r, z - TZ0) < Math.abs(x) - 0.01 && Math.abs(x) < 470 - r && Math.abs(z - TZ0) < 470 - r && SKY_MARKS.every((m) => Math.hypot(m[1] - x, m[2] - z) > m[3] * 0.7 + r + 14);
  for (const [rad, step] of [[175, 52], [235, 58], [300, 64], [370, 72], [440, 80]]) {
    const n = Math.floor(2 * Math.PI * rad / step);
    for (let k = 0; k < n; k++) {
      const a = (k + R() * 0.6) / n * Math.PI * 2, rr = rad + (R() - 0.5) * 24, x = Math.cos(a) * rr, z = TZ0 + Math.sin(a) * rr, t = R();
      const m = t < 0.42 ? ["church", x, z, 8 + R() * 5, 0] : t < 0.8 ? ["campanile", x, z, 4.8 + R() * 1.4, 38 + R() * 16] : t < 0.9 ? ["palace", x, z, 24 + R() * 10, 0] : ["church", x, z, 14 + R() * 4, 0];
      if (free(x, z, m[3] * 0.8)) SKY_MARKS.push(m);
    }
  }
}
function skyReserved(x0, z0, x1, z1) {
  for (const [, mx, mz, s] of SKY_MARKS) { const r = s * 0.5 + 6; if (x1 > mx - r && x0 < mx + r && z1 > mz - r && z0 < mz + r) return true; }
  return false;
}

// a facade on side F (u along, v up, w out) of length L and height H
function skyFacade(F, L, H, lvl, rr, wall, S) {
  const gh = 5.0, fh = 3.8, nf = Math.max(1, Math.floor((H - gh) / fh) + 1);
  const bays = Math.max(1, Math.floor((L - 0.8) / 2.6)), bw = (L - 0.8) / bays, u0 = 0.4;
  const hood = rr() < 0.5 ? "trim" : "stone";
  if (lvl >= 2) F.box(0, L, 0, 0.7, 0, 0.16, "stone", 0.4); // plinth
  // the ground floor: an arcade of round arches, or doors and shop openings
  if (lvl >= 2) {
    const arc = rr() < 0.45;
    for (let i = 0; i < bays; i++) {
      const c = u0 + bw * (i + 0.5);
      if (arc) { const hw = Math.min(bw * 0.36, 1.3), top = 3.9;
        F.box(c - hw, c + hw, 0.7, top - hw * 0.6, 0, 0.03, "dark"); F.box(c - hw * 0.7, c + hw * 0.7, top - hw * 0.6, top, 0, 0.03, "dark");
        F.box(c - hw - 0.18, c + hw + 0.18, top, top + 0.3, 0, 0.12, "trim"); }
      else if (i % 2 === 0 || rr() < 0.3) { const hw = Math.min(bw * 0.3, 0.9), top = 2.9 + rr() * 0.6;
        F.box(c - hw, c + hw, 0.7, top, 0, 0.03, i % 2 ? "door" : "dark", rr()); F.box(c - hw - 0.15, c + hw + 0.15, top, top + 0.28, 0, 0.12, hood); }
      else { const hw = Math.min(bw * 0.3, 0.7); F.box(c - hw, c + hw, 1.6, 3.2, 0, 0.02, "glass"); F.box(c - hw - 0.1, c + hw + 0.1, 1.5, 1.6, 0, 0.1, "trim"); }
    }
  }
  // the upper floors: a string course each, windows, the piano nobile's balconies
  const tall = rr() < 0.5, twin = rr() < 0.25, balc = lvl >= 2 && rr() < 0.6, longBalc = balc && rr() < 0.35;
  for (let f = 1; f < nf; f++) {
    const y = gh + (f - 1) * fh;
    if (y + 2.6 > H - 0.8) break;
    if (lvl >= 1) F.box(0, L, y - 0.22, y, 0, 0.12, "trim", 0.5);
    const wh = f === 1 && tall ? 2.6 : 2.1, wy = y + 0.6;
    for (let i = 0; i < bays; i++) {
      const c = u0 + bw * (i + 0.5), hw = Math.min(bw * 0.27, 0.65);
      if (twin && lvl >= 1) { F.box(c - hw, c - 0.06, wy, wy + wh, 0, 0.02, "glass"); F.box(c + 0.06, c + hw, wy, wy + wh, 0, 0.02, "glass"); F.box(c - 0.06, c + 0.06, wy, wy + wh, 0, 0.06, "trim"); }
      else if (lvl >= 1 || rr() < 0.3) F.box(c - hw, c + hw, wy, wy + wh, 0, 0.02, lvl < 2 && rr() < 0.45 ? "nightlit" : "glass");
      if (lvl >= 2) F.box(c - hw - 0.12, c + hw + 0.12, wy - 0.12, wy, 0, 0.1, "trim");
      if (lvl >= 2) { F.box(c - hw - 0.16, c + hw + 0.16, wy + wh, wy + wh + 0.22, 0, 0.12, hood); if (f === 1 && tall) F.box(c - hw * 0.5, c + hw * 0.5, wy + wh + 0.22, wy + wh + 0.42, 0, 0.12, hood); }
      if (f === 1 && balc && !longBalc && (bays < 3 || i % 2 === 1 || i === (bays >> 1))) { // a small balcony: slab, posts, rail
        F.box(c - hw - 0.35, c + hw + 0.35, y + 0.42, y + 0.6, 0, 0.75, "stone"); F.box(c - hw - 0.3, c + hw + 0.3, y + 1.45, y + 1.55, 0.6, 0.72, "iron");
        for (const s of [-1, 1]) F.box(c + s * (hw + 0.3) - 0.04, c + s * (hw + 0.3) + 0.04, y + 0.6, y + 1.45, 0.6, 0.72, "iron"); }
    }
    if (f === 1 && longBalc) { // a balcony along the whole piano nobile
      F.box(0.3, L - 0.3, y + 0.42, y + 0.6, 0, 0.9, "stone"); F.box(0.35, L - 0.35, y + 1.45, y + 1.58, 0.75, 0.88, "trim");
      for (let u = 0.4; u < L - 0.3; u += 1.1) F.box(u, u + 0.16, y + 0.6, y + 1.45, 0.76, 0.86, "trim"); }
  }
  // the cornice: two steps out
  if (lvl >= 1) { F.box(-0.05, L + 0.05, H - 0.45, H - 0.15, 0, 0.18, "trim"); F.box(-0.2, L + 0.2, H - 0.15, H + 0.05, 0, 0.42, "trim"); }
  // pilasters at the corners
  if (lvl >= 2) for (const u of [0, L - 0.45]) F.box(u, u + 0.45, 0.7, H - 0.45, 0, 0.1, wall === "stone" ? "trim" : "stone", 0.5);
}

// a hipped roof in steps over x0..x1, z0..z1 from y
function skyRoof(B, x0, z0, x1, z1, y, along, steps, copper) {
  let a = x0 - 0.45, b = x1 + 0.45, c = z0 - 0.45, d = z1 + 0.45;
  const span = along ? d - c : b - a, st = span / (2 * steps + 1), m = copper ? "copperA" : "roofA";
  for (let s = 0; s < steps; s++) {
    if ((along ? d - c : b - a) < st) break;
    B.box(a, y, c, b, y + st * 0.55, d, m);
    if (along) { c += st; d -= st; } else { a += st; b -= st; }
    a += st * 0.35; b -= st * 0.35; y += st * 0.55;
  }
  B.box(a, y, c, b, y + 0.25, d, m);
  return y + 0.25;
}

// a small cupola: drum of piers, copper cap, a lantern lit by night
function skyCupola(B, x, y, z, r) {
  B.box(x - r - 0.2, y, z - r - 0.2, x + r + 0.2, y + 0.6, z + r + 0.2, "trim");
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.box(x + dx * r - 0.3 * (dx > 0), y + 0.6, z + dz * r - 0.3 * (dz > 0), x + dx * r + 0.3 * (dx < 0), y + 2.8, z + dz * r + 0.3 * (dz < 0), "trim");
  B.box(x - r * 0.6, y + 0.8, z - r * 0.6, x + r * 0.6, y + 2.5, z + r * 0.6, "nightlit");
  B.box(x - r - 0.3, y + 2.8, z - r - 0.3, x + r + 0.3, y + 3.1, z + r + 0.3, "trim");
  B.box(x - r * 0.8, y + 3.1, z - r * 0.8, x + r * 0.8, y + 3.7, z + r * 0.8, "copperA");
  B.box(x - r * 0.5, y + 3.7, z - r * 0.5, x + r * 0.5, y + 4.2, z + r * 0.5, "copperA");
  B.box(x - 0.15, y + 4.2, z - 0.15, x + 0.15, y + 4.6, z + 0.15, "gold");
  return y + 4.6;
}

// the sides of a box x0..x1, z0..z1 that face the hub, as facade frames
function skySides(B, x0, z0, x1, z1) {
  const out = [];
  if (SKY_HUB[1] < z0) out.push([new Frame(B, x0, z0, 1, 0, 0, -1), x1 - x0]); // facing -z
  if (SKY_HUB[1] > z1) out.push([new Frame(B, x1, z1, -1, 0, 0, 1), x1 - x0]); // facing +z
  if (SKY_HUB[0] < x0) out.push([new Frame(B, x0, z1, 0, -1, -1, 0), z1 - z0]); // facing -x
  if (SKY_HUB[0] > x1) out.push([new Frame(B, x1, z0, 0, 1, 1, 0), z1 - z0]); // facing +x
  return out;
}

// one of the ring city's houses (ringCity's put, in the game)
function skyHouse(B, S, x, z, W, D, H, along) {
  if (skyReserved(x, z, x + W, z + D)) return;
  const rr = skyRng(x, z), cx = x + W / 2, cz = z + D / 2, dist = Math.hypot(cx - SKY_HUB[0], cz - SKY_HUB[1]);
  // the full facade only where it's seen whole: the first rows round the moat, the aqueduct's lane, the quarter's edges
  const front = Math.hypot(cx, cz - TZ) < 176 + MOAT - 130 || Math.abs(cx + 36) < 26 || (Math.abs(cx) < 80 && cz > -40 && cz < 92);
  const lvl = dist < SKY_RICH && front ? 2 : dist < SKY_MID ? 1 : 0;
  const walls = ["far", "far", "wall", "wall2", "brick", "stone", "bands", "far", "wall2", "marble"];
  const wall = walls[Math.floor(rr() * walls.length)];
  H = Math.max(9, H + (rr() < 0.3 ? 3.8 : 0));
  B.box(x, 0, z, x + W, H, z + D, wall, rr());
  const sides = skySides(B, x, z, x + W, z + D);
  if (lvl === 1) sides.sort((p, q) => q[1] - p[1]).length = Math.min(1, sides.length); // further: the broader side only
  if (lvl === 0) sides.sort((p, q) => q[1] - p[1]).length = Math.min(1, sides.length); // far off: a few windows on the broader side
  for (const [F, L] of sides) skyFacade(F, L, H, lvl, rr, wall, S);
  const r = rr();
  if (r < 0.1 && lvl >= 1) { // a tower house rising from the roof
    const tw = Math.min(W, D) * 0.55, tx = x + (rr() < 0.5 ? 0.3 : W - tw - 0.3), tz = z + (D - tw) / 2, th = 7 + rr() * 9;
    skyRoof(B, x, z, x + W, z + D, H, along, 2, false);
    B.box(tx, H, tz, tx + tw, H + th, tz + tw, wall === "far" ? "stone" : wall, rr());
    for (const [F, L] of skySides(B, tx, tz, tx + tw, tz + tw)) { for (let y = H + 2; y < H + th - 2; y += 3.4) F.box(L / 2 - 0.4, L / 2 + 0.4, y, y + 1.6, 0, 0.02, "nightlit"); }
    if (rr() < 0.5) for (let u = 0; u < tw; u += 1.0) for (const [a, b] of [[tz - 0.1, tz + 0.3], [tz + tw - 0.3, tz + tw + 0.1]]) B.box(tx + u, H + th, a, tx + u + 0.6, H + th + 0.9, b, "stone");
    else skyRoof(B, tx, tz, tx + tw, tz + tw, H + th, true, 3, rr() < 0.4);
  } else if (r < 0.28 && lvl >= 1) { // a roof terrace: a balustrade round a flat roof, a pergola or altana
    B.box(x - 0.1, H, z - 0.1, x + W + 0.1, H + 0.15, z + D + 0.1, "trim");
    for (const [F, L] of skySides(B, x, z, x + W, z + D)) { F.box(0, L, H + 0.15, H + 0.55, -0.25, 0, "trim"); F.box(0, L, H + 1.0, H + 1.15, -0.25, 0, "trim"); for (let u = 0.2; u < L - 0.2; u += 1.6) F.box(u, u + 0.3, H + 0.55, H + 1.0, -0.22, -0.03, "trim"); }
    if (rr() < 0.6) { const ax = x + W * 0.25, az = z + D * 0.25; // an altana: a timber deck on posts, cloth over it
      for (const [px, pz] of [[ax, az], [ax + W * 0.5, az], [ax, az + D * 0.5], [ax + W * 0.5, az + D * 0.5]]) B.box(px - 0.1, H, pz - 0.1, px + 0.1, H + 2.6, pz + 0.1, "timber");
      B.box(ax - 0.2, H + 2.6, az - 0.2, ax + W * 0.5 + 0.2, H + 2.75, az + D * 0.5 + 0.2, rr() < 0.5 ? "cloth" : "cloth2", rr()); }
    if (rr() < 0.25) B.lights.push([cx, H + 1.2, cz, 0]);
  } else {
    const top = skyRoof(B, x, z, x + W, z + D, H, along, lvl + 1, false);
    if (lvl >= 1 && rr() < 0.12) skyCupola(B, cx, top - 0.3, cz, 1.1);
    else if (rr() < 0.3) B.box(cx + (rr() - 0.5) * W * 0.5 - 0.35, top - 0.5, cz - 0.35, cx + (rr() - 0.5) * W * 0.5 + 0.35, top + 1.0, cz + 0.35, "brick"); // a chimney
  }
}

// a domed church: a nave with a pedimented front toward the hub, a drum ringed with windows, a dome
function skyChurch(B, S, x, z, s) {
  const rr = skyRng(x, z), W = s * 1.5, D = s * 2.2, H = 14 + s * 0.6, wall = rr() < 0.5 ? "marble" : rr() < 0.5 ? "stone" : "bands";
  const x0 = x - W / 2, z0 = z - D / 2, x1 = x + W / 2, z1 = z + D / 2;
  B.box(x0 - 0.6, 0, z0 - 0.6, x1 + 0.6, 1.2, z1 + 0.6, "stone"); // the podium
  B.box(x0, 1.2, z0, x1, H, z1, wall, rr());
  for (const [F, L] of skySides(B, x0, z0, x1, z1)) {
    F.box(0, L, H - 0.6, H, 0, 0.45, "trim");
    const n = Math.max(3, Math.floor(L / 3.2)), bw = L / n;
    for (let i = 0; i < n; i++) { const c = bw * (i + 0.5);
      F.box(c - 0.32, c + 0.32, 1.2, H - 0.6, 0, 0.22, "trim"); // pilasters
      if (i < n - 1) { const u = c + bw / 2, m = rr() < 0.7 ? "nightlit" : "glass"; F.box(u - 0.55, u + 0.55, 4.5, 9.0, 0, 0.02, m); F.box(u - 0.4, u + 0.4, 9.0, 9.6, 0, 0.02, m); F.box(u - 0.75, u + 0.75, 9.6, 9.9, 0, 0.14, "trim"); } }
    F.box(L / 2 - 1.3, L / 2 + 1.3, 1.2, 5.2, 0, 0.04, "door"); F.box(L / 2 - 1.7, L / 2 + 1.7, 5.2, 5.6, 0, 0.3, "trim");
    // a pediment in steps
    for (let k = 0; k < 8; k++) { const hw = L / 2 + 0.3 - k * (L / 16); if (hw < 0.4) break; F.box(L / 2 - hw, L / 2 + hw, H + k * 0.55, H + (k + 1) * 0.55, 0, 0.3, k === 0 ? "trim" : wall); }
    F.box(L / 2 - 0.9, L / 2 + 0.9, H + 1.2, H + 2.6, 0, 0.34, rr() < 0.5 ? "gold" : "glass");
  }
  const roofTop = skyRoof(B, x0, z0, x1, z1, H, true, 3, false);
  // the drum: a ring of piers with windows between, lit by night
  const r = s * 0.62, dy = roofTop - 0.5, dh = 4.2;
  skyDisc(B, x, z, r + 0.5, dy, dy + 0.8, "trim");
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, a2 = (k + 0.5) / 12 * Math.PI * 2;
    B.box(px - 0.5, dy + 0.8, pz - 0.5, px + 0.5, dy + dh, pz + 0.5, "trim");
    const wx = x + Math.cos(a2) * (r - 0.25), wz = z + Math.sin(a2) * (r - 0.25); B.box(wx - 0.45, dy + 1.5, wz - 0.45, wx + 0.45, dy + dh - 0.6, wz + 0.45, "nightlit"); }
  skyDisc(B, x, z, r - 0.2, dy + 0.8, dy + dh, wall);
  skyDisc(B, x, z, r + 0.4, dy + dh, dy + dh + 0.4, "trim");
  skyDome(B, x, dy + dh + 0.4, z, r, true);
  if (rr() < 0.6) { // a bell turret on the front corner nearest the hub
    const fx = SKY_HUB[0] < x ? x0 + 1.2 : x1 - 1.2, fz = SKY_HUB[1] < z ? z0 + 1.2 : z1 - 1.2;
    B.box(fx - 1.2, H, fz - 1.2, fx + 1.2, H + 7, fz + 1.2, wall); B.box(fx - 0.7, H + 4.5, fz - 1.25, fx + 0.7, H + 6.2, fz + 1.25, "nightlit"); B.box(fx - 1.25, H + 4.5, fz - 0.7, fx + 1.25, H + 6.2, fz + 0.7, "nightlit");
    const t = skyRoof(B, fx - 1.2, fz - 1.2, fx + 1.2, fz + 1.2, H + 7, true, 3, true); skyStatue(B, fx, t, fz, "angel", 0.6);
  }
}

// a campanile: a tall square shaft with string courses, a belfry of arches, a spire with an angel
function skyCampanile(B, S, x, z, s, h) {
  const rr = skyRng(x, z), wall = rr() < 0.5 ? "brick" : rr() < 0.5 ? "stone" : "bands", hw = s / 2, x0 = x - hw, z0 = z - hw, x1 = x + hw, z1 = z + hw;
  B.box(x0 - 0.4, 0, z0 - 0.4, x1 + 0.4, 2.0, z1 + 0.4, "stone");
  B.box(x0, 2.0, z0, x1, h, z1, wall, rr());
  const sides = [[new Frame(B, x0, z0, 1, 0, 0, -1), s], [new Frame(B, x1, z1, -1, 0, 0, 1), s], [new Frame(B, x0, z1, 0, -1, -1, 0), s], [new Frame(B, x1, z0, 0, 1, 1, 0), s]];
  for (const [F, L] of sides) {
    for (let y = 9; y < h - 8; y += 7.5) { F.box(-0.1, L + 0.1, y, y + 0.35, 0, 0.18, "trim"); F.box(L / 2 - 0.35, L / 2 + 0.35, y + 2.0, y + 4.4, 0, 0.02, "glass"); }
    for (const u of [0, L - 0.5]) F.box(u, u + 0.5, 2.0, h - 8, 0, 0.12, "trim");
    // the belfry: two arched openings a side, dark, a bell lit by night
    F.box(-0.15, L + 0.15, h - 8.4, h - 8, 0, 0.3, "trim");
    for (const c of [L * 0.28, L * 0.72]) { F.box(c - 0.7, c + 0.7, h - 7.4, h - 3.4, 0, 0.03, "nightlit"); F.box(c - 0.45, c + 0.45, h - 3.4, h - 2.9, 0, 0.03, "nightlit"); }
    F.box(-0.25, L + 0.25, h - 2.2, h - 1.8, 0, 0.35, "trim"); F.box(-0.4, L + 0.4, h - 1.8, h - 1.2, 0, 0.5, "trim");
    // a balcony round the belfry
    F.box(-0.6, L + 0.6, h - 8.0, h - 7.8, 0, 0.8, "stone"); F.box(-0.6, L + 0.6, h - 6.9, h - 6.8, 0.7, 0.8, "iron");
  }
  B.lights.push([x, h - 6, z, 0]);
  // the spire: an octagonal drum then a pyramid of copper in steps, or a small dome
  let t;
  if (rr() < 0.5) { B.box(x0 + 0.3, h - 1.2, z0 + 0.3, x1 - 0.3, h + 1.6, z1 - 0.3, "trim"); t = h + 1.6; for (let k = 0; k < 8; k++) { const r = hw * 0.85 * (1 - k / 8); B.box(x - r, t, z - r, x + r, t + 1.0, z + r, "copperA"); t += 1.0; } B.box(x - 0.1, t, z - 0.1, x + 0.1, t + 0.6, z + 0.1, "gold"); t += 0.6; }
  else { B.box(x0 + 0.3, h - 1.2, z0 + 0.3, x1 - 0.3, h + 0.4, z1 - 0.3, "trim"); return skyDome(B, x, h + 0.4, z, hw * 0.85, true); }
  skyStatue(B, x, t, z, "angel", 0.8);
}

// a palace: a long front of three storeys, a ground arcade, a loggia above it, a roofline of urns
function skyPalace(B, S, x, z, s) {
  const rr = skyRng(x, z), L = s, D = 16, H = 19, wall = rr() < 0.5 ? "marble" : "bands";
  const alongX = Math.abs(x - SKY_HUB[0]) < Math.abs(z - SKY_HUB[1]);
  const W = alongX ? L : D, Dz = alongX ? D : L, x0 = x - W / 2, z0 = z - Dz / 2, x1 = x + W / 2, z1 = z + Dz / 2;
  B.box(x0, 0, z0, x1, H, z1, wall, rr());
  for (const [F, Lf] of skySides(B, x0, z0, x1, z1)) {
    F.box(0, Lf, 0, 0.9, 0, 0.2, "stone");
    const n = Math.max(3, Math.floor(Lf / 3.6)), bw = Lf / n;
    for (let i = 0; i < n; i++) { const c = bw * (i + 0.5);
      F.box(c - 1.1, c + 1.1, 0.9, 4.2, 0, 0.03, "dark"); F.box(c - 0.75, c + 0.75, 4.2, 4.9, 0, 0.03, "dark"); // the arcade
      F.box(c - 1.2, c + 1.2, 10.4, 10.6, 0, 0.03, "dark"); F.box(c - 1.2, c + 1.2, 6.6, 10.4, 0, 0.03, i % 2 ? "nightlit" : "dark"); // the loggia
      F.box(c - 0.55, c + 0.55, 12.8, 15.6, 0, 0.02, "glass"); F.box(c - 0.75, c + 0.75, 15.6, 15.9, 0, 0.14, "trim"); F.box(c - 0.7, c + 0.7, 12.6, 12.8, 0, 0.12, "trim");
      F.box(c - bw / 2, c - bw / 2 + 0.4, 5.6, 11.4, 0, 0.3, "trim"); }
    F.box(0, Lf, 5.3, 5.6, 0, 0.3, "trim"); F.box(0, Lf, 5.6, 6.6, 0.9, 1.2, "trim"); F.box(0, Lf, 5.6, 5.75, 0, 1.2, "stone"); // the loggia's balcony
    F.box(0, Lf, 11.4, 11.9, 0, 0.22, "trim"); F.box(-0.2, Lf + 0.2, H - 0.6, H, 0, 0.5, "trim");
    F.box(0, Lf, H, H + 1.1, 0, 0.25, "trim"); // the roof balustrade
    for (let u = bw / 2; u < Lf; u += bw) { F.box(u - 0.3, u + 0.3, H + 1.1, H + 2.0, 0, 0.25, "stone"); if ((Math.round(u / bw) % 3) === 1) { const p = F.world(u, H + 2.0, 0.12); skyStatue(B, p[0], p[1], p[2], "saint", 0.55); } }
  }
  B.box(x0 + 0.3, H, z0 + 0.3, x1 - 0.3, H + 0.2, z1 - 0.3, "roofA");
  B.lights.push([x, 8, z, 0]);
}

function skyline(B, S) {
  for (const [kind, x, z, s, h] of SKY_MARKS) {
    if (kind === "church") skyChurch(B, S, x, z, s);
    else if (kind === "campanile") skyCampanile(B, S, x, z, s, h);
    else skyPalace(B, S, x, z, s);
  }
}

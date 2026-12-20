// (Clash) The hub's interiors, for the game only (tools/root-city/vendor.py
// splices this file into the copy of city.js; build(..., { game: true })).
//
// The diorama shows its rooms by lifting the shells; a body has to walk in.
// So each service's house (the buyer, the outfitter, the smith, the inn, the
// healer) and the Hall keep a hollow ground floor: side and back walls as
// thick as the front, a timber floor, a ceiling with beams under the upper
// floors (still solid), and their doors and open stalls left open. Each
// hollow room is recorded in B.interiors (world rect, the way out to the
// street, its ceiling height) and the three rooms the diorama doesn't
// furnish get counters, shelves, racks and cots here, at human scale: a
// counter 1.0 m high, shelves to 2.2 m, doors 1.6 to 2.4 m wide. Where a
// shopkeeper will stand, B.spots gets a `keeper` spot (the townsfolk slice).

// The house's body behind its front, hollow on the ground floor (house(),
// in place of its one solid box).
function hollowBody(F, opt, W, D, T, gh, top, arcade, mat, tint) {
  const fw = -(arcade || 0) - T * 0.9, ceil = 0.3, in0 = 0.02 + T, in1 = W - 0.02 - T, back = -D + T, i0 = F.B.b.length / 8;
  F.box(0.02, in0, 0, gh, -D, fw, mat, tint);
  F.box(in1, W - 0.02, 0, gh, -D, fw, mat, tint);
  F.box(in0, in1, 0, gh, -D, back, mat, tint);
  F.box(in0, in1, 0, 0.15, back, fw, "i_floor");
  F.box(in0, in1, gh - ceil, gh, back, fw, "i_plaster");
  for (let u = in0 + 0.5; u < in1 - 0.3; u += 1.3) F.box(u, u + 0.24, gh - ceil - 0.3, gh - ceil, back, fw, "timber");
  F.box(0.02, W - 0.02, gh, top, -D, arcade ? -T * 0.9 : fw, mat, tint);
  const a = F.world(in0, 0, fw), b = F.world(in1, 0, back);
  // (its own boxes, kept when tools/tower-city.mjs clears the room of the
  // neighbours the diorama let overlap it; so are the furnishings, B.kept)
  (F.B.kept || (F.B.kept = [])).push([i0, F.B.b.length / 8]);
  (F.B.interiors || (F.B.interiors = [])).push({ name: opt.service || "The Hall", x0: Math.min(a[0], b[0]), z0: Math.min(a[2], b[2]), x1: Math.max(a[0], b[0]), z1: Math.max(a[2], b[2]), out: [F.nx, F.nz], ceil: gh - ceil });
}

// A room's own frame: `a` along its front (0..len), `d` in from the front
// (0..deep), y up from the street (its floor's top is 0.15).
function roomFrame(B, r) {
  const alongX = r.out[1] !== 0, len = alongX ? r.x1 - r.x0 : r.z1 - r.z0, deep = alongX ? r.z1 - r.z0 : r.x1 - r.x0;
  const at = (a, d) => alongX ? [r.x0 + a, r.out[1] < 0 ? r.z0 + d : r.z1 - d] : [r.out[0] < 0 ? r.x0 + d : r.x1 - d, r.z0 + a];
  const box = (a0, a1, y0, y1, d0, d1, m, t) => { const p = at(a0, d0), q = at(a1, d1); B.box(p[0], y0, p[1], q[0], y1, q[1], m, t); };
  return { len, deep, at, box };
}

function furnishMore(B, R, S) {
  B.spots = B.spots || [];
  const F0 = 0.15; // the room's floor
  const lampAt = (L, a, d, y) => { L.box(a - 0.14, a + 0.14, y, y + 0.34, d - 0.14, d + 0.14, "lamp"); L.box(a - 0.02, a + 0.02, y + 0.34, y + 1.2, d - 0.02, d + 0.02, "i_metal"); const p = L.at(a, d); B.lights.push([p[0], y + 0.12, p[1], 2]); };
  const shelves = (L, a0, a1, d0, d1, top, goods) => { // a shelf unit: two sides, boards every 0.5 m, things on them
    L.box(a0, a0 + 0.06, F0, top, d0, d1, "i_wood"); L.box(a1 - 0.06, a1, F0, top, d0, d1, "i_wood");
    for (let y = F0 + 0.35; y < top; y += 0.5) {
      L.box(a0, a1, y, y + 0.04, d0, d1, "i_wood");
      for (let a = a0 + 0.1; a < a1 - 0.2;) { const w = 0.12 + R() * 0.2, h = 0.1 + R() * 0.28, m = goods[Math.floor(R() * goods.length)], dd = d0 + 0.04 + R() * Math.max(0, (d1 - d0) - 0.3); L.box(a, a + w, y + 0.04, y + 0.04 + h, dd, dd + Math.min(d1 - dd, 0.16 + R() * 0.12), m, R()); a += w + 0.05 + R() * 0.12; }
    }
  };
  const counter = (L, a0, a1, d) => { L.box(a0, a1, F0, 1.0, d - 0.3, d + 0.3, "i_wood"); L.box(a0 - 0.04, a1 + 0.04, 1.0, 1.06, d - 0.36, d + 0.36, "i_wood"); };
  const sack = (L, a, d) => { L.box(a - 0.25, a + 0.25, F0, F0 + 0.55, d - 0.2, d + 0.2, "i_cloth", 0.3 + R() * 0.4); L.box(a - 0.12, a + 0.12, F0 + 0.55, F0 + 0.68, d - 0.1, d + 0.1, "i_cloth", 0.3); };
  const chest = (L, a, d) => { L.box(a - 0.45, a + 0.45, F0, F0 + 0.5, d - 0.28, d + 0.28, "i_wood"); L.box(a - 0.47, a + 0.47, F0 + 0.44, F0 + 0.5, d - 0.3, d + 0.3, "i_metal"); };
  for (const r of B.interiors || []) {
    const L = roomFrame(B, r);
    if (r.name === "The buyer") { // a deep counter with brass scales, the back wall shelved with what's been bought, sacks and chests
      const cd = L.deep * 0.5; counter(L, 0.4, L.len - 1.6, cd);
      L.box(L.len / 2 - 0.5, L.len / 2 + 0.5, 1.06, 1.1, cd - 0.15, cd + 0.15, "gold"); L.box(L.len / 2 - 0.03, L.len / 2 + 0.03, 1.1, 1.7, cd - 0.03, cd + 0.03, "gold"); L.box(L.len / 2 - 0.45, L.len / 2 + 0.45, 1.66, 1.7, cd - 0.02, cd + 0.02, "gold");
      for (const s of [-1, 1]) L.box(L.len / 2 + s * 0.42 - 0.14, L.len / 2 + s * 0.42 + 0.14, 1.3, 1.34, cd - 0.14, cd + 0.14, "gold");
      shelves(L, 0.3, L.len - 0.3, L.deep - 0.45, L.deep, 2.4, ["pot", "i_metal", "i_cloth", "i_wood", "gold"]);
      for (let k = 0; k < 3; k++) sack(L, 0.6 + k * 0.6, cd + 1.1); chest(L, L.len - 0.9, cd + 1.2);
      lampAt(L, L.len / 2, cd, r.ceil - 1.2); lampAt(L, L.len / 2, 1.6, r.ceil - 1.4);
      B.spots.push(["keeper", r.name, ...L.at(L.len / 2, cd + 0.8)]);
    } else if (r.name === "The outfitter") { // racks of coats and cloaks down both sides, bolts of cloth, boots, a cutting table
      for (const [a0, a1] of [[0.1, 0.7], [L.len - 0.7, L.len - 0.1]]) {
        L.box(a0, a1, 1.9, 1.95, 1.2, L.deep - 0.6, "i_metal"); for (const d of [1.2, L.deep - 0.65]) L.box((a0 + a1) / 2 - 0.03, (a0 + a1) / 2 + 0.03, F0, 1.95, d, d + 0.05, "i_wood");
        for (let d = 1.4; d < L.deep - 0.8; d += 0.32) L.box(a0 + 0.08, a1 - 0.08, 0.85 + R() * 0.25, 1.88, d, d + 0.1, R() < 0.5 ? "cloth" : "cloth2", R());
      }
      L.box(1.4, L.len - 1.4, F0, 0.9, L.deep * 0.45 - 0.5, L.deep * 0.45 + 0.5, "i_wood");
      for (let k = 0; k < 4; k++) L.box(1.6 + k * 0.5, 2.0 + k * 0.5, 0.9, 0.9 + 0.14 + R() * 0.1, L.deep * 0.45 - 0.4, L.deep * 0.45 + 0.4, "cloth2", R());
      shelves(L, 1.0, L.len - 1.0, L.deep - 0.45, L.deep, 2.2, ["i_cloth", "cloth", "cloth2", "i_wood"]);
      for (let k = 0; k < 4; k++) { const a = 1.2 + k * 0.45; for (const o of [0, 0.14]) L.box(a + o, a + o + 0.11, F0, F0 + 0.22, L.deep - 0.75, L.deep - 0.5, "door"); }
      lampAt(L, L.len / 2, L.deep * 0.45, r.ceil - 1.2);
      B.spots.push(["keeper", r.name, ...L.at(L.len / 2, L.deep * 0.45 + 0.9)]);
    } else if (r.name === "The healer") { // cots along one wall, a work table with mortar and jars, shelves of remedies, herbs hung from the beams
      for (let d = 1.4; d + 2.0 < L.deep - 0.3; d += 2.4) { L.box(0.2, 1.1, F0, 0.55, d, d + 2.0, "i_wood"); L.box(0.25, 1.05, 0.55, 0.65, d + 0.05, d + 1.95, "i_cloth", 0.8); L.box(0.3, 1.0, 0.65, 0.78, d + 0.1, d + 0.5, "i_cloth", 0.9); }
      const ta = L.len * 0.6, td = L.deep * 0.5; L.box(ta - 1.0, ta + 1.0, F0, 0.9, td - 0.45, td + 0.45, "i_wood");
      for (let k = 0; k < 6; k++) L.box(ta - 0.8 + k * 0.28, ta - 0.65 + k * 0.28, 0.9, 1.05 + R() * 0.15, td - 0.2, td - 0.05, k % 2 ? "glass" : "pot", R());
      L.box(ta + 0.4, ta + 0.7, 0.9, 1.05, td + 0.05, td + 0.3, "stone");
      shelves(L, L.len - 0.45, L.len, 1.2, L.deep - 0.4, 2.4, ["pot", "glass", "pot", "i_cloth"]);
      for (let a = 1.5; a < L.len - 0.8; a += 0.5) for (let d = 1.0; d < L.deep - 0.5; d += 1.3) if (R() < 0.5) { L.box(a - 0.005, a + 0.005, r.ceil - 0.9, r.ceil - 0.3, d - 0.005, d + 0.005, "rope"); L.box(a - 0.1, a + 0.1, r.ceil - 1.25, r.ceil - 0.9, d - 0.08, d + 0.08, "leaf", R()); }
      lampAt(L, ta, td, r.ceil - 1.4); lampAt(L, 0.8, L.deep / 2, r.ceil - 1.6);
      B.spots.push(["keeper", r.name, ...L.at(ta, td + 0.8)]);
    } else if (r.name === "The smith") B.spots.push(["keeper", r.name, ...L.at(L.len / 2 + 1.3, L.deep - 4.0)]);
    else if (r.name === "The inn") { lampAt(L, L.len / 2, L.deep / 2, r.ceil - 1.4); B.spots.push(["keeper", r.name, ...L.at(L.len - 1.9, 3.0)]); }
    else if (r.name === "The Hall") B.spots.push(["keeper", r.name, ...L.at(L.len / 2, L.deep - 3)]);
  }
  grandLights(B);
}

// The diorama's rooms (B.rooms: the inn, the smithy, the Hall) laid out
// inside their walls as the diorama drew them (its dollhouse walls 0.7 to
// 1.2 m thick): set to this house's hollow, so nothing sits in a wall.
function fitRooms(B) {
  const T = { smith: ["The smith", 0.7], inn: ["The inn", 0.85], hall: ["The Hall", 1.2] };
  for (const r of B.rooms) {
    const t = T[r.kind], i = t && (B.interiors || []).find((q) => q.name === t[0]);
    if (i) Object.assign(r, { x0: i.x0 - t[1], x1: i.x1 + t[1], z0: i.z0 - t[1], z1: i.z1 + t[1] });
  }
}

// (Ed 2026-12-18: the Tower, "a venerated and ancient center of the
// kingdom", should be "a lot more brilliantly lit at the base... large
// torches, grand arrangements of lights... a crown jewel", and its floor
// grandly lit; the murk kept for the floors above) Fire bowls up the Tower
// Road and at the stair's foot, beacons in the gate towers' belvederes and
// along the gate, cressets on the portal's jambs, lamps along its lintel,
// and fire bowls round the gate court inside. Lights of kind 4 (the game's
// `brazier-*`: wide pools, day and night). Diorama coordinates (TZ: the
// Tower's centre).
function grandLights(B) {
  const bowl = (x, y, z, k) => { // a fire bowl on a stem and plinth, k its size
    B.box(x - 0.75 * k, y, z - 0.75 * k, x + 0.75 * k, y + 0.9 * k, z + 0.75 * k, "stone");
    B.box(x - 0.85 * k, y + 0.9 * k, z - 0.85 * k, x + 0.85 * k, y + 1.05 * k, z + 0.85 * k, "trim");
    B.box(x - 0.2 * k, y + 1.05 * k, z - 0.2 * k, x + 0.2 * k, y + 2.2 * k, z + 0.2 * k, "iron");
    B.box(x - 0.55 * k, y + 2.2 * k, z - 0.55 * k, x + 0.55 * k, y + 2.4 * k, z + 0.55 * k, "iron");
    B.box(x - 1.0 * k, y + 2.4 * k, z - 1.0 * k, x + 1.0 * k, y + 2.85 * k, z + 1.0 * k, "iron");
    B.box(x - 0.8 * k, y + 2.85 * k, z - 0.8 * k, x + 0.8 * k, y + 2.95 * k, z + 0.8 * k, "lamp");
    B.lights.push([x, y + 3.5 * k, z, 4]);
  };
  const cresset = (x, y, z, out) => { // an iron fire basket on a bracket out from a wall face (out: +1 / -1 along z, or [ox, oz])
    const [ox, oz] = Array.isArray(out) ? out : [0, out], fx = x + ox * 0.9, fz = z + oz * 0.9;
    B.box(Math.min(x, fx) - 0.1, y - 0.1, Math.min(z, fz) - 0.1, Math.max(x, fx) + 0.1, y + 0.1, Math.max(z, fz) + 0.1, "iron");
    B.box(fx - 0.55, y, fz - 0.55, fx + 0.55, y + 0.55, fz + 0.55, "iron");
    B.box(fx - 0.45, y + 0.5, fz - 0.45, fx + 0.45, y + 0.62, fz + 0.45, "lamp");
    B.lights.push([fx, y + 1.3, fz, 4]);
  };
  // the Tower Road: a fire bowl each side between the colossi and obelisks, inside the kerbs' line
  for (const zg of [106, 102, 97, 92, 87, 82, 77.5]) for (const sx of [-1, 1]) bowl(sx * 7.0, 0, TZ_OLD + zg, 1); // (x 7: clear of the colossi's pedestals, 8 out)
  // the stair's foot: two great ones
  for (const sx of [-1, 1]) bowl(sx * 11.6, 0, TZ_OLD + 77.5, 1.6);
  // the gate towers' beacons (their belvederes, 62.8 m up) and fire baskets along the gate's top
  { const gz = TZ + Math.sqrt((72 + MOAT - 130) ** 2 - 20 * 20); // (the curtain wall's gate: keepTower's CW)
    for (const sx of [-1, 1]) bowl(sx * 20, 62.8, gz, 1.0); // (under the belvedere's roof, 67 m)
    for (const x of [-12, -4, 4, 12]) bowl(x, 53, gz, 0.8); }
  // the portal: cressets up both jambs' faces, lamps along the lintel's cornice
  { const zf = TZ + PORTAL, top = 8.4, face = zf + 2.6;
    for (const sx of [-1, 1]) for (const y of [top + 4.5, top + 13, top + 21.5]) cresset(sx * 10.5, y, face, 1);
    for (let x = -14; x <= 14.01; x += 4) { B.box(x - 0.3, top + 29 + 7.3, zf + 3.2, x + 0.3, top + 29 + 8.1, zf + 3.8, "lamp"); B.lights.push([x, top + 29 + 7.8, zf + 4.0]); } }
  // the gate court inside (floor 0, 8.4 m): cressets down the passage walls, fire bowls by the well
  { const y = 8.4;
    for (const sx of [-1, 1]) for (const zg of [2.5, 8.5, 14.5, 20.5]) cresset(sx * 7.5, y + 4, TZ + 39 * TK + zg, [-sx, 0]); // (down the passage through the plinth)
    for (const [x, zg] of [[-4.5, 26], [4.5, 26], [-4.5, 18]]) bowl(x, y, TZ + 39 * TK - 39 + zg, 0.9); // (not at [4.5, 18]: a house's wall)
    // and tall fire stands down the court's length, their fires high over the street
    for (const [x, zg] of [[-3.8, 10], [3.8, 10], [-3.5, 34], [3.5, 34]]) {
      const z = TZ + 39 * TK - 39 + zg; B.box(x - 0.6, y, z - 0.6, x + 0.6, y + 0.8, z + 0.6, "stone"); B.box(x - 0.16, y + 0.8, z - 0.16, x + 0.16, y + 5.4, z + 0.16, "iron");
      B.box(x - 0.7, y + 5.4, z - 0.7, x + 0.7, y + 5.8, z + 0.7, "iron"); B.box(x - 0.55, y + 5.8, z - 0.55, x + 0.55, y + 5.9, z + 0.55, "lamp"); B.lights.push([x, y + 6.4, z, 4]); } }
}
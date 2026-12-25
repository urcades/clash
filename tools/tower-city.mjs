#!/usr/bin/env node
// The root city in the Tower's plan (slice 1): game/models/tower-city.txt.
//
// The root city's diorama (project files tower/root-city, "The root city,
// diorama") builds the city at the Tower's foot as boxes: city.js, copied
// to tools/root-city/city.js with game guards. This turns its boxes into
// plan lines: metres to millimetres, the Tower's axis (the diorama's
// (0, -175)) to the plan's middle, its 60-odd paints to the plan's 23
// materials (tools/tower-plan.py declares them), and the few things a
// body needs that a picture doesn't:
//   - the street ground made solid down to the canal's bed (-4.2 m), and
//     the podium solid under floor 1's gate court,
//   - the canal and moat's quays (the diorama draws the diagonal sides as
//     triangles) as boxes, its water as a soft box, a climb up each of its
//     iron ladders,
//   - the gate passage through the south bank cleared, and a wicket door
//     cut through the portal's bronze doors,
//   - floor 1's way up: a stair tower by the gate court (inside the
//     Tower, B.climbs) up through a hole in the deck of floor 2.
// The first span's frame (the diorama's annular sectors) comes as boxes on a
// 1 m grid from city.js's game guards (tools/root-city/vendor.py). The drum
// above the first span, its floors and the ground round the city are
// tools/tower-plan.py's. The server runs the two files together.
//
// Run: node tools/tower-city.mjs > game/models/tower-city.txt
// (then python3 tools/tower-plan.py > game/models/tower.txt if its
// materials changed)
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
globalThis.window = globalThis;
createRequire(import.meta.url)(path.join(here, "root-city", "city.js"));
const City = globalThis.City;

const TZ = -175; // the Tower's axis in the diorama (z; -130 until the Tower was widened to 164 m, 2026-12-20)
const MOAT = 175; // the moat's apothem (city.js's MOAT)
const PORTAL = 99.5; // the portal's face from the axis (city.js's PORTAL)
const EDGE = 480; // the city's ground ends here (m from the axis, square)
const BED = -4.2; // the canal's bed: the street ground is solid down to it
const WATER_Y = City.WATER_Y;
const BLOCK = 48000; // the largest block (mm): a face's uv is 16 bits of mm

// the diorama's paints to the plan's materials (tools/tower-plan.py's)
const MAT = {
  setts: "setts", flags: "flags", kerb: "trim", trim: "trim", frame: "trim", plinth: "trim",
  quay: "stone", bridge: "stone", aqstone: "stone", stone: "stone", i_wall: "stone",
  keep: "stone", keep2: "bands", keepB: "brick", tower: "tower",
  wall: "bands", wall2: "brick", brick: "brick", bands: "bands", bandsB: "bands", far: "plaster",
  marble: "marble", i_plaster: "marble", mosaic: "trim",
  roofA: "roof", roofB: "roof", farroof: "roof", pot: "roof",
  copperA: "copper", copperB: "copper", bronze: "copper",
  timber: "timber", door: "timber", shutter: "timber", boat: "timber", shore: "timber", trunk: "timber",
  board: "timber", board2: "timber", i_wood: "timber", i_floor: "timber",
  glass: "glass", iron: "iron", i_metal: "iron", rope: "iron", dark: "dark", grime: "dark",
  gold: "gold", lamp: "lamp", i_fire: "lamp",
  leaf: "leaf", flower: "leaf", flower2: "leaf",
  cloth: "cloth", cloth2: "cloth", robe: "cloth", robe2: "cloth", i_cloth: "cloth", fascia: "cloth", fascia2: "cloth",
  stream: "water", skin: null, hair: null, ground: "setts",
  nightlit: "lit", // (the far city: tools/root-city/skyline.js) lit by night, whatever the draw
};

const city = City.build("antique", { game: true });
const B = city.B;
const out = [];
const counts = {};
const mm = (v) => Math.round(v * 1000);

// boxes in the diorama's metres, its z; carves remove a volume from them
const boxes = [];
function litWindow(x, y, z) {
  const v = Math.sin(Math.floor(x / 1.5) * 12.9898 + Math.floor(y / 2.2) * 78.233 + Math.floor(z / 1.5) * 37.719) * 43758.5453;
  return v - Math.floor(v) < 0.4;
}
for (let i = 0; i < B.b.length; i += 8) {
  const name = city.NAMES[B.b[i + 6]], mat = MAT[name];
  if (mat === undefined) throw new Error(`no plan material for the diorama's ${name}`);
  if (mat === null) continue;
  const b = { x0: B.b[i], y0: B.b[i + 1], z0: B.b[i + 2], x1: B.b[i + 3], y1: B.b[i + 4], z1: B.b[i + 5], mat, src: name, i: i / 8 };
  // the street ground: solid down to the canal's bed
  if ((mat === "setts" || mat === "flags") && Math.abs(b.y1) < 1e-6 && Math.abs(b.y0 + 0.2) < 1e-6) b.y0 = BED;
  // (the hub at night) about two windows in five lit from within: whole
  // windows, by the 1.5 m cell their middle is in
  if (mat === "glass" && litWindow((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2)) b.mat = "lit";
  boxes.push(b);
}

// ---- the moat's quays and kerbs (the diorama's triangles), as boxes
const TAN8 = Math.tan(Math.PI / 8), CANAL = 8;
function obox(cx, cz, ang, hl, hw, y0, y1, mat) {
  const ux = Math.cos(ang), uz = Math.sin(ang);
  if (Math.abs(ux) < 1e-6 || Math.abs(uz) < 1e-6) {
    const ax = Math.abs(ux) > 0.5 ? hl : hw, az = Math.abs(ux) > 0.5 ? hw : hl;
    boxes.push({ x0: cx - ax, y0, z0: cz - az, x1: cx + ax, y1, z1: cz + az, mat });
    return;
  }
  // a diagonal one: rows 1 m along z, each the x span of the rotated box
  const nx = -uz, nz = ux, pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [cx + ux * a * hl + nx * b * hw, cz + uz * a * hl + nz * b * hw]);
  scan(pts, 1.0, (x0, x1, z0, z1) => boxes.push({ x0, y0, z0, x1, y1, z1, mat }));
}
// a convex polygon's rows: each `step` along z, the x span at the row's middle
// (widened to cover the row), rows of the same span merged
function scan(pts, step, emit) {
  const zs = pts.map((p) => p[1]), zlo = Math.min(...zs), zhi = Math.max(...zs);
  let run = null;
  for (let z = Math.floor(zlo / step) * step; z < zhi; z += step) {
    const xs = [];
    for (const zz of [Math.max(z, zlo), Math.min(z + step, zhi)])
      for (let i = 0; i < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
        if ((az - zz) * (bz - zz) <= 0 && az !== bz) xs.push(ax + (bx - ax) * (zz - az) / (bz - az));
        else if (az === zz) xs.push(ax);
      }
    if (xs.length < 2) continue;
    const x0 = Math.round(Math.min(...xs) * 10) / 10, x1 = Math.round(Math.max(...xs) * 10) / 10;
    if (run && run.x0 === x0 && run.x1 === x1 && Math.abs(run.z1 - z) < 1e-6) run.z1 = z + step;
    else { if (run) emit(run.x0, run.x1, run.z0, run.z1); run = { x0, x1, z0: z, z1: z + step }; }
  }
  if (run) emit(run.x0, run.x1, run.z0, run.z1);
}
for (let k = 0; k < 8; k++) {
  const al = Math.PI / 2 + k * Math.PI / 4, ang = al + Math.PI / 2, cs = Math.cos(al), sn = Math.sin(al);
  const at = (a) => [cs * a, TZ + sn * a];
  for (const [a0, a1] of [[CANAL, CANAL + 0.9], [-CANAL - 0.9, -CANAL]]) { const [x, z] = at(MOAT + (a0 + a1) / 2); obox(x, z, ang, (MOAT + a1) * TAN8 + 0.6, 0.45, BED, -0.2, "stone"); }
  for (const [a0, a1] of [[CANAL - 0.12, CANAL + 1.0], [-CANAL - 1.0, -CANAL + 0.12]]) { const [x, z] = at(MOAT + (a0 + a1) / 2); obox(x, z, ang, (MOAT + a1) * TAN8 + 0.6, (a1 - a0) / 2, -0.2, 0.2, "trim"); }
}

// the podium's middle inside the keep, under floor 1's gate court (the
// diorama leaves its rows open there, out of sight under the stone stair)
boxes.push({ x0: -8, y0: 0, z0: TZ - 0.5, x1: 8, y1: 8.4, z1: TZ + 69, mat: "stone" });

// ---- carves: volumes a body must pass through
function carve(v, keep = () => false) {
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i];
    if (keep(b) || b.x1 <= v.x0 || b.x0 >= v.x1 || b.y1 <= v.y0 || b.y0 >= v.y1 || b.z1 <= v.z0 || b.z0 >= v.z1) continue;
    boxes.splice(i, 1);
    // what's left of it round the volume: below, above, then the four sides
    const rest = [];
    if (b.y0 < v.y0) rest.push({ ...b, y1: v.y0 });
    if (b.y1 > v.y1) rest.push({ ...b, y0: v.y1 });
    const y0 = Math.max(b.y0, v.y0), y1 = Math.min(b.y1, v.y1);
    if (b.x0 < v.x0) rest.push({ ...b, y0, y1, x1: v.x0 });
    if (b.x1 > v.x1) rest.push({ ...b, y0, y1, x0: v.x1 });
    const x0 = Math.max(b.x0, v.x0), x1 = Math.min(b.x1, v.x1);
    if (b.z0 < v.z0) rest.push({ ...b, y0, y1, x0, x1, z1: v.z0 });
    if (b.z1 > v.z1) rest.push({ ...b, y0, y1, x0, x1, z0: v.z1 });
    boxes.push(...rest);
  }
}
// the gate passage through the south bank's gate (city.js's game-gate.js
// leaves its arch open; this clears what the diorama let stand in it). It
// stops at the bridge's south end (z -10.4): run on to the quay, it cut a
// pit out of the bridge's last 2.4 m.
carve({ x0: -2.3, x1: 2.3, y0: 0.2, y1: 5.4, z0: -24, z1: -10.4 });
// the quay's arcade through the gate's piers (game-gate.js): the bridge's
// end (its parapets and the braziers on its corners) reached into them
const ARCADE = { y0: 0.2, y1: 4.2, z0: -12.4, z1: -9.8 }, inArcade = (x, y, z) => Math.abs(x) > 3 && Math.abs(x) < 5 && y > ARCADE.y0 && y < ARCADE.y1 && z > ARCADE.z0 && z < ARCADE.z1;
for (const sx of [-1, 1]) carve({ x0: sx > 0 ? 3 : -5, x1: sx > 0 ? 5 : -3, ...ARCADE }, (b) => !["bridge", "flags", "setts", "trim", "iron", "lamp"].includes(b.src));
// (the hub's interiors) a service's room cleared of the neighbours the
// diorama let overlap it (a canal-row house's body and shopfront through
// the outfitter): all but its own walls, beams and furnishings (B.kept)
const kept = (b) => b.i !== undefined && (B.kept || []).some(([a, z]) => b.i >= a && b.i < z);
for (const r of B.interiors || []) carve({ x0: r.x0 + 0.01, x1: r.x1 - 0.01, y0: 0.15, y1: r.ceil - 0.01, z0: r.z0 + 0.01, z1: r.z1 - 0.01 }, kept);
// (the Tower's world, 2026-12-19) the Pit's basin in the south quarter
// (tools/tower-pit.py, x -64 to 64 m, z -336 to -208 m in the plan): the
// houses and the paving carved out of it, down to the canal's bed
const PIT = { x0: -64, x1: 64, y0: BED - 0.1, y1: 400, z0: -336 + TZ, z1: -208 + TZ };
const inPit = (x, z) => x > PIT.x0 && x < PIT.x1 && z > PIT.z0 && z < PIT.z1;
carve(PIT);
// (2026-12-20) the Shooting Gallery's burnt-out block in the Rag Warren
// (tools/tower-gallery.py, x -250 to -114 m, z -306 to -194 m): the houses
// carved out of it down to the street, the street kept
const GALLERY = { x0: -250, x1: -114, y0: 0, y1: 400, z0: -306 + TZ, z1: -194 + TZ };
const inGallery = (x, z) => x > GALLERY.x0 && x < GALLERY.x1 && z > GALLERY.z0 && z < GALLERY.z1;
carve(GALLERY);
// (2026-12-23: the inn "expanded in size by 2 or 3 times", "2 or 3
// distinct floors") the inn on Hall Square is its own model now
// (tools/tower-inn.py): the old one and what stood under the aqueduct
// behind it carved out, the street's ground and the aqueduct kept but for
// the hearth cut in its pier. Its eaves' and front's reach beyond the walls
// is cleared above the paving.
const INN = [
  { x0: -38.35, x1: -16.5, y0: 0, y1: 60, z0: 196.2, z1: 207.8 }, // the range along the quay
  { x0: -38.35, x1: -27.5, y0: 0, y1: 60, z0: 207.8, z1: 214.35 }, // the range behind the buyer
  { x0: -38.8, x1: -14.6, y0: 0.17, y1: 60, z0: 195.3, z1: 207.8 },
  { x0: -38.8, x1: -27.5, y0: 0.17, y1: 60, z0: 207.8, z1: 214.8 },
].map((v) => ({ ...v, z0: v.z0 + TZ, z1: v.z1 + TZ }));
const inInn = (x, z) => INN.some((v) => x > v.x0 && x < v.x1 && z > v.z0 && z < v.z1);
for (const v of INN) carve(v, (b) => b.src === "aqstone");
carve({ x0: -35.6, x1: -33.7, y0: 0, y1: 1.9, z0: 204.55 + TZ, z1: 206.45 + TZ }, (b) => b.src !== "aqstone");
// (2026-12-24) the shops that are their own models now: each its service's
// name in the diorama and the volumes cleared for it (game metres); what the
// diorama put in its room (keeper, browser, lamps) goes with it
const HOUSES = [
  { service: "The healer", clear: [ // tools/tower-healer.py: its house and the next, behind the gate house's wall and up to the brick one's
    { x0: 5, x1: 21, y0: 0, y1: 60, z0: 152.1, z1: 166.1 },
    { x0: 5, x1: 21, y0: 0.17, y1: 60, z0: 166.1, z1: 167.8 }, // (its front, sign and balcony over the quay)
    { x0: 5, x1: 21, y0: 4.6, y1: 60, z0: 151.3, z1: 152.1 },
  ] },
  // the house over the quay, and its forge hall on the open ground behind (tools/tower-smithy.py);
  // the last: the hall's cellar, dug through the setts
  { service: "The smith", clear: [{ x0: 31.6, x1: 38.6, y0: 0, y1: 60, z0: 196.2, z1: 208.25 }, { x0: 29.4, x1: 38.6, y0: 0, y1: 60, z0: 208.2, z1: 220 }, { x0: 31.4, x1: 38.62, y0: 0.17, y1: 60, z0: 195, z1: 196.2 }, { x0: 29.6, x1: 38.0, y0: -3.4, y1: 0, z0: 210.3, z1: 219.6 }] },
  // the outfitter's (tools/tower-outfitter.py): the corner on the quay, its
  // back range, and the frontage's old awnings and planters over the paving
  {
    service: "The outfitter",
    clear: [
      { x0: 16.5, x1: 31.6, y0: 0, y1: 40, z0: 196.2, z1: 203.2 },
      { x0: 23.6, x1: 31.6, y0: 0, y1: 40, z0: 203.2, z1: 208.25 },
      { x0: 14.7, x1: 16.5, y0: 0.17, y1: 18, z0: 195.0, z1: 203.2 },
      { x0: 14.7, x1: 31.4, y0: 0.17, y1: 18, z0: 194.6, z1: 196.2 },
    ],
  },
  // the buyer's (tools/tower-buyer.py): its house and the narrow one beside
  // it, the stalls and awnings on the square before them, the yard behind
  {
    service: "The buyer",
    clear: [
      { x0: -27.5, x1: -16.5, y0: 0, y1: 60, z0: 207.8, z1: 222.05 },
      { x0: -16.5, x1: -14.6, y0: 0.17, y1: 60, z0: 207.8, z1: 222.05 },
      { x0: -27.5, x1: -14.6, y0: 4.6, y1: 60, z0: 222.05, z1: 223 },
      { x0: -33.7, x1: -27.5, y0: 0.17, y1: 60, z0: 214.8, z1: 222.05 },
    ],
  },
  { service: "The crews", clear: [{ x0: -165.8, x1: -155.65, y0: -3.4, y1: 0, z0: -226.6, z1: -215.15 }] }, // the cellar of their house at the Shooting Gallery (tools/tower-gallery-house.py), dug through the setts
];
// the Hall (tools/tower-hall.py): inside its outer walls, floor to roof; the
// ground floor's front wall; the vault, and the stair to it. Its front, its
// loggia and its roof stay: only the upstairs windows' panes go, for its own
{
  const X = 15.28, wins = [14.437, 10.312, 6.187, 2.062].flatMap((c) => [-c, c]);
  HOUSES.push({ service: "The Hall", clear: [
    { x0: -X, x1: X, y0: 0, y1: 14.4, z0: 229.1, z1: 245.8 },
    { x0: -X, x1: X, y0: 0.041, y1: 6.9, z0: 228.9, z1: 229.1 },
    { x0: -3.4, x1: -0.8, y0: 0.041, y1: 3.4, z0: 228.4, z1: 229.1 }, // (a stall that stood before the In door)
    { x0: -X, x1: X, y0: 7.2, y1: 14.4, z0: 226.2, z1: 229.1 },
    { x0: -9.1, x1: 11.9, y0: -3.9, y1: 0, z0: 234.4, z1: 245.9 },
    { x0: 11.6, x1: X, y0: -3.9, y1: 0, z0: 239.3, z1: 245.9 },
    ...wins.flatMap((c) => [[0.8, 8.3, 10.5], [0.74, 10.5, 10.8], [0.6, 10.8, 11.05], [0.4, 11.05, 11.28]].map(([w, y0, y1]) => ({ x0: Math.max(-X, c - w), x1: Math.min(X, c + w), y0, y1, z0: 225.6, z1: 226.2 }))),
  ] });
}
const ownHouse = (name) => HOUSES.some((h) => h.service === name);
const inHouse = (x, z) => HOUSES.some((h) => h.clear.some((v) => x > v.x0 && x < v.x1 && z - TZ > v.z0 && z - TZ < v.z1));
for (const h of HOUSES) for (const v of h.clear) carve({ ...v, z0: v.z0 + TZ, z1: v.z1 + TZ });
// (2026-12-24: the inn's cellar, tools/tower-inn.py) the ground under the
// inn dug out to 3 m: a stair, a front cellar, the crews' night room under
// the taproom, and the drain they come in by, which stops short of the
// canal's wall. The setts over it are its ceiling.
for (const [x0, x1, y1, z0, z1] of [
  [-32.4, -31.05, 0, 209.2, 212.5], [-32.4, -30.9, -0.35, 212.5, 213.6], [-30.9, -28, -0.35, 208, 213.6],
  [-30.2, -28.9, -0.35, 207.3, 208], [-33.2, -19, -0.35, 197.6, 207.3], [-24.6, -23, -0.75, 195.1, 197.6], [-23, -17.6, -0.75, 195.1, 196.5],
]) carve({ x0, x1, y0: -3, y1, z0: z0 + TZ, z1: z1 + TZ });
// (tools/tower-words.py) Ontobie, the sunk road: a stair in the quay, a
// passage on the canal's bed (its walls and roof stand in the water), a room
// under the houses across it, and a stair up into the yard behind them
for (const [x0, x1, y1, z0, z1] of [
  [-11.32, -6.2, 0.3, 184.5, 186.0], [-16.98, -11.32, -0.01, 184.5, 186.0], // the stair, in the open and under the quay
  [-17.13, -15.13, -1.85, 166.99, 184.5], [-16.98, -15.28, -2.0, 161, 167], [-16.98, -15.28, -1.0, 161, 163.3], // the passage
  [-21.5, -14.1, -0.65, 153.3, 161.1], [-16.85, -15.4, -1.1, 149.6, 153.3], // the room, its way out
  [-22.35, -15.4, 0.1, 149.6, 151.1], // the stair to the yard
]) carve({ x0, x1, y0: BED, y1, z0: z0 + TZ, z1: z1 + TZ });
// the wicket door in the portal's bronze doors (zf = TZ + PORTAL)
{ const zf = TZ + PORTAL, top = 8.4; carve({ x0: 1.6, x1: 3.0, y0: top, y1: top + 3.2, z0: zf - 0.8, z1: zf + 0.3 }); }

// ---- (Ed, 2026-12-20: "another large Gate opposite of the current/primary
// gate, and an internal floor-level building layout that allows me to
// literally pass through the tower in a straight line and beeline over to
// the pit") the South Gate and the way through, the north side's mirrored.
// In game metres (z north; g(z) is the diorama's z): an avenue through
// floor 1 along the axis from the gate court's well south, x +-7.5, piers
// along both sides; the South Gate's passage through the keep's wall,
// walled and roofed as the gate court's; the gate's monoliths, open (no
// doors); a stair down the podium's south face; a road south over the moat
// on a bridge and through the south quarter's houses to the Pit's north
// rim (z -208), fire bowls along it.
{
  const g = (z) => z + TZ, top = 8.4, AV = 7.5;
  const RI = 78, PORTAL = 99.5, EDGE_TOP = 104, STAIR_END = EDGE_TOP + 42 * 0.45; // (city.js: 39, 48 + 3.5 and the plinth's top edge, doubled)
  const MOAT_N = -166, MOAT_S = -185, RIM = -209;
  // the avenue: everything over floor 1's ground cleared, but the well
  const well = (b) => Math.hypot((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2 - g(RI - 17)) < 3.2 && b.y0 < 13;
  carve({ x0: -AV, x1: AV, y0: top + 0.05, y1: 90, z0: g(-RI + 0.5), z1: g(RI - 0.5) }, well);
  // the gate passage through the keep's wall and what stood before it on the podium
  carve({ x0: -AV - 0.7, x1: AV + 0.7, y0: top + 0.05, y1: top + 29, z0: g(-EDGE_TOP), z1: g(-RI + 0.5) });
  // the podium's edge and whatever stood in the stair's way and the road's, to the moat
  carve({ x0: -8, x1: 8, y0: 0.05, y1: 60, z0: g(-STAIR_END - 0.5), z1: g(-EDGE_TOP) });
  carve({ x0: -6.5, x1: 6.5, y0: 0.05, y1: 60, z0: g(MOAT_N), z1: g(-STAIR_END - 0.5) });
  // south of the moat, the street cut through the south quarter to the Pit
  carve({ x0: -6, x1: 6, y0: 0.05, y1: 60, z0: g(RIM), z1: g(MOAT_S) });
  const add = (x0, y0, z0, x1, y1, z1, mat) => boxes.push({ x0, y0, z0: g(z0), x1, y1, z1: g(z1), mat });
  // the avenue's floor and its piers, a lintel band along their tops
  add(-AV, top, -RI + 0.5, AV, top + 0.05, RI - 20.5, "flags");
  for (const sx of [-1, 1]) {
    for (let z = -RI + 4; z <= RI - 22; z += 4) add(sx * AV - 0.5, top, z - 0.5, sx * AV + 0.5, top + 9, z + 0.5, "marble");
    add(sx * AV - 0.6, top + 9, -RI + 3.4, sx * AV + 0.6, top + 9.8, RI - 21.4, "trim");
  }
  // the South Gate's passage: flags, side walls, roof (as the gate court's)
  add(-AV, top, -PORTAL - 0.5, AV, top + 0.05, -RI + 0.5, "flags");
  for (const sx of [-1, 1]) add(sx > 0 ? AV : -8.2, top, -PORTAL + 1.5, sx > 0 ? 8.2 : -AV, top + 29, -RI + 0.5, "stone");
  add(-8.2, top + 29, -PORTAL + 1.5, 8.2, top + 31, -RI + 0.5, "stone");
  // the gate's monoliths and lintel (the portal's, mirrored), open
  const zf = -PORTAL, DW = 8, DH = 29;
  for (const sx of [-1, 1]) { add(sx > 0 ? DW : -DW - 5, top, zf - 2.6, sx > 0 ? DW + 5 : -DW, top + DH, zf + 3.5, "stone"); add(sx > 0 ? DW : -DW - 5.6, top, zf - 3.2, sx > 0 ? DW + 5.6 : -DW, top + 1.2, zf + 3.5, "stone"); }
  add(-DW - 7.5, top + DH, zf - 3.0, DW + 7.5, top + DH + 6.5, zf + 3.8, "stone");
  add(-DW - 8.2, top + DH + 6.5, zf - 3.4, DW + 8.2, top + DH + 7.3, zf + 4.0, "trim");
  for (let k = 0; k < 6; k++) { const hw = DW + 6 - k * 2.6; add(-hw, top + DH + 7.3 + k * 0.9, zf - 2.2, hw, top + DH + 8.2 + k * 0.9, zf + 3.6, "stone"); }
  add(-5, top + DH + 1.2, zf - 3.15, 5, top + DH + 5.2, zf - 3.0, "gold");
  // the podium's floor out to its edge, then the stair down: 42 steps of 200 mm on 450
  add(-8, 0, -EDGE_TOP, 8, top, -PORTAL - 0.5, "stone");
  for (let k = 0; k < 42; k++) add(-8, 0, -EDGE_TOP - (k + 1) * 0.45, 8, top - k * 0.2, -EDGE_TOP - k * 0.45, "stone");
  for (const sx of [-1, 1]) for (let k = 0; k < 42; k += 6) { const z = -EDGE_TOP - k * 0.45; add(sx > 0 ? 8 : -9.6, 0, z - 2.7, sx > 0 ? 9.6 : -8, top - k * 0.2 + 1.0, z, "stone"); }
  // the road to the moat, kerbed
  add(-6, 0, MOAT_N, 6, 0.05, -STAIR_END, "flags");
  for (const sx of [-1, 1]) add(sx > 0 ? 6 : -6.5, 0, MOAT_N, sx > 0 ? 6.5 : -6, 0.3, -STAIR_END, "trim");
  // the bridge over the moat: a deck from quay to quay, parapets
  add(-4, -0.6, MOAT_S - 1, 4, 0.05, MOAT_N + 1, "stone");
  for (const sx of [-1, 1]) add(sx > 0 ? 3.6 : -4, 0.05, MOAT_S - 1, sx > 0 ? 4 : -3.6, 1.1, MOAT_N + 1, "stone");
  // the street on to the Pit
  add(-6, 0, RIM, 6, 0.05, MOAT_S - 1, "setts");
  // fire bowls: along the avenue, in the gate, down the road and the street
  for (const [x, z] of [[-6, 40], [6, 40], [-6, 0], [6, 0], [-6, -40], [6, -40], [-6, -90], [6, -90], [-5.2, -145], [5.2, -145], [-5.2, -198], [5.2, -198]]) {
    const y = z > -PORTAL ? top : 0; // (on floor 1 and in the gate, else the street)
    add(x - 0.5, y, z - 0.5, x + 0.5, y + 1.1, z + 0.5, "iron");
    B.lights.push([x, y + 1.2, g(z), 4]);
  }
}

// ---- water: the canal round the Tower and the fountains' streams (soft)
for (const w of B.water) {
  if (w.quad) scan(w.quad, 1.0, (x0, x1, z0, z1) => boxes.push({ x0, y0: BED, z0, x1, y1: w.y, z1, mat: "water" }));
  else if (w.round) { // a fountain's pool: a disc, its surface a thin soft slab
    const pts = []; for (let i = 0; i < 24; i++) pts.push([w.cx + Math.cos(i / 24 * 2 * Math.PI) * w.r, w.cz + Math.sin(i / 24 * 2 * Math.PI) * w.r]);
    scan(pts, 0.5, (x0, x1, z0, z1) => boxes.push({ x0, y0: w.y - 0.3, z0, x1, y1: w.y, z1, mat: "water" }));
  } else boxes.push({ x0: w.x0, y0: BED, z0: w.z0, x1: w.x1, y1: w.y, z1: w.z1, mat: "water" });
}
// the quays' iron ladders (city.js: x -27 and 37, three metres along, both
// quays): a climb up each, from the bed to the street
const climbs = [];
for (const sz of [1, -1]) for (const x of [-27, 37]) {
  const lx = x + sz * 3, z0 = sz * CANAL;
  climbs.push([`ladder-quay-${climbs.length}`, lx - 0.1, BED, Math.min(z0, z0 - sz * 0.7), lx + 0.64, 0.8, Math.max(z0, z0 - sz * 0.7)]);
}

// ---- floor 1's way up: a stair tower in its hole in the deck of floor 2
// (7 m square, by the wall), round a solid core, 250 mm a step
const RISE = 0.25, TREAD = 0.3, FLIGHT = 1.4;
for (const [cx, cz, y0, y1] of (B.climbs || []).filter((c) => c[2] < 10)) {
  const h = 3.5, core = h - FLIGHT;
  boxes.push({ x0: cx - core, y0, z0: cz - core, x1: cx + core, y1: y1 - 1.6, z1: cz + core, mat: "timber" });
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) boxes.push({ x0: cx + dx * h - (dx > 0 ? 0.3 : 0), y0, z0: cz + dz * h - (dz > 0 ? 0.3 : 0), x1: cx + dx * h + (dx < 0 ? 0.3 : 0), y1: y1 + 1.2, z1: cz + dz * h + (dz < 0 ? 0.3 : 0), mat: "timber" });
  // round the core: along a side, then its corner landing, four sides a turn,
  // starting on the side that faces the Tower's axis (the lanes)
  const per = Math.floor((2 * core) / TREAD), ax = -cx, az = TZ - cz;
  const s0 = [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([nx, nz], i) => [nx * ax + nz * az, i]).sort((p, q) => q[0] - p[0])[0][1];
  let y = y0, side = 0;
  while (y + RISE <= y1 + 1e-6) {
    const s = (side + s0) % 4;
    // the side's steps run from one corner square to the next (counter-clockwise)
    for (let i = 0; i <= per && y + RISE <= y1 + 1e-6; i++) {
      y += RISE;
      const corner = i === per, t = corner ? 0 : -core + i * TREAD, u = corner ? h - FLIGHT / 2 : t + TREAD / 2;
      // a point on the ring: side 0 runs +x along the south (-z) side, 1 +z on the east, 2 -x on the north, 3 -z on the west
      const [px, pz, wx, wz] = [[u, -h + FLIGHT / 2, corner ? FLIGHT : TREAD, FLIGHT], [h - FLIGHT / 2, u, FLIGHT, corner ? FLIGHT : TREAD], [-u, h - FLIGHT / 2, corner ? FLIGHT : TREAD, FLIGHT], [-h + FLIGHT / 2, -u, FLIGHT, corner ? FLIGHT : TREAD]][s];
      boxes.push({ x0: cx + px - wx / 2, y0: y - 0.4, z0: cz + pz - wz / 2, x1: cx + px + wx / 2, y1: y, z1: cz + pz + wz / 2, mat: "timber" });
    }
    side++;
  }
}

// ---- out: the plan's lines, metres to mm, the axis to the middle
const lines = [];
for (const b of boxes) {
  const x0 = Math.max(-EDGE, b.x0), x1 = Math.min(EDGE, b.x1), z0 = Math.max(-EDGE, b.z0 - TZ), z1 = Math.min(EDGE, b.z1 - TZ);
  const v = [mm(x0), mm(b.y0), mm(z0), mm(x1), mm(b.y1), mm(z1)];
  if (v[3] - v[0] < 1 || v[4] - v[1] < 1 || v[5] - v[2] < 1) continue;
  const bs = [0, 1, 2].map((k) => Math.min(v[k + 3] - v[k], BLOCK));
  counts[b.mat] = (counts[b.mat] || 0) + 1;
  // (the ground under the city is held at the canal's bed: nothing stands in it)
  lines.push(`box c ${b.mat} ${v.join(" ")} ${bs.join(" ")} 0 0`);
}
out.push(`# The root city at the Tower's foot (slice 1), written by
# tools/tower-city.mjs from tools/root-city/city.js (the root city's diorama,
# "antique", game mode): the Canal Quarter, the moat round the Tower, the
# Tower Road and the portal, the keep's curtain wall and towers, the first
# span's plinth, frame and decks with their gardens, floor 1 inside, and the
# far city round it. Don't edit by hand: run it again.
# Its materials are tower.txt's (tools/tower-plan.py). ${lines.length} boxes.
`);
for (const l of lines) out.push(l);
// (the hub at night) the diorama's lamps as the place's lights: lanterns,
// sconces and lamp posts lit at dusk (FireLight's lamp-*); hearths, the
// forge and the lamps indoors burning day and night (candle-*: small, warm);
// the Tower precinct's fire bowls and beacons (brazier-*: wide, day and night)
let lamps = 0;
for (const [x, y, z, kind] of B.lights) {
  if (Math.abs(x) > EDGE || Math.abs(z - TZ) > EDGE || inArcade(x, y, z) || inPit(x, z) || inGallery(x, z) || inInn(x, z) || inHouse(x, z)) continue;
  // (Ed 2026-12-18: "a gradient of grandiosity to decrepit presentation as
  // the tower is scaled") past floor 1 (y > 150 m) a lamp is a guttering
  // candle's light: dim, short, the murk kept
  const lit = kind === 4 ? "brazier" : kind === 2 || kind === 3 || y > 150 ? "candle" : "lamp";
  out.push(`anchor ${lit}-${lamps++} ${mm(x)} ${mm(y)} ${mm(z - TZ)} 0`);
}
// (the townsfolk, game/client/town.js) where each shopkeeper stands,
// facing the door (`keeper-<shop>`); where a customer stands at each
// service, facing in (`browse-<n>`); and the walks the passers-by loop
// (`walk-<route>-<n>`, in order; each walked out and back)
const slug = (name) => name.replace(/^The /, "").replace(/[^A-Za-z]+/g, "-").toLowerCase();
const yawOf = (dx, dz) => Math.round(Math.atan2(-dx, -dz) * 1000); // facing [dx, dz] (yaw 0 faces -z)
for (const [kind, name, x, z] of B.spots || []) {
  if (name === "The inn" || ownHouse(name)) continue; // (their own files')
  const r = (B.interiors || []).find((q) => q.name === name);
  out.push(`anchor ${kind}-${slug(name)} ${mm(x)} 150 ${mm(z - TZ)} ${r ? yawOf(r.out[0], r.out[1]) : 0}`);
}
let browse = 0;
for (const r of B.interiors || []) {
  if (r.name === "The inn" || ownHouse(r.name)) continue;
  const alongX = r.out[1] !== 0, len = alongX ? r.x1 - r.x0 : r.z1 - r.z0;
  for (const f of [0.5]) {
    // inside, a step in from the door side, at the counter's front
    const a = (alongX ? r.x0 : r.z0) + f * len, d = 1.4;
    const x = alongX ? a : r.out[0] < 0 ? r.x0 + d : r.x1 - d, z = alongX ? (r.out[1] < 0 ? r.z0 + d : r.z1 - d) : a;
    out.push(`anchor browse-${browse++} ${mm(x)} 150 ${mm(z - TZ)} ${yawOf(-r.out[0], -r.out[1])}`);
  }
}
const WALKS = {
  // round Hall Square's fountain, along its shopfronts
  square: [[-11, 154], [11, 154], [12, 161], [11, 170.1], [-11, 170.1], [-12, 161], [-11, 154]],
  // Lantern Quay, along the canal
  quay: [[-44, 146.5], [-20, 146.5], [0, 146.5], [20, 146.5], [44, 146.5]],
  // over the bridge, through the gate passage, up Tower Road
  road: [[1, 150], [1, 128], [1, 104], [1, 80]],
};
// (the Tower widened, 2026-12-20) these spots, read off the hub when the
// axis was 130 m south of the canal, move with the hub: HUB m further north
const HUB = MOAT - 130;
for (const [name, pts] of Object.entries(WALKS)) pts.forEach(([x, z], i) => out.push(`anchor walk-${name}-${i} ${mm(x)} 0 ${mm(z + HUB)} 0`));
// (the hub's shop, `shop-<place>`: on the smithy's own walls, tools/tower-smithy.py)
for (const c of climbs) out.push(`climb ${c[0]} ${mm(c[1])} ${mm(c[2])} ${mm(c[3] - TZ)} ${mm(c[4])} ${mm(c[5])} ${mm(c[6] - TZ)}`);
process.stdout.write(out.join("\n") + "\n");
process.stderr.write(`${lines.length} boxes; ${JSON.stringify(counts)}\n`);

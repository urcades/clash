import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

// (readout and bodies, slice 3: blood in the world) paint kept by block
// face, running, pooling, dripping, drying, washing, picking up, and the
// water's tint
load(["voxels.js", "blood.js", "paint.js", "dye.js"]);
const { Place, Paint, Blood, Dye } = window;

// the old room with a deck 2 m up (its top at 2.2 m) over [-1, 1] in x and z
const DECK = Place.FLAT_TEXT.replace("anchor player", "box deck wall -1000 2000 -1000 1000 2200 1000 2000 500 2000 0 0\nanchor player");
const b = Place.build(Place.parse(DECK));
Place.use(b);
const deck = Place.topAt(b, 0, 0, 3).block;
const TOP = 2, UNDER = 3, EAST = 0; // faces: +y, −y, +x

// Steps `s` for `seconds` (dt each); returns the drips taken.
function run(s, seconds, dt = 1 / 60, bodies = new Map()) {
  const drips = [];
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    Paint.step(s, dt, bodies);
    drips.push(...Paint.takeDrips(s));
  }
  return drips;
}
const onGround = (x, z) => { const t = Place.topAt(b, x, z, 0.5, 1); return { kind: "floor", block: t.block, point: [x, t.top, z] }; };

test("blood_under_the_deck_stays_on_the_ground", () => {
  const s = Paint.create();
  Paint.land(s, onGround(0.05, 0.05));
  assert.equal(Paint.topLevel(s, 0.05, 0.05, 0), 1);
  // the deck above the same place is clean (the old floor texture showed it there)
  assert.equal(Paint.topLevel(s, 0.05, 0.05, 2.2), 0);
  assert.equal(Paint.faceLevel(s, deck, TOP, 52, 52), 0);
  // and a drop on the deck paints the deck, not the ground under it
  Paint.land(s, { kind: "floor", block: deck, point: [0.5, 2.2, 0.5] });
  assert.equal(Paint.topLevel(s, 0.5, 0.5, 2.2), 1);
  assert.equal(Paint.topLevel(s, 0.5, 0.5, 0), 0);
  // drawn as tiles in the atlas, each with its own slot
  const t = Paint.takeTexels(s);
  assert.equal(t.tiles.length, 2);
  assert.notEqual(t.tiles[0].slot, t.tiles[1].slot);
});

test("a_full_pool_at_the_deck_edge_drips_off_it", () => {
  const s = Paint.create();
  const edge = { kind: "floor", block: deck, point: [0.99, 2.2, 0] };
  for (let i = 0; i < 12; i++) Paint.land(s, edge);
  const drips = Paint.takeDrips(s);
  assert.ok(drips.length > 0, "an overflow at the edge falls");
  for (const p of drips) {
    assert.ok(p[0] > 1, "off the edge, outside the deck");
    assert.ok(p[1] < 2.2);
  }
});

test("blood_runs_down_a_side_face_and_drips_from_its_foot", () => {
  const s = Paint.create();
  // the deck's east face (+x), near its top
  const hit = { kind: "face", block: deck, face: EAST, point: [1, 2.19, 0] };
  for (let i = 0; i < 8; i++) Paint.land(s, hit);
  const drips = run(s, 6);
  assert.ok(drips.length > 0, "nothing below the deck's side: it drips");
  // the lowest row of that face got blood on the way down
  const id = Paint.faceCell(s, deck, EAST, 50, 0);
  assert.ok(id >= 0);
  assert.ok(Paint.faceLevel(s, deck, EAST, 50, 0) >= 1);
});

test("blood_on_an_underside_hangs_then_drips", () => {
  const s = Paint.create();
  const hit = { kind: "face", block: deck, face: UNDER, point: [0.3, 2, 0.3] };
  Paint.land(s, hit);
  Paint.land(s, hit);
  assert.equal(run(s, 1).length, 0, "it hangs first");
  const drips = run(s, 1);
  assert.equal(drips.length, 1);
  assert.ok(Math.abs(drips[0][1] - 2) < 0.02 && drips[0][1] < 2);
});

test("blood_goes_tacky_then_dry_and_dry_blood_does_not_smear", () => {
  const s = Paint.create();
  for (let i = 0; i < 2; i++) Paint.land(s, onGround(1.31, 1.31));
  const u = Math.floor(1.31 / 0.02), x = (u + 0.5) * 0.02;
  const look = () => { const c = Paint.faceOf(Paint.topCell(s, x, x, 0.5, 1)); return Paint.faceLook(s, c.block, c.face, c.u, c.v); };
  assert.equal(look(), 0);
  run(s, 61, 0.5);
  assert.equal(look(), 1);
  run(s, 240, 0.5);
  assert.equal(look(), 2);
  const r = Paint.smearFloor(s, [u, u], [1, 0], { y: 0 });
  assert.equal(r.painted, 0);
  assert.equal(Paint.topLevel(s, x, x, 0), 3);
});

test("water_washes_a_face_and_says_so_in_w_entries", () => {
  const s = Paint.create();
  for (let i = 0; i < 2; i++) Paint.land(s, onGround(-5, -5));
  Paint.setBasins(s, [[-6, -6, -4, -4]]);
  run(s, 0.5); // (the landings sent)
  const lost = [], under = () => 2; // running water everywhere
  for (let i = 0; i < 120; i++) lost.push(...Paint.wash(s, 1 / 60, under, new Map()));
  assert.equal(Paint.topLevel(s, -5 + 0.01, -5 + 0.01, 0) + Paint.topLevel(s, -4.99, -4.99, 0) < 3, true);
  assert.ok(lost.length >= 1);
  assert.ok(Math.abs(lost[0][0] + 5) < 0.1 && Math.abs(lost[0][1] + 5) < 0.1);
  // the batch carries the lowering
  let line = null;
  for (let i = 0; i < 60 && !line; i++) {
    const batch = Paint.step(s, 1 / 60, new Map());
    if (batch.wash.length) line = Paint.line(batch);
  }
  assert.match(line, / w f \d+ 2 \d+ \d+ [0-2]/);
  // a basin elsewhere washes nothing here
  const t = Paint.create();
  Paint.land(t, onGround(5, 5));
  Paint.setBasins(t, [[-6, -6, -4, -4]]);
  for (let i = 0; i < 120; i++) assert.equal(Paint.wash(t, 1 / 60, under, new Map()).length, 0);
});

test("a_body_lying_in_wet_blood_takes_some_up", () => {
  const s = Paint.create();
  const voxels = [{ part: 1, x: 0, y: 0, z: 0 }, { part: 1, x: 1, y: 0, z: 0 }, { part: 1, x: 0, y: 4, z: 0 }];
  const view = { world: new Float64Array([0, 0.02, 0, 0.025, 0.02, 0, 0, 0.12, 0]), shape: Paint.shape(voxels, [0, 1, 2], null) };
  const n = Paint.pickup(s, 5, view, [0, 0, 0], 0.07, 0);
  assert.equal(n, 2);
  assert.equal(Paint.bodyLevel(s, 5, Paint.key(1, 0, 0, 0)), 1);
  assert.equal(Paint.bodyLevel(s, 5, Paint.key(1, 0, 4, 0)), 0);
  assert.equal(Paint.bodyLook(s, 5, Paint.key(1, 0, 0, 0)), 0);
});

test("a_drop_falling_into_water_lands_in_it", () => {
  const level = (x) => (x > 0 ? 1 : null);
  const w = Blood.waterHit([0.5, 2, 0], [0.5, 0.5, 0], level);
  assert.equal(w.kind, "water");
  assert.equal(w.point[1], 1);
  assert.equal(Blood.waterHit([-0.5, 2, 0], [-0.5, 0.5, 0], level), null);
  // already under it (a wound under the surface): at once
  assert.equal(Blood.waterHit([0.5, 0.5, 0], [0.5, 0.4, 0], level).t, 0);
});

// a still pool over [-4, 4] × [-2, 2] and a stream (1 m/s along +x) of the same size
function waters(flow) {
  window.Water = { at: (W, x, z) => (x >= -4 && x < 4 && z >= -2 && z < 2 ? { level: 1, bottom: 0, flow: [flow, 0] } : null) };
  return { basins: [{ at: [-4, -2, 4, 2] }] };
}
const centre = (D) => {
  let m = 0, mx = 0;
  for (let c = 0; c < D.amount.length; c++) { m += D.amount[c]; mx += D.amount[c] * (D.x0 + ((c % D.w) + 0.5) * D.cell); }
  return mx / m;
};

test("blood_in_still_water_spreads_slowly_and_fades", () => {
  const W = waters(0), D = Dye.make(b, W), k = { clear: 180, drops: 400 };
  Dye.add(D, 0.1, 0.1, 100);
  assert.equal(Dye.total(D), 100);
  for (let i = 0; i < 600; i++) Dye.step(D, W, i * 100, 0.1, {}, k);
  // a minute: e^(−60/180) of it is left, spread around where it fell
  assert.ok(Math.abs(Dye.total(D) - 100 * Math.exp(-60 / 180)) < 2);
  assert.ok(Math.abs(centre(D) - 0.25) < 0.05);
  assert.ok(Dye.at(D, 0.1, 0.1) > 0);
  assert.equal(Dye.at(D, 3.6, 0.1), 0);
  assert.equal(Dye.texture(D).dirty, true);
});

test("running_water_carries_blood_downstream_and_out", () => {
  const W = waters(1), D = Dye.make(b, W), k = { clear: 180, drops: 400 };
  Dye.add(D, -3.9, 0.1, 100);
  for (let i = 0; i < 30; i++) Dye.step(D, W, i * 100, 0.1, {}, k);
  assert.ok(centre(D) > -2, "three seconds at 1 m/s: well downstream");
  for (let i = 30; i < 150; i++) Dye.step(D, W, i * 100, 0.1, {}, k);
  assert.ok(Dye.total(D) < 5, "carried past the end of the water: gone");
});

test("water_gone_dry_loses_its_blood", () => {
  const W = waters(0), D = Dye.make(b, W);
  Dye.add(D, 0.1, 0.1, 50);
  Dye.step(D, W, 0, 0.1, {});
  window.Water = { at: () => null };
  Dye.step(D, W, 1000, 0.1, {});
  assert.equal(Dye.total(D), 0);
});

// (firearms, slice 2) a round's hole: a near-black cell (the oil look: it
// never dries nor runs) with a fainter chipped rim, not sent to the server
test("a_rounds_hole_is_dark_with_a_rim_and_stays", () => {
  const s = Paint.create();
  // the deck's east face (x = 1), 2.1 m up at z = 0.01: cell (u 50, v 5)
  const id = Paint.hole(s, deck, EAST, [1, 2.11, 0.01], 1);
  assert.ok(id >= 0);
  assert.equal(Paint.faceLevel(s, deck, EAST, 50, 5), 3);
  assert.equal(Paint.faceLook(s, deck, EAST, 50, 5), 3);
  assert.equal(Paint.faceLevel(s, deck, EAST, 51, 5), 2);
  assert.equal(Paint.faceLevel(s, deck, EAST, 50, 4), 2);
  assert.equal(Paint.faceLevel(s, deck, EAST, 51, 6), 1, "its corners faintest");
  assert.equal(Paint.faceLevel(s, deck, EAST, 52, 5), 0, "one cell round it");
  run(s, 5);
  assert.equal(Paint.faceLevel(s, deck, EAST, 50, 5), 3, "it does not run");
  assert.equal(Paint.faceLevel(s, deck, EAST, 50, 3), 0);
  assert.equal(Paint.hole(s, null, EAST, [1, 2.11, 0.01]), -1);
});

test("a_weapon_scuffs_the_face_it_meets_and_blood_stays_over_it", () => {
  // weapon damage, slice 5
  const s = Paint.create();
  for (let i = 0; i < 4; i++) Paint.scuff(s, deck, TOP, [0.05, 2.2, 0.05]);
  assert.equal(Paint.faceLevel(s, deck, TOP, 52, 52), 3);
  assert.equal(Paint.faceLook(s, deck, TOP, 52, 52), Paint.SCUFF);
  // blood over a cell is not scuffed away
  Paint.land(s, { kind: "floor", block: deck, point: [0.3, 2.2, 0.3] });
  assert.equal(Paint.scuff(s, deck, TOP, [0.3, 2.2, 0.3]), false);
  assert.equal(Paint.scuff(s, -1, TOP, [0, 0, 0]), false);
});

test("blood_loaded_before_the_place_is_built_is_laid_when_it_is", () => {
  const plain = Place.build(Place.parse(Place.FLAT_TEXT)), s = Paint.create({ place: plain });
  assert.ok(deck >= plain.count, "the deck is a block the stand-in place has not got");
  Paint.load(s, [{ kind: "face", block: deck, face: TOP, u: 10, v: 12, s: 3 }], { look: 1 });
  s.place = b;
  assert.equal(Paint.faceLevel(s, deck, TOP, 10, 12), 3);
  assert.equal(Paint.faceLook(s, deck, TOP, 10, 12), 1);
});

test("a_drip_falls_clear_of_the_body_it_leaves", () => {
  const m = 0.025, k = Blood.knobs();
  const voxels = [{ part: 0, x: 0, y: 0, z: 0 }], world = Float32Array.from([3, 0.5, 3]);
  const body = { id: 1000, centre: [3, 0.5, 3], radius: 0.03, world, count: 1, voxels };
  const shell = { ...body, id: 5001000, of: 1000 };
  const blood = Blood.create(), hit = Blood.hitter([body, shell], m);
  Blood.drip(blood, [3, 0.5 - m / 2 - 0.002, 3, 1000], k.max_drops);
  for (let i = 0; i < 60; i++) Blood.step(blood, 1 / 60, hit);
  assert.deepEqual(Blood.takeLandings(blood).map((l) => l.kind), ["floor"]);
});

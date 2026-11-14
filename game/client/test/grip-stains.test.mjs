// One stain set per weapon across its grips (stage 3A-2b final round, M1):
// the spear drawn in one hand (`spear-1h`'s model) and in two (`spear`'s)
// are the same voxels 16 rows apart along the shaft (Paint.shapeRows), so
// Paint.swapBlade moves the blade's stains between them: blood on the point
// stays on the point, and the weapon's kept stains (the rack's, the floor's)
// are in its own model's cells.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "weapons.js", "paint.js"]);
const { Weapons, Paint } = window;

// the server's rows (game/src/arms.rs)
const zone = (from_mm, to_mm, contact, half_thickness_mm, flags = {}) => ({ from_mm, to_mm, contact, half_thickness_mm, contact_area: 2000, pointed: false, soft: false, spikes: 0, ...flags });
const row = (grip_mm, length_mm, hands, zones) => ({ grip_mm, length_mm, blade_mm: length_mm, hands, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: 2000, zones });
const SPEAR = row(800, 1600, 2, [zone(0, 1300, "blunt", 15), zone(1300, 1600, "piercing", 6, { pointed: true })]);
const SPEAR1 = row(1200, 1200, 1, [zone(0, 900, "blunt", 15), zone(900, 1200, "piercing", 6, { pointed: true })]);
const VOXEL = 25;
const two = Weapons.model(SPEAR, VOXEL), one = Weapons.model(SPEAR1, VOXEL);
const keyOf = (v) => Paint.key(v.part, v.x, v.y, v.z);

test("the_two_spear_shapes_are_the_same_voxels_moved_along_the_shaft", () => {
  const rows = Paint.shapeRows(one, two);
  assert.equal(rows, -16, "the one-handed hand is 400 mm further up: 16 rows");
  const twoCells = new Map(two.map((v) => [keyOf(v), v.rgb.join()]));
  assert.equal(one.length, two.length);
  for (const v of one) assert.equal(twoCells.get(Paint.shiftKey(keyOf(v), -rows)), v.rgb.join(), `${v.x},${v.y},${v.z}`);
  assert.equal(Paint.shapeRows(two, two), 0);
  assert.equal(Paint.shapeRows([], two), 0);
});

test("swapBlade_keeps_one_stain_set_across_the_grips", () => {
  const st = Paint.create(1);
  const rows = Paint.shapeRows(one, two);
  // the point's voxels (the last rows of the one-handed model) stained in one hand
  const top = Math.max(...one.map((v) => v.y)), point = one.filter((v) => v.y >= top - 1);
  Paint.swapBlade(st, null, "spear", 0, rows);
  Paint.paintBlade(st, point.map(keyOf));
  const stained = () => [...(st.bodies.get(Paint.BLADE) || new Map()).keys()].sort();
  const inOne = stained();
  assert.equal(inOne.length, point.length);
  // Q to two hands: the same spear, drawn with its own model; the stains are on its point
  Paint.swapBlade(st, "spear", "spear", rows, 0);
  const topTwo = Math.max(...two.map((v) => v.y));
  const inTwo = stained();
  assert.equal(inTwo.length, point.length, "nothing lost");
  for (const k of inTwo) assert.ok(Paint.unkey(k).y >= topTwo - 1, "on the two-handed model's point");
  // kept for the rack and the floor in the spear's own model's cells
  Paint.swapBlade(st, "spear", null, 0, 0);
  assert.deepEqual([...st.weapons.get("spear").keys()].sort(), inTwo);
  Paint.wearWeapon(st, 5, "spear");
  assert.deepEqual([...st.bodies.get(5).keys()].sort(), inTwo, "the racked spear wears the same stains");
  // taken again in one hand: back on the one-handed model's point
  Paint.swapBlade(st, null, "spear", 0, rows);
  assert.deepEqual(stained(), inOne);
});

test("shiftKey_moves_along_y_and_refuses_to_leave_the_range", () => {
  const k = Paint.key(0, -1, 10, 0);
  assert.deepEqual(Paint.unkey(Paint.shiftKey(k, -16)), { part: 0, x: -1, y: -6, z: 0 });
  assert.equal(Paint.shiftKey(k, 0), k);
  assert.equal(Paint.shiftKey(Paint.key(0, 0, 120, 0), 16), null);
});

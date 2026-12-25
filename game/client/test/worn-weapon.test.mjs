// Weapon damage, slice 2: a broken weapon swings, reaches and weighs as
// what is left of it.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "net.js", "cut.js", "weapons.js"]);
const { Weapons, Cut } = window;

const sword = {
  grip_mm: 200, length_mm: 800, blade_mm: 800, hands: 1,
  zones: [{ from_mm: 0, to_mm: 800, contact: "edged", half_thickness_mm: 2, contact_area: 45, pointed: false, soft: false, spikes: 0 }],
  parts: [{ name: "blade", from_mm: 0, to_mm: 800, width_mm: 40, thickness_mm: 4, material: "steel", weight_g: 1000 }],
};
const arms = { weapons: { sword }, materials: { steel: { density: 7850 } } };

test("a_broken_blade_reaches_and_weighs_only_what_is_left", () => {
  assert.equal(Weapons.wornRow(arms, 5, "sword", sword), sword);
  Weapons.setWorn(5, { end_mm: 500, parts: [{ name: "blade@1", from_mm: 0, to_mm: 500, width_mm: 40, thickness_mm: 4, material: "steel", weight_g: 628 }] });
  const row = Weapons.wornRow(arms, 5, "sword", sword);
  assert.equal(row.zones[0].to_mm, 500);
  assert.equal(row.length_mm, 800); // (the path's frame is the whole weapon's)
  assert.equal(row.weight_g, 628);
  assert.equal(Weapons.wornRow(arms, 5, "sword", sword), row); // one object while nothing changes
  assert.equal(Weapons.itemGrams(arms, "sword", 5), 628);
  // met by its box, which ends where the blade does
  const reach = Cut.reach(row, 20);
  assert.equal(typeof reach, "object");
  assert.equal(reach.zones[0].toMm, 500);
  const blade = { base: [0, 0, 0], tip: [0, 0.8, 0] };
  assert.equal(Cut.touches(blade, [0.005, 0.4, 0], reach), true);
  assert.equal(Cut.touches(blade, [0.005, 0.7, 0], reach), false);
  Weapons.setWorn(5, null);
  assert.equal(Weapons.wornRow(arms, 5, "sword", sword), sword);
});

test("a_cut_shield_covers_only_what_is_left", () => {
  const shield = { ...sword, plate: { outline: [[300, -300], [300, 300], [-300, 300], [-300, -300]], half_thickness_mm: 7, hold: [-110, 0], face: "wood" } };
  const both = { ...arms, weapons: { ...arms.weapons, shield } }, half = [[300, 0], [300, 300], [-300, 300], [-300, 0]];
  Weapons.setWorn(6, { end_mm: null, parts: null, outline: half });
  const row = Weapons.wornRow(both, 6, "shield", shield);
  assert.deepEqual(row.plate, { ...shield.plate, outline: half });
  assert.deepEqual(row.zones, shield.zones);
  Weapons.setWorn(6, null);
});

// The readout and bodies, slice 2: the ground blow (attack.js `ground`),
// a short arc of the swinging arm swung by a body down on the ground.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js"]);
const { Rig, Motion, Attack } = window;
const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const SWORD = { contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 10, contact_area: 45 };
const LIGHT = { base_momentum: 90, windup_ms: 180, active_ms: 160, recover_ms: 260 };

test("down_every_weapons_blow_is_the_ground_blow", () => {
  for (const style of ["blade", "blade2", "spear", "spear1", "dagger", "fists", "shield"]) {
    assert.equal(Attack.variant({ fwd: 1, side: 0, ground: true, boost: false, down: true }, style, "light"), Attack.GROUND, style);
  }
  assert.notEqual(Attack.variant({ fwd: 1, side: 0, ground: true, boost: false }, "blade", "light"), Attack.GROUND, "not standing");
});

test("the_ground_blow_sweeps_the_arm_from_over_the_head_down_across_the_front", () => {
  // lying on its back (the lying pose), the right hand's sword
  const s = { pos: [0, 0, 0], yaw: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 1, hands: [true, true] };
  Motion.settle(s, 4, "back");
  const angles = Motion.angles(rig, s);
  const root = Motion.root(s, angles);
  for (const hand of ["right", "left"]) {
    const swing = Attack.wield(Attack.start(LIGHT, "light", Attack.GROUND, 0, { pitch: 0 }), SWORD, { hand });
    assert.equal(swing.variant, Attack.GROUND);
    const path = Attack.path(rig, root, angles, SWORD, swing, 0, 8);
    const first = path[0].tip, last = path[path.length - 1].tip;
    const moved = Math.hypot(last[0] - first[0], last[1] - first[1], last[2] - first[2]);
    assert.ok(moved > 0.5, `${hand}: the tip sweeps ${moved.toFixed(2)} m`);
    for (const p of path) for (const v of [...p.base, ...p.tip]) assert.ok(Number.isFinite(v));
  }
});

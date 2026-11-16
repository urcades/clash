// The clone's weapon hand is one rule (stage 3D-3, the code pass on Task
// 9): Clone.weapon, which Clone.finish's carry and
// guard, and Bout.weaponSwing all read. With a shield in either hand and a
// sword in the other, the sword is the weapon, and a swing of it poses its
// own arm while the shield's arm keeps its carry.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ARMS } from "../tools/record-clash-lines.mjs";

const { Rig, Motion, Attack, Weapons, Clone, Bout } = globalThis;
const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const CHARGING = { chargeMs: 900, quicken: 0.25 };
const standing = () => ({ pos: [0, 0, 4], yaw: 0, pitch: 0, roll: 0, lift: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1], hands: [true, true] });
const ARM = { right: ["upper-right-arm", "lower-right-arm", "right-hand"], left: ["upper-left-arm", "lower-left-arm", "left-hand"] };
const arm = (a, side) => ARM[side].map((k) => Array.from(a[k]));
const holdsOf = (shieldHand) => new Map([
  [`2:${shieldHand === "right" ? 1 : 0}`, { item: 8, weapon: "round-shield" }],
  [`2:${shieldHand === "right" ? 0 : 1}`, { item: 2, weapon: "broadsword" }],
]);

for (const shieldHand of ["left", "right"]) {
  const swordHand = shieldHand === "right" ? "left" : "right";
  test(`the_sword_is_the_weapon_with_the_shield_in_the_${shieldHand}_hand`, () => {
    const holds = holdsOf(shieldHand);
    assert.equal(Clone.weapon(holds, 2, ARMS).hand, swordHand);
    assert.equal(Clone.weapon(holds, 2, ARMS).hand, swordHand);
    assert.equal(Bout.weaponSwing(ARMS, holds, 2).hand, swordHand);
    // without the arms rows a plate is not known: the right hand first, as before
    assert.equal(Clone.weapon(holds, 2).hand, "right");
  });

  test(`a_sword_swing_beside_a_shield_in_the_${shieldHand}_hand_leaves_the_shield_arm_carried`, () => {
    const holds = holdsOf(shieldHand);
    const held = Weapons.swingFor(ARMS, holds, 2, "light", swordHand);
    const f = Bout.fighter(2, 1);
    const s = Bout.begin(f, held, "light", Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, Attack.style(held.row, held.grip), "light"), 1000, CHARGING, { height: 1.3, feet: 0 }, rig);
    Attack.release(s, 1001);
    const at = Attack.activeEnd(s) - s.active / 2;
    const carried = Clone.finish(rig, standing(), Motion.angles(rig, standing(), Rig.zero(rig)), holds, null, at, held.row, false, 1, null, 2, ARMS);
    const swung = Clone.finish(rig, standing(), Motion.angles(rig, standing(), Rig.zero(rig)), holds, null, at, held.row, false, 1, s, 2, ARMS);
    assert.deepEqual(arm(swung, shieldHand), arm(carried, shieldHand), "the shield's arm keeps its carry");
    assert.notDeepEqual(arm(swung, swordHand), arm(carried, swordHand), "the sword's arm swings");
  });

  test(`a_guard_named_by_no_hand_is_the_swords_with_the_shield_in_the_${shieldHand}_hand`, () => {
    const holds = holdsOf(shieldHand);
    const row = Weapons.swingFor(ARMS, holds, 2, "light", swordHand).row;
    const pose = (guard) => Clone.finish(rig, { ...standing(), guard }, Motion.angles(rig, standing(), Rig.zero(rig)), holds, null, 1000, row, false, 1, null, 2, ARMS);
    const down = pose(null), up = pose({ aim: { level: 0, side: 0 }, weight: 1 });
    assert.deepEqual(arm(up, shieldHand), arm(down, shieldHand), "the shield's arm keeps its carry");
    assert.notDeepEqual(arm(up, swordHand), arm(down, swordHand), "the sword's arm guards");
  });
}

test("an_order_swings_the_hand_it_names_else_the_weapons", () => {
  const holds = holdsOf("right");
  assert.equal(Clone.handFor(holds, ARMS, false), "left", "the sword's, not the shield's");
  assert.equal(Clone.handFor(holds, ARMS, false, "right"), "right", "a named hand");
  assert.equal(Clone.handFor(holds, ARMS, true), undefined, "worn: none");
  assert.equal(Clone.handFor(new Map(), ARMS, false, "left"), undefined, "holding nothing: none");
});

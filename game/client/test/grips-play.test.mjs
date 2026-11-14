// Grips in play (stage 3A-2b Task 7): a click's swing keeps the grip and
// names the grip's attack (Overhead.beginSwing with Weapons.swingFor's
// answer), and the clone carries what its `holds` say in that grip
// (Clone.finish): two rows of a sword put the left hand on its handle, a
// one-handed spear is carried couched with no second hand.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js", "hud.js", "overhead.js", "hands.js", "clone.js"]);
const { Rig, Motion, Attack, Weapons, Overhead, Clone, Hands } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);

// the server's rows (game/src/arms.rs) for the sword and the spear, both grips
const zone = (from_mm, to_mm, contact, half_thickness_mm, flags = {}) => ({ from_mm, to_mm, contact, half_thickness_mm, contact_area: 10, pointed: false, soft: false, spikes: 0, ...flags });
const row = (grip_mm, length_mm, hands, zones) => ({ grip_mm, length_mm, blade_mm: length_mm, hands, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: 10, zones });
const def = (windup_ms, active_ms, recover_ms) => ({ base_momentum: 100, windup_ms, active_ms, recover_ms });
const ARMS = {
  weapons: {
    broadsword: row(120, 900, 1, [zone(0, 900, "edged", 2)]),
    spear: row(800, 1600, 2, [zone(0, 1450, "blunt", 15), zone(1450, 1600, "piercing", 6, { pointed: true })]),
    "spear-1h": row(1200, 1200, 1, [zone(0, 1050, "blunt", 15), zone(1050, 1200, "piercing", 6, { pointed: true })]),
  },
  attacks: {
    "broadsword/light": def(180, 160, 260), "broadsword/heavy": def(420, 200, 480),
    "broadsword/light-2h": def(150, 133, 325), "broadsword/heavy-2h": def(350, 167, 600),
    "spear/light": def(220, 180, 300), "spear/heavy": def(460, 220, 520),
    "spear/light-1h": def(183, 150, 240), "spear/heavy-1h": def(383, 183, 416),
  },
};
const holds = (body, ...lines) => new Map(lines.map(([hand, item, weapon]) => [`${body}:${hand}`, { item, weapon }]));
const VIEW = { feet: 0, over: false, pitch: 0 };

test("a_swing_keeps_its_grip_and_names_the_grips_attack", () => {
  const begin = (h, kind, variant) => Overhead.beginSwing(Weapons.swingFor(ARMS, h, 1, kind), kind, variant, 1000, false, VIEW, rig, { left: true, right: true });
  // the sword in two hands: the two-handed swings, its stage times, `heavy-2h`
  const two = holds(1, [1, 5, "broadsword"], [0, 5, "broadsword"]);
  const cleave = begin(two, "heavy", "cleave");
  assert.equal(cleave.style, "blade2");
  assert.equal(cleave.attack, "heavy-2h");
  assert.equal(cleave.grip, 2);
  assert.equal(cleave.windup, 350);
  assert.equal(cleave.variant, "cleave", "the variant the player asked for");
  assert.equal(begin(two, "light", "slash").attack, "light-2h");
  // in one hand: as before (plain kind, the blade)
  const one = begin(holds(1, [1, 5, "broadsword"]), "heavy", "slash");
  assert.equal(one.style, "blade");
  assert.equal(one.attack, "heavy");
  assert.equal(one.windup, 420);
  // the spear in one hand (the left): its shape row, the one-armed thrusts, `light-1h`
  const spear1 = begin(holds(1, [0, 6, "spear"]), "light", "thrust");
  assert.equal(spear1.style, "spear1");
  assert.equal(spear1.row, ARMS.weapons["spear-1h"]);
  assert.equal(spear1.attack, "light-1h");
  assert.equal(spear1.hand, "left");
  const spear2 = begin(holds(1, [1, 6, "spear"], [0, 6, "spear"]), "light", "thrust");
  assert.equal(spear2.style, "spear");
  assert.equal(spear2.attack, "light");
  // a `held` with no grip or attack (as before this stage): the row's own, the kind
  const old = Overhead.beginSwing({ def: ARMS.attacks["broadsword/light"], row: ARMS.weapons.broadsword, weapon: "broadsword" }, "light", "slash", 0, false, VIEW, rig);
  assert.equal(old.style, "blade");
  assert.equal(old.attack, "light");
});

test("the_clone_carries_in_the_grip_its_holds_say", () => {
  const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
  const pose = (h, rowId, grip, both) => {
    const s = { posture: { to: 0 }, hands: [true, true] };
    const a = Motion.angles(rig, standing);
    let out;
    // a few frames, so the left hand's ease has taken hold
    for (let t = 0; t <= 400; t += 16) {
      const b = Motion.angles(rig, standing);
      out = Clone.finish(rig, s, b, h, null, t, ARMS.weapons[rowId], both, grip);
    }
    return { a, out, s };
  };
  // the sword in both hands (two rows): the two-handed guard, the left palm on the handle
  const two = pose(holds(2, [1, 9, "broadsword"], [0, 9, "broadsword"]), "broadsword", 2, true);
  const bones = Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, two.out);
  assert.ok(Attack.offHandGap(rig, bones, ARMS.weapons.broadsword) < 0.03, `left palm ${Attack.offHandGap(rig, bones, ARMS.weapons.broadsword)} m from the handle`);
  // the same sword in one hand: the left arm is motion's (no hold kept)
  const one = pose(holds(2, [1, 9, "broadsword"]), "broadsword", 1, false);
  assert.equal(one.s.offHold, undefined);
  assert.ok(Attack.offHandGap(rig, Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, one.out), ARMS.weapons.broadsword) > 0.1);
  // a spear that lost a hand (one row, the left): the couched carry in the left, no shaft hold
  const spear1 = pose(holds(2, [0, 9, "spear"]), "spear-1h", 1, false);
  assert.equal(spear1.s.leftHold, undefined);
  const ref = Attack.apply(rig, Motion.angles(rig, standing), null, 0, ARMS.weapons["spear-1h"], "left", 1);
  Rig.clamp(rig, ref);
  for (const k of ["upper-left-arm", "lower-left-arm", "left-hand"]) assert.deepEqual(Array.from(spear1.out[k]), Array.from(ref[k]), k);
});

test("the_grip_of_what_a_body_holds_picks_the_second_hand", () => {
  // (main.js carriedBy: Hands.secondHand of Attack.style in the grip)
  const of = (rowId, grip) => Hands.secondHand(Attack.style(ARMS.weapons[rowId], grip));
  assert.equal(of("broadsword", 2), "offHand");
  assert.equal(of("broadsword", 1), null);
  assert.equal(of("spear", 2), "twoHands");
  assert.equal(of("spear-1h", 1), null);
});

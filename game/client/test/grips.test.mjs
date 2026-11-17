// A weapon's grip (one hand or two) as the browser's pure modules know it:
// Weapons.grips / swingFor / gripLine / nextGrip, Attack.style / canSwing,
// Input's Q, Mortal.quietRefusal, Rack.errorKind and Rack.offer.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js", "rack.js", "input.js", "mortal.js", "net.js"]);
const { Weapons, Attack, Input, Mortal, Rack } = window;

const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, ...flags,
});
const row = (grip_mm, length_mm, hands, zones) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area,
  blade_mm: length_mm, length_mm, hands, zones,
});
const attack = (base_momentum, windup_ms, active_ms, recover_ms) => ({ base_momentum, windup_ms, active_ms, recover_ms });
const WEAPONS = {
  broadsword: row(120, 900, 1, [zone(0, 900, "edged", 2, 45)]),
  dagger: row(100, 280, 1, [zone(0, 280, "edged", 2, 25, { pointed: true })]),
  gloves: row(0, 110, 2, [zone(0, 110, "blunt", 45, 40, { soft: true })]),
  fist: row(0, 60, 1, [zone(0, 60, "blunt", 30, 30, { soft: true })]),
  mace: row(120, 700, 1, [zone(0, 520, "blunt", 12, 10), zone(520, 700, "blunt", 55, 60)]),
  "morning-star": row(120, 850, 1, [zone(0, 660, "blunt", 12, 10), zone(660, 850, "blunt", 60, 55, { spikes: 4 })]),
  spear: row(300, 2100, 2, [zone(0, 1800, "blunt", 15, 20), zone(1800, 2100, "piercing", 6, 4, { pointed: true })]),
  "spear-1h": row(1200, 1200, 1, [zone(0, 900, "blunt", 15, 20), zone(900, 1200, "piercing", 6, 4, { pointed: true })]),
};
const ATTACKS = {};
for (const id of Object.keys(WEAPONS)) if (id !== "spear-1h") {
  ATTACKS[`${id}/light`] = attack(100, 180, 160, 260);
  ATTACKS[`${id}/heavy`] = attack(500, 420, 200, 480);
}
for (const id of ["broadsword", "mace", "morning-star"]) {
  ATTACKS[`${id}/light-2h`] = attack(117, 150, 133, 325);
  ATTACKS[`${id}/heavy-2h`] = attack(667, 350, 167, 600);
}
ATTACKS["spear/light-1h"] = attack(60, 183, 150, 240);
ATTACKS["spear/heavy-1h"] = attack(68, 383, 183, 416);
const ARMS = { weapons: WEAPONS, attacks: ATTACKS };
// an old server: no other-grip rows, no spear-1h
const OLD = { weapons: Object.fromEntries(Object.entries(WEAPONS).filter(([k]) => k !== "spear-1h")), attacks: Object.fromEntries(Object.entries(ATTACKS).filter(([k]) => !/-[12]h$/.test(k))) };

const holds = (...lines) => new Map(lines.map(([hand, item, weapon]) => [`1:${hand}`, { item, weapon }]));

test("grips_follow_the_naming_rule", () => {
  assert.deepEqual(Weapons.grips(ARMS, "broadsword"), [1, 2]);
  assert.deepEqual(Weapons.grips(ARMS, "mace"), [1, 2]);
  assert.deepEqual(Weapons.grips(ARMS, "morning-star"), [1, 2]);
  assert.deepEqual(Weapons.grips(ARMS, "spear"), [1, 2]);
  assert.deepEqual(Weapons.grips(ARMS, "dagger"), [1]);
  assert.deepEqual(Weapons.grips(ARMS, "gloves"), []);
  assert.deepEqual(Weapons.grips(ARMS, "fist"), []);
  assert.deepEqual(Weapons.grips(ARMS, "nothing"), []);
  assert.deepEqual(Weapons.grips(null, "mace"), []);
  assert.deepEqual(Weapons.grips(OLD, "broadsword"), [1]);
  assert.deepEqual(Weapons.grips(OLD, "spear"), [2]);
});

test("gripLine_and_nextGrip", () => {
  assert.equal(Weapons.gripLine(1), "grip 1");
  assert.equal(Weapons.gripLine(2), "grip 2");
  const one = Weapons.held(holds([1, 1, "broadsword"]), 1), two = Weapons.held(holds([1, 1, "broadsword"], [0, 1, "broadsword"]), 1);
  assert.equal(Weapons.nextGrip(ARMS, one), 2);
  assert.equal(Weapons.nextGrip(ARMS, two), 1);
  assert.equal(Weapons.nextGrip(ARMS, null), null);
  assert.equal(Weapons.nextGrip(OLD, one), null, "an old server has one grip");
  const dagger = Weapons.held(holds([1, 2, "dagger"]), 1);
  assert.equal(Weapons.nextGrip(ARMS, dagger), null);
  const spear = Weapons.held(holds([1, 3, "spear"], [0, 3, "spear"]), 1);
  assert.equal(Weapons.nextGrip(ARMS, spear), 1);
  const spear1 = Weapons.held(holds([0, 3, "spear"]), 1);
  assert.equal(Weapons.nextGrip(ARMS, spear1), 2);
});

test("swingFor_names_the_grips_attack", () => {
  const two = Weapons.swingFor(ARMS, holds([1, 1, "broadsword"], [0, 1, "broadsword"]), 1, "heavy");
  assert.equal(two.grip, 2);
  assert.equal(two.hands, 2);
  assert.equal(two.attack, "heavy-2h");
  assert.equal(two.def, ATTACKS["broadsword/heavy-2h"]);
  assert.equal(two.row, WEAPONS.broadsword, "no broadsword-2h shape row: the weapon's");
  const one = Weapons.swingFor(ARMS, holds([1, 1, "broadsword"]), 1, "light");
  assert.deepEqual([one.grip, one.attack, one.def === ATTACKS["broadsword/light"]], [1, "light", true]);
  const spear1 = Weapons.swingFor(ARMS, holds([0, 3, "spear"]), 1, "heavy");
  assert.equal(spear1.attack, "heavy-1h");
  assert.equal(spear1.def, ATTACKS["spear/heavy-1h"]);
  assert.equal(spear1.row, WEAPONS["spear-1h"]);
  assert.equal(spear1.hand, "left");
  const spear2 = Weapons.swingFor(ARMS, holds([1, 3, "spear"], [0, 3, "spear"]), 1, "light");
  assert.deepEqual([spear2.attack, spear2.row === WEAPONS.spear, spear2.grip], ["light", true, 2]);
  const bare = Weapons.swingFor(ARMS, holds(), 1, "light");
  assert.deepEqual([bare.bare, bare.grip, bare.attack], [true, 1, "light"]);
});

test("swingFor_on_an_old_server_is_today's_answer", () => {
  const two = Weapons.swingFor(OLD, holds([1, 1, "broadsword"], [0, 1, "broadsword"]), 1, "heavy");
  assert.equal(two.def, OLD.attacks["broadsword/heavy"]);
  assert.equal(two.row, OLD.weapons.broadsword);
  assert.equal(two.attack, "heavy");
  assert.equal(two.hands, 2);
  const spear1 = Weapons.swingFor(OLD, holds([0, 3, "spear"]), 1, "heavy");
  assert.equal(spear1.def, OLD.attacks["spear/heavy"]);
  assert.equal(spear1.attack, "heavy");
});

test("style_by_grip", () => {
  const W = WEAPONS;
  assert.equal(Attack.style(W.spear), "spear");
  assert.equal(Attack.style(W.spear, 2), "spear");
  assert.equal(Attack.style(W["spear-1h"]), "spear1");
  assert.equal(Attack.style(W["spear-1h"], 1), "spear1");
  assert.equal(Attack.style(W.spear, 1), "spear1");
  for (const id of ["broadsword", "mace", "morning-star"]) {
    assert.equal(Attack.style(W[id]), "blade", id);
    assert.equal(Attack.style(W[id], 1), "blade", id);
    assert.equal(Attack.style(W[id], 2), "blade2", id);
  }
  for (const g of [undefined, 1, 2]) {
    assert.equal(Attack.style(W.dagger, g), "dagger");
    assert.equal(Attack.style(W.gloves, g), "fists");
    assert.equal(Attack.style(W.fist, g), "fists");
  }
});

test("canSwing_by_grip", () => {
  const both = { left: true, right: true }, L = { left: true, right: false }, R = { left: false, right: true }, none = { left: false, right: false };
  const S = WEAPONS.broadsword;
  assert.equal(Attack.canSwing(S, "light", both, "right", 2), true);
  assert.equal(Attack.canSwing(S, "light", L, "left", 2), false, "two hands need both");
  assert.equal(Attack.canSwing(S, "light", R, "right", 2), false);
  assert.equal(Attack.canSwing(S, "light", R, "right", 1), true);
  assert.equal(Attack.canSwing(S, "light", L, "right", 1), false);
  assert.equal(Attack.canSwing(S, "light", L, "left", 1), true);
  assert.equal(Attack.canSwing(WEAPONS.spear, "light", R, "right", 1), true, "the spear in one hand");
  assert.equal(Attack.canSwing(WEAPONS.spear, "light", R, "right", 2), false);
  assert.equal(Attack.canSwing(WEAPONS.spear, "light", R, "right"), false, "no grip: the row's hands");
  assert.equal(Attack.canSwing(S, "light", R, "right"), true);
  assert.equal(Attack.canSwing(WEAPONS.gloves, "light", L, "left", 2), true, "fists ignore the grip");
  assert.equal(Attack.canSwing(WEAPONS.gloves, "light", none, "left", 1), false);
});

test("Q_is_a_one_shot_grip_change", () => {
  // (stage 3D-4: on Q's release, so Q held with a hand can stow instead)
  const i = Input.create();
  assert.equal(Input.takeGrip(i), false);
  Input.keyDown(i, "KeyQ", 0, false);
  Input.keyUp(i, "KeyQ", 5);
  assert.equal(Input.takeGrip(i), true);
  assert.equal(Input.takeGrip(i), false, "taken once");
  Input.keyDown(i, "KeyQ", 10, true);
  assert.equal(Input.takeGrip(i), false, "a repeat asks nothing");
  Input.keyDown(i, "KeyQ", 20, false, true);
  Input.keyUp(i, "KeyQ", 25);
  assert.equal(Input.takeGrip(i), false, "not with a modifier");
  Input.keyDown(i, "Backquote", 30, false);
  Input.keyDown(i, "KeyQ", 40, false);
  Input.keyUp(i, "KeyQ", 45);
  assert.equal(Input.takeGrip(i), false, "not with the panel open");
});

test("the_wrong_grip_strike_refusal_is_quiet", () => {
  assert.equal(Mortal.quietRefusal("strike: the spear is held in one hand"), true);
  assert.equal(Mortal.quietRefusal("strike: the broadsword is held in two hands"), true);
  assert.equal(Mortal.quietRefusal("strike: the broadsword is held in three hands"), false);
  assert.equal(Mortal.quietRefusal("strike: bad line"), false);
  assert.equal(Mortal.quietRefusal("strike: not holding broadsword"), true);
});

test("grip_errors_by_kind", () => {
  assert.equal(Rack.errorKind("grip: slow down"), "hidden");
  assert.equal(Rack.errorKind("grip: body 1 is still recovering for 300 ms"), "hidden");
  assert.equal(Rack.errorKind("grip: the dagger has no two-handed grip"), "swap");
  assert.equal(Rack.errorKind("grip: nothing held to grip"), "swap");
  assert.equal(Rack.errorKind("grip: both hands must grasp to hold the mace in two"), "swap");
  assert.equal(Rack.errorKind("swap: slow down"), "hidden");
});

test("the_spear_is_offered_to_one_hand_when_it_has_a_one_handed_grip", () => {
  const t = { kind: "rack", place: 3, item: 5, weapon: "spear" };
  const R = { left: false, right: true };
  assert.deepEqual(Rack.offer(t, ARMS.weapons, R, ARMS.attacks), { text: Rack.hint(t), take: true });
  assert.deepEqual(Rack.offer(t, OLD.weapons, R, OLD.attacks), { text: "the spear needs both hands", take: false });
  assert.deepEqual(Rack.offer(t, ARMS.weapons, R), { text: "the spear needs both hands", take: false }, "no attacks given: as before");
  const g = { left: true, right: true };
  assert.deepEqual(Rack.offer(t, ARMS.weapons, g, ARMS.attacks), { text: Rack.hint(t), take: true });
  const gl = { kind: "rack", place: 5, item: 7, weapon: "gloves" };
  assert.deepEqual(Rack.offer(gl, ARMS.weapons, R, ARMS.attacks), { text: "the gloves needs both hands", take: false }, "gloves have no one-handed grip");
});

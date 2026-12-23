// Either hand: a weapon swung in the left hand is the right-handed swing
// mirrored about the body's centre plane (the right-handed twin: the same
// kind, the variant's side swapped, `Attack.mirrorVariant`); the right arm
// is left alone; the weapon's frame stays right-handed in either hand; the
// overhead aim is the same; which hand punches and which hand can swing.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js", "hud.js", "overhead.js"]);
const { Rig, Motion, Attack, Overhead } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const VOXEL = fixture.voxel_mm;

// rows as weapons-swing.test.mjs has them (relations only, not the server's numbers)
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
  mace: row(120, 700, 1, [zone(0, 520, "blunt", 12, 10), zone(520, 700, "blunt", 55, 60)]),
  "morning-star": row(120, 850, 1, [zone(0, 660, "blunt", 12, 10), zone(660, 850, "blunt", 60, 55, { spikes: 4 })]),
  spear: row(800, 1600, 2, [zone(0, 1450, "blunt", 15, 10), zone(1450, 1600, "edged", 3, 12, { pointed: true })]),
};
const GLOVES = {
  contact: "blunt", grip_mm: 0, length_mm: 110, blade_mm: 110, hands: 2, half_thickness_mm: 42, contact_area: 300,
  zones: [{ from_mm: 0, to_mm: 110, contact: "blunt", half_thickness_mm: 42, contact_area: 300, soft: true }],
};
const ATTACKS = {
  "broadsword/light": attack(88, 180, 160, 260), "broadsword/heavy": attack(500, 420, 200, 480),
  "dagger/light": attack(50, 120, 110, 180), "dagger/heavy": attack(220, 280, 140, 320),
  "mace/light": attack(140, 260, 180, 340), "mace/heavy": attack(620, 520, 220, 600),
  "morning-star/light": attack(160, 300, 190, 380), "morning-star/heavy": attack(680, 580, 230, 660),
};
const KINDS = ["light", "heavy"];
const BLADE_VARIANTS = ["slash", "sweep", "backhand", "stab", "chop", "lunge"];
const variantsOf = (id) => (id === "dagger" ? Object.keys(Attack._internals.DAGGER_VARIANTS) : BLADE_VARIANTS);
const LEFT_ARM = ["upper-left-arm", "lower-left-arm", "left-hand"];
const RIGHT_ARM = ["upper-right-arm", "lower-right-arm", "right-hand"];

const root = { pos: [1.5, 0, -2], yaw: 0.7 };
const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
const walking = { speed: 5, stride: 2.3, air: 0, boost: 0, t: 3 };
const base = Motion.angles(rig, standing);
const copy = (a) => {
  const out = {};
  for (const k in a) out[k] = a[k] instanceof Float64Array || Array.isArray(a[k]) ? Float64Array.from(a[k]) : a[k];
  return out;
};
// world → the body frame of `root` (Rig: the root turns by yaw + π about +y;
// the body's +x is its left): the centre plane is x = 0
const th = root.yaw + Math.PI;
const toBody = (w) => {
  const x = w[0] - root.pos[0], y = w[1] - root.pos[1], z = w[2] - root.pos[2];
  return [Math.cos(th) * x - Math.sin(th) * z, y, Math.sin(th) * x + Math.cos(th) * z];
};
const mirror = (p) => [-p[0], p[1], p[2]];
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const swingOf = (id, kind, variant, pitch = 0, hand) =>
  Attack.wield(Attack.start(ATTACKS[`${id}/${kind}`], kind, variant, 1000, { pitch }), WEAPONS[id], hand ? { hand } : undefined);
const bonesOf = (angles) => Rig.matrices(rig, root, Rig.clamp(rig, angles));
const bladeAt = (id, swing, t, from = base) => {
  const b = Attack.blade(rig, bonesOf(Attack.apply(rig, copy(from), swing, t)), WEAPONS[id], swing.hand);
  return { base: toBody(b.base), tip: toBody(b.tip) };
};

test("a_left_swing_is_the_mirror_of_its_right_twin", () => {
  let worst = 0, count = 0;
  for (const id of ["broadsword", "mace", "morning-star", "dagger"]) for (const kind of KINDS) for (const variant of variantsOf(id)) for (const pitch of [0, 0.4]) {
    const left = swingOf(id, kind, variant, pitch, "left"), twin = swingOf(id, kind, Attack.mirrorVariant(variant), pitch);
    assert.equal(left.hand, "left");
    assert.equal(twin.hand, "right");
    const total = left.windup + left.active + left.recover;
    for (let i = 0; i < 12; i++) {
      const t = 1000 + (total * (i + 0.5)) / 12;
      const l = bladeAt(id, left, t), r = bladeAt(id, twin, t);
      worst = Math.max(worst, gap(l.base, mirror(r.base)), gap(l.tip, mirror(r.tip)));
      count++;
    }
  }
  assert.ok(count > 500);
  assert.ok(worst < 1e-6, `the left swing is ${worst} m off the mirror`);
  if (process.env.SHOW_WORST) console.log(`mirror worst ${worst} m over ${count}`);
});

test("the_blade_travels_the_way_the_player_asked", () => {
  for (const kind of KINDS) for (const variant of ["sweep", "backhand"]) {
    const travel = (hand) => {
      const p = Attack.path(rig, root, base, WEAPONS.broadsword, swingOf("broadsword", kind, variant, 0, hand), 0, 8);
      return toBody(p[p.length - 1].tip)[0] - toBody(p[0].tip)[0];
    };
    const l = travel("left"), r = travel("right");
    assert.ok(Math.abs(l) > 0.2 && Math.abs(r) > 0.2, `${kind} ${variant}: it travels sideways (${l}, ${r})`);
    assert.equal(Math.sign(l), Math.sign(r), `${kind} ${variant}: the same way in either hand`);
  }
});

test("a_left_swing_leaves_the_right_arm_alone", () => {
  // apply with a left swing writes the left arm and fingers and the waist's
  // twist and lean (a low slash also the legs and the lift); the right arm
  // and fingers keep what they held. The right-handed case: attack.test.mjs
  // apply_only_touches_the_right_arm_and_waist.
  const LEGS = ["left-leg", "left-knee", "left-foot", "right-leg", "right-knee", "right-foot"];
  const LEFT_JOINTS = [...LEFT_ARM, "left-fingers"];
  for (const id of ["broadsword", "dagger"]) for (const kind of KINDS) for (const variant of [...variantsOf(id), null]) for (const pitch of [0, -0.6]) {
    const from = Motion.angles(rig, walking);
    const swing = variant && swingOf(id, kind, variant, pitch, "left");
    for (const dt of [0, 100, 300, 500, 2000]) {
      const a = Attack.apply(rig, copy(from), swing, 1000 + dt, WEAPONS[id], "left");
      let leftMoved = false;
      for (const key in rig.joints) {
        if (LEFT_JOINTS.includes(key)) { leftMoved ||= Array.from(a[key]).some((v, i) => v !== from[key][i]); continue; }
        if (LEGS.includes(key)) continue;
        if (key === "torso" && variant === "crouch-plunge") continue; // (it bends to its side)
        if (key === "torso") { assert.equal(a.torso[2], from.torso[2], "the waist does not bend sideways"); continue; }
        assert.deepEqual(Array.from(a[key]), Array.from(from[key]), `${id} ${kind} ${variant} ${pitch} ${key} at ${dt}`);
      }
      assert.ok(leftMoved, `${id} ${kind} ${variant} at ${dt}: the left arm holds the weapon`);
    }
  }
});

test("a_left_swing_stays_inside_joint_limits", () => {
  for (const id of ["broadsword", "mace", "morning-star", "dagger"]) for (const kind of KINDS) for (const variant of variantsOf(id)) {
    const swing = swingOf(id, kind, variant, 0.2, "left"), total = swing.windup + swing.active + swing.recover;
    for (let i = 0; i <= 24; i++) {
      const a = Attack.apply(rig, copy(base), swing, swing.t0 + (total * i) / 24), b = Rig.clamp(rig, copy(a));
      for (const j of LEFT_ARM) {
        for (let d = 0; d < a[j].length; d++) assert.ok(Math.abs(a[j][d] - b[j][d]) < 1e-6, `${id} ${kind} ${variant} at ${i}/24: ${j}[${d}] ${a[j][d]} past its limit`);
      }
    }
  }
});

test("the_carried_weapon_mirrors", () => {
  for (const id of ["broadsword", "mace", "dagger"]) {
    const w = WEAPONS[id];
    const l = Attack.blade(rig, bonesOf(Attack.apply(rig, copy(base), null, 0, w, "left")), w, "left");
    const r = Attack.blade(rig, bonesOf(Attack.apply(rig, copy(base), null, 0, w)), w);
    assert.ok(gap(toBody(l.base), mirror(toBody(r.base))) < 1e-6, `${id}: base`);
    assert.ok(gap(toBody(l.tip), mirror(toBody(r.tip))) < 1e-6, `${id}: tip`);
    // and it is in the left hand: on the body's left
    assert.ok(toBody(l.base)[0] > 0 && toBody(r.base)[0] < 0, `${id}: each on its own side`);
  }
});

test("the_weapon_matrix_is_right_handed_in_either_hand", () => {
  const v = VOXEL / 1000;
  for (const id of ["broadsword", "mace", "dagger"]) for (const hand of ["left", "right"]) {
    const w = WEAPONS[id], bones = bonesOf(Attack.apply(rig, copy(base), null, 0, w, hand));
    const m = Attack.swordMatrix(rig, bones, w, v, undefined, hand), b = Attack.blade(rig, bones, w, hand);
    const det = m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
    assert.ok(Math.abs(det - 1) < 1e-6, `${id} ${hand}: determinant ${det}`); // (a Float32Array: 1e-9 is below its precision)
    const at = (p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
    assert.ok(gap(at([-0.5 * v, -0.5 * v, 0]), b.base) < 1e-5, `${id} ${hand}: origin at the base`);
    const len = gap(b.base, b.tip), axis = [0, 1, 2].map((r) => (b.tip[r] - b.base[r]) / len);
    assert.ok(Math.abs(axis[0] * m[4] + axis[1] * m[5] + axis[2] * m[6] - 1) < 1e-6, `${id} ${hand}: long axis along the blade`);
  }
  // the default is the right hand, as before
  const bones = bonesOf(copy(base));
  assert.deepEqual(Attack.swordMatrix(rig, bones, WEAPONS.broadsword, v), Attack.swordMatrix(rig, bones, WEAPONS.broadsword, v, undefined, "right"));
});

test("overhead_aim_is_the_same_for_either_hand", () => {
  const w = WEAPONS.broadsword;
  for (const kind of KINDS) for (const variant of ["slash", "sweep", "stab"]) for (const h of [0.3, 0.9, 1.5]) {
    const left = swingOf("broadsword", kind, variant, 0, "left"), twin = swingOf("broadsword", kind, Attack.mirrorVariant(variant));
    assert.equal(Attack.aimPitch(left, w, h, rig), Attack.aimPitch(twin, w, h, rig), `${kind} ${variant} at ${h}`);
  }
  // the dagger's hook-stabs (bisected from the stroke's own spot, which
  // differs by side): a left one aims as its right twin
  const d = WEAPONS.dagger;
  for (const kind of KINDS) for (const variant of ["hook-stab-left", "hook-stab-right"]) for (const h of [0.3, 0.9, 1.5]) {
    const left = swingOf("dagger", kind, variant, 0, "left"), twin = swingOf("dagger", kind, Attack.mirrorVariant(variant));
    assert.equal(Attack.aimPitch(left, d, h, rig), Attack.aimPitch(twin, d, h, rig), `dagger ${kind} ${variant} at ${h}`);
  }
  // asking for a left swing first does not poison the right's table
  const fresh = () => Rig.build(fixture.anatomy, fixture.voxel_mm);
  for (const variant of ["slash", "sweep", "stab"]) {
    const r1 = fresh(), r2 = fresh();
    Attack.aimPitch(swingOf("broadsword", "light", variant, 0, "left"), w, 0.9, r1);
    const right = swingOf("broadsword", "light", variant);
    assert.equal(Attack.aimPitch(right, w, 0.9, r1), Attack.aimPitch(right, w, 0.9, r2), variant);
  }
});

test("mirrorVariant_swaps_only_side_names", () => {
  const pairs = [["sweep", "backhand"], ["hook-stab-right", "hook-stab-left"], ["jab-right", "jab-left"]];
  for (const [a, b] of pairs) { assert.equal(Attack.mirrorVariant(a), b); assert.equal(Attack.mirrorVariant(b), a); }
  for (const v of ["slash", "stab", "chop", "lunge", "thrust", "plunge", "draw-stab", "jab", "cross", "hook-left", "hook-right", "hammer"]) assert.equal(Attack.mirrorVariant(v), v);
});

test("fistHand_uses_the_hand_that_is_left", () => {
  const both = { left: true, right: true }, onlyL = { left: true, right: false }, onlyR = { left: false, right: true };
  assert.equal(Attack.fistHand("light"), "left");
  assert.equal(Attack.fistHand("heavy"), "right");
  assert.equal(Attack.fistHand("light", both), "left");
  assert.equal(Attack.fistHand("heavy", both), "right");
  for (const kind of KINDS) {
    assert.equal(Attack.fistHand(kind, onlyL), "left", `${kind} with only the left`);
    assert.equal(Attack.fistHand(kind, onlyR), "right", `${kind} with only the right`);
  }
  // wield takes the fist from the grasp and names the punch by its hand
  const punch = (kind, variant, grasp) => Attack.wield(Attack.start(attack(0, 100, 120, 160), kind, variant, 0), GLOVES, { grasp });
  assert.equal(punch("heavy", "jab", onlyL).hand, "left");
  assert.equal(punch("heavy", "jab", onlyL).variant, "jab", "a left straight is a jab");
  assert.equal(punch("light", "jab", onlyR).variant, "cross", "a right straight is a cross");
  assert.equal(punch("light", "hook-left", onlyR).variant, "hook-right");
  assert.equal(punch("heavy", "jab").variant, "cross", "with no grasp given, as before");
  assert.equal(punch("light", "cross").variant, "jab");
});

test("canSwing_takes_the_hand", () => {
  const S = WEAPONS.broadsword, onlyL = { left: true, right: false }, onlyR = { left: false, right: true }, both = { left: true, right: true }, none = { left: false, right: false };
  assert.equal(Attack.canSwing(S, "light", onlyL, "left"), true, "a sword in the left hand with the left grasping");
  assert.equal(Attack.canSwing(S, "light", onlyL, "right"), false, "a sword in the right hand with only the left grasping");
  assert.equal(Attack.canSwing(S, "light", onlyL), false, "the right hand by default");
  assert.equal(Attack.canSwing(S, "heavy", onlyR), true);
  for (const kind of KINDS) {
    assert.equal(Attack.canSwing(GLOVES, kind, onlyL), true, `fists ${kind} with the left`);
    assert.equal(Attack.canSwing(GLOVES, kind, onlyR), true, `fists ${kind} with the right`);
    assert.equal(Attack.canSwing(GLOVES, kind, none), false);
    assert.equal(Attack.canSwing(S, kind, none, "left"), false);
  }
  assert.equal(Attack.canSwing(WEAPONS.spear, "light", both), true);
  assert.equal(Attack.canSwing(WEAPONS.spear, "light", onlyR), false, "two hands for the spear");
  assert.equal(Attack.canSwing(WEAPONS.spear, "light", onlyL), false);
});

test("swings_name_their_hand", () => {
  // every style has a hand; the spear is never mirrored
  assert.equal(swingOf("broadsword", "light", "slash").hand, "right");
  assert.equal(swingOf("dagger", "light", "stab", 0, "left").hand, "left");
  const spear = Attack.wield(Attack.start(attack(0, 200, 150, 300), "light", "thrust", 0), WEAPONS.spear, { hand: "left" });
  assert.equal(spear.hand, "right");
  // Overhead.beginSwing takes the hand from `held.hand` (absent: the right)
  const begin = (held, grasp) => Overhead.beginSwing(held, "light", "sweep", 1000, false, { feet: 0, over: false, pitch: 0 }, rig, grasp);
  const held = { def: ATTACKS["broadsword/light"], row: WEAPONS.broadsword, weapon: "broadsword" };
  assert.equal(begin(held).hand, "right");
  assert.equal(begin({ ...held, hand: "left" }).hand, "left");
  assert.equal(begin({ ...held, hand: "left" }).variant, "sweep", "the variant the player asked for");
  const fists = { def: attack(0, 100, 120, 160), row: GLOVES, weapon: "gloves" };
  assert.equal(begin(fists, { left: false, right: true }).hand, "right", "the one fist there is");
  assert.equal(begin(fists).hand, "left");
});

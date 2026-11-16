// Hands (main.js's decisions about hands): which hands are on a body, how
// a bare punch eases from the hanging arms, which wrist H takes and the
// blow's path through it.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";
import { rig as pinRig } from "../tools/record-strike-lines.mjs";
import { loneBlend } from "./one-item-pins.mjs";

load(["hands.js"]);
const { Hands } = window;

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };

test("counts_counts_each_hands_voxels", () => {
  const vox = (parts) => parts.map((part) => ({ part }));
  assert.deepEqual(Hands.counts(vox([0, 3, 5, 5, 7, 7, 7]), 5, 7), [2, 3]);
  assert.deepEqual(Hands.counts(vox([0, 3]), 5, 7), [0, 0]);
});

test("a_hand_is_there_while_half_of_it_is", () => {
  assert.equal(Hands.there(45, 45), true);
  assert.equal(Hands.there(23, 45), true);
  assert.equal(Hands.there(22, 45), false, "a sliver on a stump is no hand");
  assert.equal(Hands.there(0, 45), false);
  // a rig without the part: nothing to hide
  assert.equal(Hands.there(0, 0), true);
});

test("a_punch_goes_on_only_while_its_own_fist_grasps", () => {
  // a left punch (gloved or bare), the left grasp lost, the right fine: lost
  assert.equal(Hands.goesOn("fists", "left", { left: false, right: true }, true), false);
  assert.equal(Hands.goesOn("fists", "left", { left: true, right: false }, true), true);
  assert.equal(Hands.goesOn("fists", "right", { left: true, right: false }, true), false);
  // a sword in the right hand, the left grasp lost: kept (canSwing's word)
  assert.equal(Hands.goesOn("blade", "right", { left: false, right: true }, true), true);
  assert.equal(Hands.goesOn("blade", "right", { left: true, right: false }, false), false);
});

test("hang_keeps_an_arm_that_does_not_work_out_of_the_guard", () => {
  const motion = { "upper-right-arm": Float64Array.from([1, 2, 3]), "upper-left-arm": Float64Array.from([4, 5, 6]), torso: Float64Array.from([0, 0, 0]) };
  const kept = Hands.keep(motion, {});
  const posed = { "upper-right-arm": Float64Array.from([30, -17, -33]), "upper-left-arm": Float64Array.from([80, 1, 2]), torso: Float64Array.from([5, 0, 0]) };
  Hands.hang(posed, kept, [true, false]);
  assert.deepEqual(Array.from(posed["upper-right-arm"]), [1, 2, 3], "the right arm hangs as motion has it");
  assert.deepEqual(Array.from(posed["upper-left-arm"]), [80, 1, 2], "the working left arm keeps its pose");
  assert.deepEqual(Array.from(posed.torso), [5, 0, 0]);
  Hands.hang(posed, kept, [true, true]);
  assert.deepEqual(Array.from(posed["upper-right-arm"]), [1, 2, 3]);
});

test("a_bare_punch_rises_from_the_hanging_arms_and_comes_back", () => {
  assert.equal(Hands.bareWeight(null), 0);
  assert.equal(Hands.bareWeight({ stage: "windup", u: 0 }), 0);
  assert.ok(near(Hands.bareWeight({ stage: "windup", u: 0.5 }), 0.5));
  assert.equal(Hands.bareWeight({ stage: "windup", u: 1 }), 1);
  assert.equal(Hands.bareWeight({ stage: "hold", u: 0.3 }), 1);
  assert.equal(Hands.bareWeight({ stage: "active", u: 0.4 }), 1);
  assert.equal(Hands.bareWeight({ stage: "recover", u: 0 }), 1);
  assert.equal(Hands.bareWeight({ stage: "recover", u: 1 }), 0);
  assert.equal(Hands.bareWeight({ stage: "done", u: 1 }), 0);
  // continuous across the stages' ends: no pop
  for (let u = 0; u <= 1; u += 0.05) {
    const w = Hands.bareWeight({ stage: "windup", u }), r = Hands.bareWeight({ stage: "recover", u });
    assert.ok(w >= 0 && w <= 1 && r >= 0 && r <= 1);
  }
});

test("ease_blends_the_punch_joints_and_leaves_the_rest", () => {
  const hang = { torso: Float64Array.from([0, 0, 0]), "upper-right-arm": Float64Array.from([0, 0, 0]), "left-thigh": Float64Array.from([5]) };
  const kept = Hands.keep(hang, {});
  const posed = { torso: Float64Array.from([10, 4, 0]), "upper-right-arm": Float64Array.from([80, -20, 30]), "left-thigh": Float64Array.from([9]) };
  Hands.ease(posed, kept, 0.25);
  assert.deepEqual(Array.from(posed.torso), [2.5, 1, 0]);
  assert.deepEqual(Array.from(posed["upper-right-arm"]), [20, -5, 7.5]);
  assert.deepEqual(Array.from(posed["left-thigh"]), [9], "not a punch joint");
  // weight 0 is the hanging arm exactly, weight 1 the pose
  const again = { torso: Float64Array.from([10, 4, 0]) };
  assert.deepEqual(Array.from(Hands.ease({ torso: Float64Array.from([10, 4, 0]) }, kept, 0).torso), [0, 0, 0]);
  assert.deepEqual(Array.from(Hands.ease(again, kept, 1).torso), [10, 4, 0]);
});

test("H_takes_the_right_hand_then_the_left", () => {
  assert.equal(Hands.target(true, true), "right");
  assert.equal(Hands.target(true, false), "right");
  assert.equal(Hands.target(false, true), "left");
  assert.equal(Hands.target(false, false), null);
});

// a blow's samples: the travel (first to last middle), the blade direction
const middle = (s) => s.base.map((v, k) => (v + s.tip[k]) / 2);
function shape(samples) {
  const travel = unit(sub(middle(samples[samples.length - 1]), middle(samples[0])));
  const blade = unit(sub(samples[0].tip, samples[0].base));
  return { travel, blade };
}

test("H_blow_crosses_a_hanging_wrist_level_from_outside", () => {
  // a right forearm hanging at the body's right (the body's centre at x 0)
  const centre = [0, 0, 0], elbow = [-0.25, 1.1, 0], wrist = [-0.25, 0.85, 0], a = [0, -1, 0];
  const s = Hands.blow(wrist, elbow, centre, 0.9, 12);
  assert.equal(s.length, 12);
  const { travel, blade } = shape(s);
  assert.ok(near(travel[1], 0, 1e-9), "level");
  assert.ok(travel[0] > 0.99, "inward, toward the centre line");
  assert.ok(near(dot(blade, a), 0, 1e-9) && near(dot(blade, travel), 0, 1e-9), "across forearm and travel");
  assert.ok(near(Math.hypot(...sub(s[0].tip, s[0].base)), 0.9, 1e-9), "the blade's length");
  // the cut point (just short of the wrist, in the forearm: the whole hand
  // leaves) is on the swept sheet, between the first and last samples, at
  // AT of the blade
  const cut = [wrist[0], wrist[1] + Hands.WRIST_BACK, wrist[2]];
  const m0 = middle(s[0]), m1 = middle(s[s.length - 1]);
  assert.ok(m0[0] < cut[0] && m1[0] > cut[0], "starts outside, ends past it");
  const at = (k) => s[k].base.map((v, j) => v + (s[k].tip[j] - v) * Hands.AT);
  assert.ok(near(at(0)[1], cut[1], 1e-9) && near(at(0)[2], cut[2], 1e-9));
  assert.ok(near(at(0)[0], cut[0] + Hands.FROM, 1e-9) && near(at(11)[0], cut[0] + Hands.TO, 1e-9));
});

test("H_blow_crosses_a_forearm_held_forward_with_an_upright_blade", () => {
  // a left forearm held forward (−z) at the body's left (+x)
  const centre = [0, 0, 0], elbow = [0.25, 1.1, 0], wrist = [0.25, 1.1, -0.28];
  const s = Hands.blow(wrist, elbow, centre, 0.9, 12);
  const { travel, blade } = shape(s);
  assert.ok(near(travel[1], 0, 1e-9) && travel[0] < -0.99, "level, inward");
  assert.ok(Math.abs(blade[1]) > 0.99, "upright");
});

test("H_blow_points_the_blade_away_from_the_body", () => {
  const centre = [0, 0, 0];
  const away = (s) => Math.hypot(s.tip[0], s.tip[2]) - Math.hypot(s.base[0], s.base[2]);
  // a forearm held forward and out at an angle (a walking body, the spear's carry)
  const angled = Hands.blow([-0.19, 0.98, 0.1], [-0.27, 1.19, 0.007], centre, 0.9, 12);
  for (const s of angled) assert.ok(away(s) > 0, "the tip end further from the centre line");
  // held forward, the blade upright: tip up
  const forward = Hands.blow([0.25, 1.1, -0.28], [0.25, 1.1, 0], centre, 0.9, 12);
  for (const s of forward) assert.ok(s.tip[1] > s.base[1]);
  // the long end beyond the wrist: AT of the blade from the base
  assert.ok(Hands.AT < 0.5);
});

test("H_blow_with_no_forearm_is_null", () => {
  assert.equal(Hands.blow([0, 1, 0], [0, 1, 0], [0, 0, 0], 0.9, 12), null);
});

// ---- grips (Q) ----

test("gripPress_asks_for_the_next_grip_only_when_it_may", () => {
  const both = { left: true, right: true }, rightOnly = { left: false, right: true };
  assert.deepEqual(Hands.gripPress(2, { swinging: false, locked: false, grasp: both }), { send: 2 });
  assert.deepEqual(Hands.gripPress(1, { swinging: false, locked: false, grasp: both }), { send: 1 });
  // during a swing or its recovery: a notice, nothing sent
  assert.deepEqual(Hands.gripPress(2, { swinging: true, locked: false, grasp: both }), { notice: "finish the swing first" });
  assert.deepEqual(Hands.gripPress(1, { swinging: true, locked: false, grasp: both }), { notice: "finish the swing first" });
  // one grasping hand: two hands cannot be asked for; one hand still can
  assert.deepEqual(Hands.gripPress(2, { swinging: false, locked: false, grasp: rightOnly }), { notice: "needs both hands" });
  assert.deepEqual(Hands.gripPress(2, { swinging: false, locked: false, grasp: { left: true, right: false } }), { notice: "needs both hands" });
  assert.deepEqual(Hands.gripPress(1, { swinging: false, locked: false, grasp: rightOnly }), { send: 1 });
  // one grip (the dagger, the gloves, nothing held), or locked: nothing
  assert.equal(Hands.gripPress(null, { swinging: false, locked: false, grasp: both }), null);
  assert.equal(Hands.gripPress(null, { swinging: true, locked: false, grasp: both }), null);
  assert.equal(Hands.gripPress(2, { swinging: false, locked: true, grasp: both }), null);
  assert.equal(Hands.gripPress(2, { swinging: true, locked: true, grasp: both }), null);
});

test("gripChange_names_the_new_grip_of_the_same_item", () => {
  const one = { id: 7, weapon: "broadsword", hands: 1, hand: "right" }, two = { ...one, hands: 2 };
  assert.equal(Hands.gripChange(one, two), "two hands");
  assert.equal(Hands.gripChange(two, one), "one hand");
  assert.equal(Hands.gripChange(two, { ...one, hand: "left" }), "one hand", "a lost right hand: kept in the left");
  assert.equal(Hands.gripChange(one, one), null);
  assert.equal(Hands.gripChange(one, { ...two, id: 8 }), null, "another item (a swap)");
  assert.equal(Hands.gripChange(null, two), null);
  assert.equal(Hands.gripChange(two, null), null);
});

test("secondHand_by_style", () => {
  assert.equal(Hands.secondHand("spear"), "twoHands");
  assert.equal(Hands.secondHand("blade2"), "offHand");
  for (const s of ["blade", "spear1", "dagger", "fists", undefined]) assert.equal(Hands.secondHand(s), null, String(s));
});

test("carryBlend_eases_the_arms_across_a_change_of_grip_or_hand", () => {
  const pose = (v) => Object.fromEntries([...Hands.ARM_JOINTS[0], ...Hands.ARM_JOINTS[1], "torso"].map((k) => [k, Float64Array.of(v, v, v)]));
  const st = {}, sword = (grip, hand = "right") => ({ item: 1, hand, grip });
  // settled one-handed at 0
  Hands.carryBlend(st, sword(1), false, pose(0), 0);
  // the grip changes: from 0 toward 10 over CARRY_BLEND_MS
  let a = Hands.carryBlend(st, sword(2), false, pose(10), 1000);
  assert.equal(a["upper-right-arm"][0], 0, "starts where it was");
  assert.equal(a.torso[0], 10, "the waist is not eased");
  a = Hands.carryBlend(st, sword(2), false, pose(10), 1000 + Hands.CARRY_BLEND_MS / 2);
  assert.ok(near(a["upper-right-arm"][0], 5) && near(a["lower-left-arm"][2], 5), "halfway");
  a = Hands.carryBlend(st, sword(2), false, pose(10), 1000 + Hands.CARRY_BLEND_MS);
  assert.equal(a["right-hand"][1], 10, "there at the end");
  // a change mid-blend starts from what was shown
  Hands.carryBlend(st, sword(1), false, pose(0), 2000);
  const mid = Hands.carryBlend(st, sword(1), false, pose(0), 2000 + Hands.CARRY_BLEND_MS / 2)["upper-right-arm"][0];
  assert.ok(near(mid, 5));
  a = Hands.carryBlend(st, sword(2), false, pose(10), 2100);
  assert.ok(near(a["upper-right-arm"][0], mid), "from the pose last shown");
  Hands.carryBlend(st, sword(2), false, pose(10), 2100 + Hands.CARRY_BLEND_MS);
  // the holding hand changes (a lost right hand): eased too
  a = Hands.carryBlend(st, sword(1, "left"), false, pose(0), 3000);
  assert.equal(a["upper-left-arm"][0], 10);
  Hands.carryBlend(st, sword(1, "left"), false, pose(0), 3000 + Hands.CARRY_BLEND_MS);
  // during a swing: never eased, and a swing stops a blend
  a = Hands.carryBlend(st, sword(2, "right"), true, pose(10), 4000);
  assert.equal(a["upper-right-arm"][0], 10);
  Hands.carryBlend(st, sword(1), false, pose(0), 5000);
  a = Hands.carryBlend(st, sword(1), true, pose(0), 5010);
  assert.equal(a["upper-right-arm"][0], 0);
  // another item (a swap), or nothing carried: not eased
  a = Hands.carryBlend(st, { item: 2, hand: "right", grip: 2 }, false, pose(10), 6000);
  assert.equal(a["upper-right-arm"][0], 10);
  a = Hands.carryBlend(st, null, false, pose(0), 7000);
  assert.equal(a["upper-right-arm"][0], 0);
  a = Hands.carryBlend(st, { item: 2, hand: "right", grip: 1 }, false, pose(10), 8000);
  assert.equal(a["upper-right-arm"][0], 10, "taken up from nothing: at once");
  // the first frame of a body: nothing to ease from
  a = Hands.carryBlend({}, sword(2), false, pose(3), 0);
  assert.equal(a["upper-right-arm"][0], 3);
});

// (3D-1: one record per hand; `carried` a list of { item, hand, grip, paired })
const armPose = (l, r) => Object.fromEntries([...Hands.ARM_JOINTS[0].map((k) => [k, Float64Array.of(l, l, l)]), ...Hands.ARM_JOINTS[1].map((k) => [k, Float64Array.of(r, r, r)]), ["torso", Float64Array.of(0, 0, 0)]]);
const SWORD_R = (o = {}) => ({ item: 1, hand: "right", grip: 1, ...o }), DAGGER_L = (o = {}) => ({ item: 2, hand: "left", grip: 1, ...o });

test("each_hand_eases_its_own_change", () => {
  const st = {}, B = Hands.CARRY_BLEND_MS;
  Hands.carryBlend(st, [DAGGER_L({ paired: true }), SWORD_R({ paired: true })], false, armPose(0, 0), 0);
  // the right's grip key changes (a carry change for it alone): only the right arm eases
  let a = Hands.carryBlend(st, [DAGGER_L({ paired: true }), SWORD_R({ paired: false })], false, armPose(0, 10), 1000);
  assert.equal(a["upper-right-arm"][0], 0, "the right starts where it was");
  a = Hands.carryBlend(st, [DAGGER_L({ paired: true }), SWORD_R({ paired: false })], false, armPose(0, 10), 1000 + B / 2);
  assert.ok(near(a["upper-right-arm"][0], 5), "halfway");
  // the left changes while the right still eases: each on its own clock
  a = Hands.carryBlend(st, [DAGGER_L({ paired: false }), SWORD_R({ paired: false })], false, armPose(20, 10), 1000 + B / 2 + 1);
  assert.equal(a["upper-left-arm"][0], 0, "the left starts where it was");
  assert.ok(a["upper-right-arm"][0] > 5 && a["upper-right-arm"][0] < 10, "the right goes on");
  a = Hands.carryBlend(st, [DAGGER_L({ paired: false }), SWORD_R({ paired: false })], false, armPose(20, 10), 1000 + B);
  assert.equal(a["upper-right-arm"][0], 10, "the right there");
  assert.ok(a["lower-left-arm"][1] > 0 && a["lower-left-arm"][1] < 20, "the left still easing");
  a = Hands.carryBlend(st, [DAGGER_L({ paired: false }), SWORD_R({ paired: false })], false, armPose(20, 10), 1001 + B * 1.5);
  assert.equal(a["left-hand"][0], 20, "the left there");
  // a swing stops both, and starts none
  Hands.carryBlend(st, [DAGGER_L({ paired: true }), SWORD_R({ paired: true })], false, armPose(0, 0), 3000);
  a = Hands.carryBlend(st, [DAGGER_L({ paired: true }), SWORD_R({ paired: true })], true, armPose(0, 0), 3010);
  assert.equal(a["upper-right-arm"][0], 0);
  assert.equal(a["upper-left-arm"][0], 0);
  // the waist is never eased
  assert.equal(a.torso[0], 0);
});

test("taking_a_second_item_eases_the_first_to_the_side", () => {
  const st = {}, B = Hands.CARRY_BLEND_MS;
  // a sword alone, settled
  Hands.carryBlend(st, [SWORD_R()], false, armPose(0, 0), 0);
  Hands.carryBlend(st, [SWORD_R()], false, armPose(0, 0), 500);
  // the dagger taken in the left: the sword's arm eases to its side carry,
  // the dagger's arm takes its pose at once (an item new to that hand)
  let a = Hands.carryBlend(st, [DAGGER_L({ paired: true }), SWORD_R({ paired: true })], false, armPose(7, 10), 1000);
  assert.equal(a["upper-right-arm"][0], 0, "the sword's arm starts where it was");
  assert.equal(a["upper-left-arm"][0], 7, "the new item's arm at once");
  a = Hands.carryBlend(st, [DAGGER_L({ paired: true }), SWORD_R({ paired: true })], false, armPose(7, 10), 1000 + B / 2);
  assert.ok(near(a["upper-right-arm"][0], 5), "halfway");
  assert.equal(a["upper-left-arm"][0], 7);
  a = Hands.carryBlend(st, [DAGGER_L({ paired: true }), SWORD_R({ paired: true })], false, armPose(7, 10), 1000 + B);
  assert.equal(a["upper-right-arm"][0], 10, "at the side");
});

test("losing_the_second_eases_it_back", () => {
  const st = {}, B = Hands.CARRY_BLEND_MS;
  Hands.carryBlend(st, [DAGGER_L({ paired: true }), SWORD_R({ paired: true })], false, armPose(7, 10), 0);
  // the dagger put down (or its hand lost): the sword eases back to its lone carry
  let a = Hands.carryBlend(st, [SWORD_R()], false, armPose(0, 0), 1000);
  assert.equal(a["upper-right-arm"][0], 10, "the sword's arm starts at the side");
  assert.equal(a["upper-left-arm"][0], 0, "the emptied hand's arm is not eased");
  a = Hands.carryBlend(st, [SWORD_R()], false, armPose(0, 0), 1000 + B / 2);
  assert.ok(near(a["upper-right-arm"][0], 5), "halfway back");
  a = Hands.carryBlend(st, [SWORD_R()], false, armPose(0, 0), 1000 + B);
  assert.equal(a["upper-right-arm"][0], 0, "back in the lone carry");
  // a lone item's blend as before this stage (recorded at ced5c11 by
  // one-item-pins.mjs: never re-record), the entry itself or a one-entry list
  assert.equal(loneBlend(pinRig), "8f0cc0a97bdec0351c0756a7676bda5a78fd682c");
  assert.equal(loneBlend(pinRig, true), "8f0cc0a97bdec0351c0756a7676bda5a78fd682c", "a one-entry list");
  // and a lone item from here on is as before: one entry, or the entry itself
  const one = {}, two = {};
  for (const [t, grip, v] of [[0, 1, 0], [2000, 2, 10], [2000 + B / 3, 2, 10], [2000 + B, 2, 10], [4000, 1, 3]]) {
    const x = Hands.carryBlend(one, SWORD_R({ grip }), false, armPose(v, v), t), y = Hands.carryBlend(two, [SWORD_R({ grip })], false, armPose(v, v), t);
    assert.deepEqual(Object.fromEntries(Object.entries(y).map(([k, w]) => [k, Array.from(w)])), Object.fromEntries(Object.entries(x).map(([k, w]) => [k, Array.from(w)])));
  }
});

test("blow_keeps_its_short_end_short_with_both_hands_on_a_handle", () => {
  const wrist = [-0.03, 1.06, 3.05], elbow = [-0.1, 1.12, 2.8], centre = [0, 0, 2.8];
  const wide = Hands.blow(wrist, elbow, centre, 0.9, 12), held = Hands.blow(wrist, elbow, centre, 0.9, 12, Hands.AT_HELD);
  const len = (s) => Math.hypot(...s.tip.map((v, j) => v - s.base[j]));
  for (let k = 0; k < 12; k++) {
    assert.ok(near(len(held[k]), 0.9, 1e-9), "the same blade");
    // the same line through the same cut point, the base nearer it
    const cutW = wide[k].base.map((v, j) => v + (wide[k].tip[j] - v) * Hands.AT), cutH = held[k].base.map((v, j) => v + (held[k].tip[j] - v) * Hands.AT_HELD);
    assert.ok(near(Math.hypot(...cutW.map((v, j) => v - cutH[j])), 0, 1e-9));
  }
  assert.ok(Hands.AT_HELD * 0.9 < 0.05, "the short end stops within 5 cm of the cut");
});

test("gripSettled_waits_for_the_holds_or_the_time", () => {
  const p = { grip: 2, item: 1, since: 1000 };
  const one = { id: 1, weapon: "broadsword", hands: 1, hand: "right" };
  assert.equal(Hands.gripSettled(null, one, 0), true, "nothing asked");
  assert.equal(Hands.gripSettled(p, one, 1100), false, "the holds still say one hand");
  assert.equal(Hands.gripSettled(p, { ...one, hands: 2 }, 1100), true, "confirmed");
  assert.equal(Hands.gripSettled(p, { ...one, id: 9 }, 1100), true, "another item");
  assert.equal(Hands.gripSettled(p, null, 1100), true, "nothing held");
  assert.equal(Hands.gripSettled(p, one, 1000 + Hands.GRIP_WAIT_MS - 1), false);
  assert.equal(Hands.gripSettled(p, one, 1000 + Hands.GRIP_WAIT_MS), true, "given up after GRIP_WAIT_MS");
  assert.equal(Hands.gripSettled({ grip: 1, item: 1, since: 0 }, one, 10), true);
});

test("swingCarried_follows_the_swings_own_grip", () => {
  const row1 = { id: "spear-1h" }, row2 = { id: "spear" }, sword = { id: "broadsword" };
  const twoNow = { held: { id: 1, weapon: "broadsword", hands: 2 }, row: sword, grip: 2, hand: "right", model: "broadsword", second: "offHand" };
  // a one-handed swing still running after the holds said two: no off hand
  const s1 = { weapon: "broadsword", grip: 1, row: sword, style: "blade", model: "broadsword" };
  const c = Hands.swingCarried(twoNow, s1);
  assert.equal(c.grip, 1);
  assert.equal(c.second, null);
  assert.equal(c.held, twoNow.held);
  // the reverse: a two-handed swing after the holds said one
  const oneNow = { ...twoNow, held: { ...twoNow.held, hands: 1 }, grip: 1, second: null };
  const s2 = { weapon: "broadsword", grip: 2, row: sword, style: "blade2", model: "broadsword" };
  assert.equal(Hands.swingCarried(oneNow, s2).second, "offHand");
  // the spear: the swing's shape row and model
  const spear2 = { held: { id: 5, weapon: "spear", hands: 2 }, row: row2, grip: 2, hand: "right", model: "spear", second: "twoHands" };
  const sp1 = Hands.swingCarried(spear2, { weapon: "spear", grip: 1, row: row1, style: "spear1", model: "spear-1h" });
  assert.equal(sp1.row, row1);
  assert.equal(sp1.model, "spear-1h");
  assert.equal(sp1.second, null);
  // the same grip, another weapon, no swing, nothing carried, a fist: as carried
  assert.equal(Hands.swingCarried(twoNow, s2), twoNow);
  assert.equal(Hands.swingCarried(twoNow, { ...s1, weapon: "fist" }), twoNow);
  assert.equal(Hands.swingCarried(twoNow, null), twoNow);
  assert.equal(Hands.swingCarried(null, s1), null);
  assert.equal(Hands.swingCarried(twoNow, { ...s1, grip: undefined }), twoNow);
});

// ---- the tired carry (stage 3C Task 5) ----
load(["mat.js", "rig.js", "ik.js"]);
const { Rig } = window;
const ROWS = [
  ["head", "neck", [0, 120, -15]], ["neck", "torso", [0, 390, 0]], ["torso", "hips", [0, 105, 0]],
  ["hips", null, [0, 952, 0]],
  ["upper-left-arm", "torso", [195, 330, 0]], ["lower-left-arm", "upper-left-arm", [45, -255, -15]],
  ["left-hand", "lower-left-arm", [45, -240, 15]], ["left-fingers", "left-hand", [15, -105, 0]],
  ["upper-right-arm", "torso", [-195, 330, 0]], ["lower-right-arm", "upper-right-arm", [-45, -255, -15]],
  ["right-hand", "lower-right-arm", [-45, -240, 15]], ["right-fingers", "right-hand", [-15, -105, 0]],
  ["left-leg", "hips", [90, -45, 0]], ["left-foot", "left-leg", [15, -810, -15]],
  ["right-leg", "hips", [-90, -45, 0]], ["right-foot", "right-leg", [-15, -810, -15]],
];
const rig = Rig.build(ROWS.map(([id, parent, pivot]) => ({ id, parent, pivot })), 15);
const handAt = (a, side) => {
  const m = Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, a), i = rig.parts.findIndex((p) => p.id === `${side}-hand`);
  return [m[16 * i + 12], m[16 * i + 13], m[16 * i + 14]];
};
// a sword carried before the body: the arm forward and the elbow bent
const carrying = (side, torsoBend = 0) => {
  const a = Rig.zero(rig);
  a[`upper-${side}-arm`].set([35, 10, 0]);
  a[`lower-${side}-arm`].set([70]);
  a[`${side}-hand`].set([10, 0]);
  a.torso.set([0, torsoBend, 0]);
  return a;
};

test("the_carried_hand_hangs_lower_when_tired", () => {
  assert.equal(Hands.carryLow(null), 0);
  assert.equal(Hands.carryLow({ phase: 0.3, depth: 0.05, sag: 0, gasp: 0 }), 0, "fresh: nothing");
  assert.ok(near(Hands.carryLow({ depth: 1, sag: 1, gasp: 0 }), 0.08), "full sag: 80 mm");
  assert.ok(near(Hands.carryLow({ depth: 1, sag: 0.5, gasp: 0 }), 0.04));
  assert.ok(near(Hands.carryLow({ depth: 1, sag: 1, gasp: 1 }), Hands.GASP_LOW), "gasping: the low carry");
  assert.ok(Hands.carryLow({ depth: 1, sag: 1, gasp: 0.5 }) > 0.08);
  // the arm that carries
  assert.equal(Hands.carrySide("blade", "left"), "left");
  assert.equal(Hands.carrySide("blade", "right"), "right");
  assert.equal(Hands.carrySide("spear1", "left"), "left");
  assert.equal(Hands.carrySide("spear", "left"), "right");
  assert.equal(Hands.carrySide("blade2", "left"), "right");
  assert.equal(Hands.carrySide("fists", "right"), null);
  // lowered: the hand that much lower, either side, upright or the chest
  // bent forward; the other arm and the forearm untouched; in the limits
  for (const side of ["right", "left"]) for (const lean of [0, 25]) for (const d of [0.04, 0.08, 0.25]) {
    const a = carrying(side, lean), was = handAt(a, side), fore = Array.from(a[`lower-${side}-arm`]);
    const other = side === "right" ? "left" : "right", otherWas = Array.from(a[`upper-${other}-arm`]);
    Hands.lower(rig, a, side, d);
    const now = handAt(a, side);
    // (bent forward, the gasp's 0.25 m is more than the arm hangs below
    // the shoulder: it hangs as low as it reaches, straight down)
    if (lean > 0 && d > 0.2) assert.ok(was[1] - now[1] > 0.12 && was[1] - now[1] < d, `${side} lean ${lean} by ${d}: as low as it reaches, ${(was[1] - now[1]).toFixed(4)}`);
    else assert.ok(Math.abs(was[1] - now[1] - d) <= 0.002, `${side} lean ${lean} by ${d}: ${(was[1] - now[1]).toFixed(4)}`);
    assert.deepEqual(Array.from(a[`lower-${side}-arm`]), fore);
    assert.deepEqual(Array.from(a[`upper-${other}-arm`]), otherWas);
    rig.joints[`upper-${side}-arm`].dofs.forEach((q, k) => assert.ok(a[`upper-${side}-arm`][k] >= q.lo && a[`upper-${side}-arm`][k] <= q.hi));
  }
  // nothing asked, not a bit changed
  for (const d of [0, -1, NaN, undefined]) {
    const a = carrying("right"), was = Array.from(a["upper-right-arm"]);
    Hands.lower(rig, a, "right", d);
    assert.deepEqual(Array.from(a["upper-right-arm"]), was, `${d}`);
  }
  const a = carrying("right"), was = Array.from(a["upper-right-arm"]);
  Hands.lower(rig, a, null, 0.08);
  assert.deepEqual(Array.from(a["upper-right-arm"]), was, "no side (the fists)");
});

// Hands (main.js's decisions about hands): which hands are on a body, how
// a bare punch eases from the hanging arms, which wrist H takes and the
// blow's path through it.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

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

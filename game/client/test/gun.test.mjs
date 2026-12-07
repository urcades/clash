// Firearms (ranged, part 3, slice 1; gun.js): the gun held, its rounds
// loaded and spare, the round's mass and drag, the speed it leaves at, the
// recoil (kick by the body's muscle, two hands steadier, settling back),
// and the pose (the gun arm straight along the look, either body the same).
import test from "node:test";
import assert from "node:assert/strict";
import { rig } from "../tools/record-strike-lines.mjs";
import { load } from "./load.mjs";

load(["bow.js", "gun.js", "net.js"]);
const { Gun, Bow, Rig } = window;
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const ROOT = { pos: [0, 0, 0], yaw: 0 };
const PISTOL = { round: "round", speed_mm_s: 360000, mag: 15, spare: 30, cycle_ms: 120, kick_mrad: 60 };
const ARMS = { guns: { pistol: PISTOL }, weapons: { pistol: { weight_g: 900 }, round: { weight_g: 9 }, bow: {} } };

test("the_knob_and_its_default", () => {
  assert.equal(Gun.knobs({}).reloadMs, 2000);
  assert.equal(Gun.knobs({ "gun.reload_ms": 1500000 }).reloadMs, 1500);
});

test("the_gun_held_is_found_in_either_hand_the_right_first", () => {
  const holds = new Map([["1:0", { item: 5, weapon: "pistol" }], ["2:1", { item: 6, weapon: "bow" }]]);
  const g = Gun.held(holds, ARMS, 1);
  assert.deepEqual([g.item, g.weapon, g.hand], [5, "pistol", 0]);
  assert.equal(g.row, PISTOL);
  assert.equal(Gun.held(holds, ARMS, 2), null, "a bow is no gun");
  holds.set("1:1", { item: 7, weapon: "pistol" });
  assert.equal(Gun.held(holds, ARMS, 1).item, 7);
  assert.equal(Gun.held(holds, null, 1), null);
});

test("rounds_under_the_magazine_are_loaded_the_rest_spare_in_slot_order", () => {
  const arrows = new Map([
    [12, { kind: "quiver", bow: 9, slot: 16 }],
    [10, { kind: "quiver", bow: 9, slot: 1 }],
    [11, { kind: "quiver", bow: 9, slot: 0 }],
    [13, { kind: "quiver", bow: 8, slot: 0 }],
    [14, { kind: "stuck", at: [0, 0, 0] }],
  ]);
  const r = Gun.rounds(arrows, 9, 15);
  assert.deepEqual(r.loaded.map((q) => q.round), [11, 10]);
  assert.deepEqual(r.spare.map((q) => q.round), [12]);
  assert.equal(Gun.canReload(r, 15), true);
  assert.equal(Gun.canReload({ loaded: new Array(15), spare: [1] }, 15), false, "full");
  assert.equal(Gun.canReload({ loaded: [], spare: [] }, 15), false, "nothing spare");
});

test("a_round_is_light_and_keeps_its_speed_better_than_an_arrow_for_its_mass", () => {
  near(Gun.roundKg(ARMS, "round"), 0.009, 1e-12);
  near(Gun.roundKg({ weapons: {} }, "round"), 0.008, 1e-12);
  const k = Bow.knobs({});
  near(Gun.dragPerM(k, 0.009), Bow.dragPerM(k, 0.009) * Gun.ROUND_DRAG, 1e-12);
  assert.ok(Gun.ROUND_DRAG < 1);
});

test("the_round_leaves_at_the_guns_speed_plus_the_shooters_held_to_a_run", () => {
  assert.deepEqual(Gun.leaving([0, 0, -1], 360, [0, 0, 0]), [0, 0, -360]);
  assert.deepEqual(Gun.leaving([0, 0, -1], 360, [2, 0, 0]), [2, 0, -360]);
  const v = Gun.leaving([0, 0, -1], 360, [20, 0, 0]);
  near(v[0], 8, 1e-9);
});

test("the_kick_throws_the_look_up_and_aside_by_turns_and_settles_back", () => {
  const st = Gun.recoilNew();
  const a = Gun.shot(st, PISTOL, 1000, 1, 0), b = Gun.shot(st, PISTOL, 1000, 1, 120);
  near(a.up, 0.06, 1e-12);
  assert.ok(a.aside * b.aside < 0, "aside by turns");
  near(st.up, 0.12, 1e-12);
  let back = 0;
  for (let t = 0; t < 2000; t += 16) back += Gun.settle(st, 1000, 1, 16).up;
  near(back, -0.12, 1e-6);
  near(st.up, 0, 1e-6);
});

test("a_stronger_body_and_two_hands_kick_less_and_settle_sooner", () => {
  const weak = Gun.shot(Gun.recoilNew(), PISTOL, 700, 1, 0).up, strong = Gun.shot(Gun.recoilNew(), PISTOL, 1400, 1, 0).up;
  const two = Gun.shot(Gun.recoilNew(), PISTOL, 1000, 2, 0).up, one = Gun.shot(Gun.recoilNew(), PISTOL, 1000, 1, 0).up;
  assert.ok(strong < weak && two < one);
  assert.ok(Gun.settleMs(1400, 1) < Gun.settleMs(700, 1));
  assert.ok(Gun.settleMs(1000, 2) < Gun.settleMs(1000, 1));
});

test("the_hand_kicks_fast_and_falls_back_slowly", () => {
  const st = Gun.recoilNew();
  assert.equal(Gun.kickAt(st, 0, 1000, 1), 0, "no shot yet");
  Gun.shot(st, PISTOL, 1000, 1, 1000);
  const T = Gun.settleMs(1000, 1);
  assert.ok(Gun.kickAt(st, 1000 + 0.12 * T, 1000, 1) > 0.99);
  assert.ok(Gun.kickAt(st, 1000 + 0.5 * T, 1000, 1) > 0 && Gun.kickAt(st, 1000 + 0.5 * T, 1000, 1) < 1);
  assert.equal(Gun.kickAt(st, 1000 + T, 1000, 1), 0);
});

test("the_pose_holds_the_gun_arm_straight_out_along_the_look_for_either_side", () => {
  for (const side of ["right", "left"]) {
    for (const pitch of [0, 0.3, -0.3]) {
      const a = Rig.zero(rig), d = [0, Math.sin(pitch), -Math.cos(pitch)];
      const r = Gun.pose(rig, a, d, side, 0);
      assert.ok(r, side);
      assert.ok(r.miss < 0.08, `${side} ${pitch}: missed by ${r.miss}`);
      const m = Rig.matrices(rig, ROOT, a), palm = Bow.palmAt(rig, m, side);
      // (out ahead of the body: the look is along −z)
      const ahead = -palm[2];
      assert.ok(ahead > 0.4, `${side} ${pitch}: ${ahead}`);
      for (const id of Object.keys(rig.joints)) rig.joints[id].dofs.forEach((q, i) => assert.ok(a[id][i] >= q.lo - 1e-9 && a[id][i] <= q.hi + 1e-9, `${id} ${i}`));
    }
  }
});

test("the_pose_eases_in_and_the_kick_lifts_the_hand", () => {
  const d = [0, 0, -1];
  const none = Rig.zero(rig), half = Rig.zero(rig), full = Rig.zero(rig), kicked = Rig.zero(rig);
  Gun.pose(rig, half, d, "right", 0, 0.5);
  Gun.pose(rig, full, d, "right", 0, 1);
  Gun.pose(rig, kicked, d, "right", 1, 1);
  const at = (a) => Bow.palmAt(rig, Rig.matrices(rig, ROOT, a), "right");
  const p0 = at(none), p5 = at(half), p1 = at(full), pk = at(kicked);
  assert.ok(dist(p0, p5) > 0.02 && dist(p5, p1) > 0.02, "between");
  assert.ok(pk[1] > p1[1], "the kick lifts it");
});

test("the_arms_frame_keeps_the_guns_rows", () => {
  // (the deployed build fired nothing: the browser dropped the `guns` block,
  // so no gun was ever held and a click swung the pistol as a club)
  const msg = window.Net.decode(`arms\n${JSON.stringify({ weapons: {}, attacks: {}, materials: {}, guns: { pistol: PISTOL } })}`);
  assert.deepEqual(msg.guns, { pistol: PISTOL });
});

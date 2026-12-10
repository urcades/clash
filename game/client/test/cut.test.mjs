import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "net.js", "cut.js", "mortal.js"]);
const { Rig, Voxels, Cut, Mortal } = window;

// The real anatomy, voxel size and the server's joint order.
const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const skin = Rig.skin(rig, fixture.voxel_mm);
const VOXEL = fixture.voxel_mm / 1000;

// A vertical blade at x, from y 1 to y 2 (z 0).
const bladeAt = (x) => ({ base: [x, 1, 0], tip: [x, 2, 0] });

test("touches_only_within_reach", () => {
  const point = [0.05, 1.5, 0]; // 5 cm from the blade at x = 0
  assert.equal(Cut.touches(bladeAt(0), point, 0.02), false);
  assert.equal(Cut.touches(bladeAt(0.04), point, 0.02), true); // 1 cm
  assert.equal(Cut.touches(bladeAt(0), [], 0.02), false);
  assert.equal(Cut.touches(bladeAt(0), new Float32Array(0), 0.02), false);
  // past the tip counts by distance to the tip, not to the line
  assert.equal(Cut.touches(bladeAt(0), [0, 2.05, 0], 0.02), false);
  assert.equal(Cut.touches(bladeAt(0), [0, 2.01, 0], 0.02), true);
  // any of several points
  assert.equal(Cut.touches(bladeAt(0), [3, 3, 3, 0.01, 1.2, 0.01], 0.02), true);
});

test("first_touch_finds_where_between_frames_the_blade_met", () => {
  const point = [0.5, 1.5, 0];
  // the blade jumps from 0 to 1 in one frame: a test of the end alone misses
  assert.equal(Cut.touches(bladeAt(1), point, 0.02), false);
  const f = Cut.firstTouch(bladeAt(0), bladeAt(1), point, 0.02);
  assert.ok(f > 0.45 && f <= 0.55, `fraction ${f}`);
  assert.equal(Cut.firstTouch(bladeAt(0), bladeAt(0.4), point, 0.02), -1);
  // no previous frame: the blade where it is
  assert.equal(Cut.firstTouch(null, bladeAt(0.5), point, 0.02), 1);
  assert.equal(Cut.firstTouch(null, bladeAt(0), point, 0.02), -1);
});

test("joint_order_is_the_servers", () => {
  assert.deepEqual(Cut.JOINT_ORDER, fixture.joint_order);
});

// A pose with a few known values, an unknown key and a missing one.
function knownPose() {
  const angles = Rig.zero(rig);
  angles.torso[0] = 10.5;
  angles.torso[1] = -3;
  angles["right-knee"][0] = 45;
  angles.lift = -0.04;
  angles.bogus = Float64Array.of(77); // not the server's: never sent
  delete angles["left-foot"]; // missing: sent as 0
  angles["upper-left-arm"][2] = -12.346;
  return { pos: [1.5, 0, -2], yaw: 4, angles }; // 4 rad wraps to 4 − 2π
}
const twoSamples = [
  { base: [0.1, 1.2, -0.3], tip: [0.8, 1.25, -0.31] },
  { base: [-0.0104, 1.2, 0.5], tip: [-0.9, 1.3, 0.7] },
];

// The request for one posed target, body 2, with `pose`.
const one = (speed, charge, pose, samples, span = 400) =>
  Cut.request(1, "broadsword", "light", "stab", speed, charge, span, samples, [{ body: 2, pose }]);

test("request_has_the_server_format", () => {
  const line = Cut.request(1, "broadsword", "heavy", "backhand", 2.5, 0.75, 412.6, twoSamples, [{ body: 2, pose: knownPose() }]);
  const w = line.split(" ");
  // head, n, the samples, k, then each target: body, tag, its ints
  assert.equal(w.length, 8 + 1 + 12 + 1 + 2 + 42);
  assert.deepEqual(w.slice(0, 8), ["strike", "1", "broadsword", "heavy", "backhand", "2500", "750", "413"]);
  assert.equal(w[8], "2", "the sample count");
  const s = w.slice(9, 21).map(Number);
  assert.deepEqual(s, [100, 1200, -300, 800, 1250, -310, -10, 1200, 500, -900, 1300, 700]);
  assert.equal(w[21], "1", "the target count");
  assert.deepEqual(w.slice(22, 24), ["2", "A"]);
  const pose = w.slice(24).map(Number);
  assert.equal(pose.length, 42);
  // pos mm, yaw mrad, lift mm, pitch and roll (none given: 0)
  assert.deepEqual(pose.slice(0, 7), [1500, 0, -2000, Math.round((4 - 2 * Math.PI) * 1000), -40, 0, 0]);
  const angles = pose.slice(7);
  assert.equal(angles.length, 35);
  assert.deepEqual(angles.slice(0, 3), [1050, -300, 0]); // torso, centidegrees
  // upper-left-arm is joint 3: dofs 9..11; its twist is dof 11
  assert.equal(angles[11], -1235);
  // left-foot (joint 12, after 3+3+3+3+1+2+1+3+1+2+1+3 = 26 dofs) is missing: 0 0
  assert.deepEqual(angles.slice(26, 28), [0, 0]);
  assert.equal(angles[34], 4500); // right-knee, the last
  assert.ok(!line.includes("7700"), "an unknown joint is not sent");
  assert.ok(w.every((x) => x !== "" && x !== "-0" && !x.includes(".")), line);
});

test("request_names_several_bodies_posed_and_rigid", () => {
  const tilted = { ...knownPose(), pitch: 0.4, roll: -Math.PI }; // −π wraps to π
  const piece = { body: 1000, at: [0.5, 0.6, -0.7, 0, 0.6, 0, 0.8] };
  const w = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples,
    [{ body: 2, pose: tilted }, piece, { body: 1001, at: [0, 0, 0, 0, 0, 0, 2] }]).split(" ");
  assert.equal(w[21], "3");
  assert.deepEqual(w.slice(22, 24), ["2", "A"]);
  assert.deepEqual(w.slice(24 + 5, 24 + 7).map(Number), [400, Math.round(Math.PI * 1000)]);
  const r = 24 + 42;
  // a piece: body, R, position mm, its quaternion normalised, × 10000
  assert.deepEqual(w.slice(r, r + 9), ["1000", "R", "500", "600", "-700", "0", "6000", "0", "8000"]);
  assert.deepEqual(w.slice(r + 9), ["1001", "R", "0", "0", "0", "0", "0", "0", "10000"]);
  assert.throws(() => Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, []), /target/);
  assert.throws(() => Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples,
    [{ body: 1000, at: [0, 0, 0, 0, 0, 0, 0] }]), /quaternion/);
});

// --- the weapons tail (3B-1, call 7) ---

test("the_tail_names_a_swinging_weapon", () => {
  const targets = [{ body: 2, pose: knownPose() }, { body: 1000, at: [0, 0, 0, 0, 0, 0, 1] }];
  const plain = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets);
  const swinging = [{ body: 2, state: { attack: "heavy", chargePm: 250 } }];
  const line = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, swinging);
  // the line as before, then `w 1 2 S heavy 250`
  assert.equal(line, `${plain} w 1 2 S heavy 250`);
  // the charge held to 0..1000, whole
  const held = (pm) => Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, [{ body: 2, state: { attack: "light-2h", chargePm: pm } }]);
  assert.ok(held(1400.4).endsWith(" w 1 2 S light-2h 1000"));
  assert.ok(held(-3).endsWith(" w 1 2 S light-2h 0"));
  // only posed targets are named, each once, in the targets' order; a
  // carried one beside a swinging one is `C`
  const both = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples,
    [{ body: 1, pose: knownPose() }, ...targets],
    [{ body: 2, state: { attack: "light", chargePm: 0 } }, { body: 1000, state: { attack: "heavy", chargePm: 9 } }, { body: 1, state: "C" }, { body: 2, state: "C" }, { body: 7, state: { attack: "heavy", chargePm: 1 } }]);
  assert.ok(both.endsWith(" w 2 1 C 2 S light 0"), both.slice(-40));
  // naming only bodies that are not posed targets adds nothing
  assert.equal(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, [{ body: 1000, state: { attack: "heavy", chargePm: 9 } }]), plain);
});

test("the_tail_is_absent_when_every_weapon_is_carried", () => {
  const targets = [{ body: 2, pose: knownPose() }];
  const plain = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets);
  for (const weapons of [undefined, null, [], [{ body: 2, state: "C" }]]) {
    assert.equal(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, weapons), plain);
  }
  assert.ok(!plain.includes(" w "));
});

// --- the wind tail (3C Task 7, call 9) ---

test("no_wind_tail_at_full_wind", () => {
  const targets = [{ body: 2, pose: knownPose() }];
  const plain = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets);
  for (const winds of [undefined, null, {}, { attacker: null, bodies: [] }, { attacker: null, bodies: [[2, null]] }]) {
    assert.equal(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, undefined, winds), plain);
  }
  assert.ok(!plain.includes(" b "));
});

test("writes_the_wind_tail_after_the_weapon_tail", () => {
  const targets = [{ body: 2, pose: knownPose() }, { body: 1000, at: [0, 0, 0, 0, 0, 0, 1] }];
  const plain = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets);
  const swinging = [{ body: 2, state: { attack: "heavy", chargePm: 250 } }];
  // `b <attacker_wind> <m> {<body> <wind>}` after `w`, whole, 0..1000
  const both = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, swinging, { attacker: 300, bodies: [[2, 450]] });
  assert.equal(both, `${plain} w 1 2 S heavy 250 b 300 1 2 450`);
  // alone (every weapon carried): straight after the targets
  assert.equal(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, undefined, { attacker: 0, bodies: [] }), `${plain} b 0 0`);
  // only posed targets, once each, in the targets' order; figures held and whole
  const line = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, [{ body: 3, pose: knownPose() }, ...targets], undefined,
    { attacker: 1400, bodies: [[2, 12.6], [1000, 5], [7, 9], [3, -4], [2, 99]] });
  assert.ok(line.endsWith(" b 1000 2 3 0 2 13"), line.slice(-30));
});

test("a_full_body_beside_a_winded_one_is_written_as_1000", () => {
  const targets = [{ body: 2, pose: knownPose() }];
  const plain = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets);
  // a winded attacker, a fresh target
  assert.equal(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, undefined, { attacker: 250, bodies: [[2, null]] }), `${plain} b 250 1 2 1000`);
  // a fresh attacker, a winded target
  assert.equal(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, undefined, { attacker: null, bodies: [[2, 0]] }), `${plain} b 1000 1 2 0`);
});

// --- the hand (3D-1 Task 5, calls 1 and 2) ---

test("the_strikes_hand_is_its_last_two_words", () => {
  const targets = [{ body: 2, pose: knownPose() }];
  const plain = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets);
  // ` h <0|1>` after everything else
  assert.equal(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, undefined, undefined, "left"), `${plain} h 0`);
  assert.equal(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, undefined, undefined, 1), `${plain} h 1`);
  const swinging = [{ body: 2, state: { attack: "heavy", chargePm: 250 } }];
  assert.equal(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, swinging, { attacker: 300, bodies: [[2, 450]] }, "right"),
    `${plain} w 1 2 S heavy 250 b 300 1 2 450 h 1`);
  // no hand: byte for byte as before
  for (const hand of [undefined, null]) assert.equal(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, undefined, undefined, hand), plain);
  assert.throws(() => Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, undefined, undefined, "middle"), /hand/);
});

test("a_swinging_hand_is_an_H_entry", () => {
  const targets = [{ body: 2, pose: knownPose() }, { body: 3, pose: knownPose() }];
  const plain = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets);
  const line = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets,
    [{ body: 2, state: { hand: "left", attack: "light", chargePm: 1200 } }, { body: 3, state: "C" }]);
  assert.equal(line, `${plain} w 2 2 H 0 light 1000 3 C`);
  assert.ok(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, [{ body: 3, state: { hand: "right", attack: "heavy-1h", chargePm: 5 } }])
    .endsWith(" w 1 3 H 1 heavy-1h 5"));
});

// --- a swinging weapon's travel (3D-2 Task 6, call 7) ---

test("a_state_with_travel_is_written_as_a_v_entry", () => {
  const targets = [{ body: 2, pose: knownPose() }, { body: 1000, at: [0, 0, 0, 0, 0, 0, 1] }];
  const plain = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets);
  const travel = { base: [-3650, -420, 1210], tip: [-9810, -2140, 3320] };
  // call 7's example: `… w 1 2 V 1 heavy 0 -3650 -420 1210 -9810 -2140 3320`
  assert.equal(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, [{ body: 2, state: { hand: "right", attack: "heavy", chargePm: 0, travel } }]),
    `${plain} w 1 2 V 1 heavy 0 -3650 -420 1210 -9810 -2140 3320`);
  // the hand as a word or a number; the charge held to 0..1000; the
  // velocities whole
  assert.ok(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, [{ body: 2, state: { hand: 0, attack: "light-1h", chargePm: 1400, travel: { base: [0.4, -0.6, 1], tip: [2.5, 0, -7] } } }])
    .endsWith(" w 1 2 V 0 light-1h 1000 0 -1 1 3 0 -7"));
  // beside a carried one, and before the wind and hand tails
  const two = [{ body: 3, pose: knownPose() }, ...targets];
  assert.equal(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, two, [{ body: 3, state: "C" }, { body: 2, state: { hand: "left", attack: "light", chargePm: 0, travel } }], { attacker: 300, bodies: [[2, 450]] }, "right"),
    `${Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, two)} w 2 3 C 2 V 0 light 0 -3650 -420 1210 -9810 -2140 3320 b 300 1 2 450 h 1`);
  // a travel with no hand, or a velocity that is no number: thrown
  assert.throws(() => Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, [{ body: 2, state: { attack: "heavy", chargePm: 0, travel } }]), /hand/);
  assert.throws(() => Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, [{ body: 2, state: { hand: 1, attack: "heavy", chargePm: 0, travel: { base: [0, NaN, 0], tip: [0, 0, 0] } } }]), /travel/);
});

test("the_s_h_and_c_entries_are_written_as_before", () => {
  // today's tails (7aeb0c0), literally: a state without travel is written as it was
  const targets = [{ body: 2, pose: knownPose() }, { body: 3, pose: knownPose() }];
  const plain = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets);
  const tail = (weapons) => Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, weapons).slice(plain.length);
  assert.equal(tail([{ body: 2, state: { attack: "heavy", chargePm: 250 } }]), " w 1 2 S heavy 250");
  assert.equal(tail([{ body: 2, state: { attack: "light", chargePm: 0 } }, { body: 3, state: "C" }]), " w 2 2 S light 0 3 C");
  assert.equal(tail([{ body: 2, state: { hand: "left", attack: "light", chargePm: 1200 } }, { body: 3, state: "C" }]), " w 2 2 H 0 light 1000 3 C");
  assert.equal(tail([{ body: 3, state: { hand: "right", attack: "heavy-1h", chargePm: 5 } }]), " w 1 3 H 1 heavy-1h 5");
  assert.equal(tail([{ body: 2, state: "C" }, { body: 3, state: "C" }]), "");
  assert.equal(tail(undefined), "");
});

test("request_sends_the_span_in_whole_ms_held_to_1_2000", () => {
  const span = (ms) => one(0, 0, knownPose(), twoSamples, ms).split(" ")[7];
  assert.equal(span(400), "400");
  assert.equal(span(0.2), "1");
  assert.equal(span(-50), "1");
  assert.equal(span(5000), "2000");
  assert.throws(() => span(NaN), /span/);
});

test("request_sends_the_charge_in_thousandths", () => {
  const charge = (c) => one(0, c, knownPose(), twoSamples).split(" ")[6];
  assert.equal(charge(0), "0");
  assert.equal(charge(1), "1000");
  assert.equal(charge(0.4567), "457", "rounded");
  assert.equal(charge(0.0004), "0");
  assert.equal(charge(-0.2), "0", "held to 0..1");
  assert.equal(charge(3), "1000", "held to 0..1");
  assert.throws(() => charge(NaN), /charge/);
});

test("request_wraps_yaw_and_never_sends_a_negative_speed", () => {
  const pose = knownPose();
  pose.yaw = -Math.PI; // the same heading as +π: sent as +π
  const w = one(-3, 0, pose, twoSamples).split(" ");
  assert.equal(w[5], "0");
  assert.equal(Number(w[24 + 3]), Math.round(Math.PI * 1000));
  pose.yaw = 0.25 + 4 * Math.PI;
  assert.equal(Number(one(0, 0, pose, twoSamples).split(" ")[24 + 3]), 250);
});

test("request_caps_samples_at_64", () => {
  const many = Array.from({ length: 100 }, (_, i) => ({ base: [i / 1000, 1, 0], tip: [i / 1000, 2, 0] }));
  const w = one(0, 0, knownPose(), many).split(" ");
  assert.equal(w[8], "64");
  assert.equal(w.length, 9 + 6 * 64 + 1 + 2 + 42);
  const s = w.slice(9, 9 + 6 * 64).map(Number);
  assert.equal(s[0], 0, "keeps the first sample");
  assert.equal(s[6 * 63], 99, "keeps the last sample");
  for (let i = 1; i < 64; i++) assert.ok(s[6 * i] > s[6 * (i - 1)], "in order, none repeated");
});

// Removals at increasing distance along a sweep in +x.
const removal = (x) => ({ part: 0, x: 0, y: 0, z: 0, removed: true, p: [x, 1.5, 0] });
const pointOf = (c) => c.p;

test("held_changes_are_released_as_the_blade_reaches_them", () => {
  const q = Cut.pending();
  const [a, b, c] = [removal(0.2), removal(0.5), removal(0.8)];
  Cut.hold(q, [a, b, c]);
  assert.deepEqual(Cut.release(q, bladeAt(0.0), pointOf, 0.02), []);
  assert.deepEqual(Cut.release(q, bladeAt(0.1), pointOf, 0.02), []);
  assert.deepEqual(Cut.release(q, bladeAt(0.3), pointOf, 0.02), [a]); // passed between frames
  assert.deepEqual(Cut.release(q, bladeAt(0.45), pointOf, 0.02), []);
  assert.deepEqual(Cut.release(q, bladeAt(0.5), pointOf, 0.02), [b]);
  assert.deepEqual(Cut.release(q, bladeAt(0.7), pointOf, 0.02), []);
  assert.deepEqual(Cut.release(q, bladeAt(0.9), pointOf, 0.02), [c]);
  assert.deepEqual(Cut.flush(q), []);
});

test("changes_arriving_late_are_released_where_the_blade_has_been", () => {
  const q = Cut.pending();
  for (const x of [0, 0.3, 0.6]) Cut.release(q, bladeAt(x), pointOf, 0.02);
  const behind = removal(0.2), ahead = removal(0.8);
  Cut.hold(q, [behind, ahead]);
  // no new blade position (e.g. after the active stage): only the trail
  assert.deepEqual(Cut.release(q, null, pointOf, 0.02), [behind]);
  assert.deepEqual(Cut.release(q, bladeAt(0.9), pointOf, 0.02), [ahead]);
});

test("flush_returns_everything_left", () => {
  const q = Cut.pending();
  const near = removal(0.2), far = { part: 0, x: 0, y: 0, z: 0, removed: true, p: [5, 5, 5] };
  const crush = { part: 0, x: 1, y: 0, z: 0, removed: false, state: 1, p: [0.25, 1.5, 0] };
  const unplaced = { part: 99, x: 0, y: 0, z: 0, removed: true, p: null };
  Cut.hold(q, [near, far, crush, unplaced]);
  assert.deepEqual(Cut.release(q, bladeAt(0.3), pointOf, 0.02), []); // a single position, at 0.3
  assert.deepEqual(Cut.release(q, bladeAt(0.6), pointOf, 0.02), []); // swept 0.3 → 0.6
  assert.deepEqual(Cut.flush(q), [near, far, crush, unplaced]);
  assert.deepEqual(Cut.flush(q), []);
});

test("drop_discards", () => {
  const q = Cut.pending();
  Cut.hold(q, [removal(0.2), removal(5)]);
  Cut.release(q, bladeAt(0), pointOf, 0.02);
  Cut.drop(q);
  assert.deepEqual(Cut.release(q, bladeAt(1), pointOf, 0.02), []);
  assert.deepEqual(Cut.flush(q), []);
});

// A small voxel set: a torso voxel, and left-leg voxels above and below the knee.
function smallSet() {
  const set = Voxels.create();
  const part = (id) => rig.parts.findIndex((p) => p.id === id);
  Voxels.put(set, part("torso"), 3, 5, 2, 0, 0);
  Voxels.put(set, part("left-leg"), 0, -2, 0, 0, 0); // just below the hip
  Voxels.put(set, part("left-leg"), 1, -38, 0, 0, 0); // below the knee
  return set;
}

test("rigid_places_each_voxel_on_its_part_or_shin", () => {
  const set = smallSet();
  const body = Cut.rigid(set, skin, VOXEL);
  assert.equal(body.count, 3);
  const angles = Rig.zero(rig);
  angles["left-knee"][0] = 90;
  angles.torso[0] = 20;
  const root = { pos: [1, 0, 2], yaw: 0.6 };
  const bones = Rig.matrices(rig, root, angles);
  const world = Cut.place(body, bones);
  const voxels = Array.from(set.voxels.values());
  const shin = rig.bones.findIndex((b) => b.id === "left-shin");
  voxels.forEach((v, i) => {
    const bone = v.part === rig.parts.findIndex((p) => p.id === "left-leg") && v.y === -38 ? shin : v.part;
    const o = 16 * bone, l = [v.x * VOXEL, v.y * VOXEL, v.z * VOXEL];
    for (let r = 0; r < 3; r++) {
      const want = bones[o + r] * l[0] + bones[o + 4 + r] * l[1] + bones[o + 8 + r] * l[2] + bones[o + 12 + r];
      assert.ok(Math.abs(world[3 * i + r] - want) < 1e-5, `voxel ${i} axis ${r}`);
    }
    // and one change's point is the same
    const p = Cut.point(v, bones, skin, VOXEL);
    for (let r = 0; r < 3; r++) assert.ok(Math.abs(p[r] - world[3 * i + r]) < 1e-5);
  });
  // the voxel below the bent knee is not where the leg's own frame puts it
  const leg = 16 * rig.parts.findIndex((p) => p.id === "left-leg");
  const legY = bones[leg + 5] * -38 * VOXEL + bones[leg + 13];
  assert.ok(Math.abs(world[7] - legY) > 0.1, "below the knee follows the shin");
  assert.equal(Cut.point({ part: 200, x: 0, y: 0, z: 0 }, bones, skin, VOXEL), null);
});

test("flinch_leans_away_from_the_blow_and_fades", () => {
  const yaw = 0.6;
  const root = { pos: [0, 0, 0], yaw };
  const neck = rig.parts.findIndex((p) => p.id === "neck");
  const neckAt = (angles) => {
    const m = Rig.matrices(rig, root, Rig.clamp(rig, angles));
    return [m[16 * neck + 12], m[16 * neck + 13], m[16 * neck + 14]];
  };
  const still = neckAt(Rig.zero(rig));
  // a blow travelling toward the body's back, and one toward its left
  const front = [-Math.sin(yaw), 0, -Math.cos(yaw)], left = [-Math.cos(yaw), 0, Math.sin(yaw)];
  for (const dir of [front.map((v) => -v), left, [0.6 * left[0] + 0.8 * front[0], 0, 0.6 * left[2] + 0.8 * front[2]]]) {
    const f = Cut.flinch(1000, dir, yaw, 5000);
    const a = Cut.lean(f, 5000, Rig.zero(rig));
    const tilt = Math.hypot(a.torso[1], a.torso[2]);
    assert.ok(Math.abs(tilt - 15) < 1e-9, `capped at 15°: ${tilt}`);
    const moved = neckAt(a).map((v, i) => v - still[i]);
    const along = moved[0] * dir[0] + moved[2] * dir[2];
    assert.ok(along > 0.05, `the chest goes with the blow: ${along}`);
    assert.ok(Math.abs(moved[0] * dir[2] - moved[2] * dir[0]) < 0.25 * along, "and not much sideways");
  }
  // proportional below the cap; fades to nothing by 300 ms
  const f = Cut.flinch(50, left, yaw, 1000);
  const at = (t) => { const a = Cut.lean(f, t, Rig.zero(rig)); return Math.hypot(a.torso[1], a.torso[2]); };
  const big = Cut.flinch(100, left, yaw, 1000);
  const bigAt = Math.hypot(...Cut.lean(big, 1000, Rig.zero(rig)).torso.slice(1));
  assert.ok(at(1000) > 0 && at(1000) < 15 && Math.abs(bigAt - 2 * at(1000)) < 1e-9, "proportional");
  assert.ok(at(1150) < at(1100) && at(1100) < at(1000), "decays");
  assert.equal(at(1300), 0);
  assert.equal(at(2000), 0);
  // nothing absorbed, or no flinch at all, leaves the angles alone
  const a = Rig.zero(rig);
  a.torso[1] = 7;
  assert.equal(Cut.lean(Cut.flinch(0, left, yaw, 0), 10, a).torso[1], 7);
  assert.equal(Cut.lean(null, 10, a).torso[1], 7);
});

test("reach_covers_the_servers_grown_cube", () => {
  // the farthest corner of a 20 mm cube grown by 2 mm: (10 + 2) × √3 mm
  assert.ok(Math.abs(Cut.reach({ half_thickness_mm: 2 }, 20) - 0.012 * Math.sqrt(3)) < 1e-12);
  assert.ok(Math.abs(Cut.reach(null, 20) - 0.01 * Math.sqrt(3)) < 1e-12, "no weapon row: the cube alone");
  assert.ok(Math.abs(Cut.reach({ half_thickness_mm: -5 }, 20) - 0.01 * Math.sqrt(3)) < 1e-12, "never thinner than nothing");
});

// A block of 10 × 10 × 10 voxels, 20 mm apart, from the origin, as a placed
// body (what Cut.place fills); and each voxel's cell from its index.
const BLOCK = 10, STEP = 0.02;
function block() {
  const n = BLOCK * BLOCK * BLOCK, world = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    world[3 * i] = (i % BLOCK) * STEP;
    world[3 * i + 1] = (Math.floor(i / BLOCK) % BLOCK) * STEP;
    world[3 * i + 2] = Math.floor(i / (BLOCK * BLOCK)) * STEP;
  }
  return { count: n, world };
}
const cellOf = (i) => [i % BLOCK, Math.floor(i / BLOCK) % BLOCK, Math.floor(i / (BLOCK * BLOCK))];
// A vertical blade (y −0.5..0.5) at x, z, and a path of it from x0 to x1.
const vertical = (x, z) => ({ base: [x, -0.5, z], tip: [x, 0.5, z] });
const sweepX = (x0, x1, z, n) => Array.from({ length: n }, (_, i) => vertical(x0 + ((x1 - x0) * i) / (n - 1), z));
const REACH = Cut.reach({ half_thickness_mm: 2 }, 20); // 20.8 mm

test("preview_finds_the_voxels_in_the_blades_way", () => {
  // the blade sweeps x −0.1..0.1 at z 0.05: within 20.8 mm of it are the
  // voxels at z 0.04 and 0.06 (10 mm off), for x 0..0.1; x 0.12 is
  // hypot(20, 10) = 22.4 mm away, z 0.02 and 0.08 are 30 mm away
  const r = Cut.preview(sweepX(-0.1, 0.1, 0.05, 5), block(), REACH);
  const want = new Set();
  for (let i = 0; i < BLOCK ** 3; i++) {
    const [x, , z] = cellOf(i);
    if (x <= 5 && (z === 2 || z === 3)) want.add(i);
  }
  assert.equal(r.hits.length, want.size);
  assert.deepEqual(new Set(r.hits), want);
  // first-contact order: the blade travels +x, so x never goes back
  for (let k = 1; k < r.hits.length; k++) assert.ok(cellOf(r.hits[k])[0] >= cellOf(r.hits[k - 1])[0], `order at ${k}`);
  assert.equal(r.first, r.hits[0]);
  assert.equal(cellOf(r.first)[0], 0);
  // the other way round, the order turns round too
  const back = Cut.preview(sweepX(0.1, -0.1, 0.05, 5), block(), REACH);
  assert.deepEqual(new Set(back.hits), want);
  assert.equal(cellOf(back.first)[0], 5);
});

test("preview_is_empty_when_out_of_reach", () => {
  // 50 mm in front of the block's z = 0 face, across all of it
  const r = Cut.preview(sweepX(-0.1, 0.3, -0.05, 6), block(), REACH);
  assert.equal(r.hits.length, 0);
  assert.equal(r.first, -1);
  assert.equal(Cut.preview([], block(), REACH).first, -1);
  assert.equal(Cut.preview(sweepX(-0.1, 0.3, 0.05, 6), { count: 0, world: new Float32Array(0) }, REACH).first, -1);
  // a single sample: where it is
  assert.equal(Cut.preview([vertical(-0.05, 0.05)], block(), REACH).first, -1);
  assert.ok(Cut.preview([vertical(0.05, 0.05)], block(), REACH).first >= 0);
});

test("preview_respects_the_cap", () => {
  // across the whole block, at mid-depth: 10 × 10 × 2 voxels in its way
  const path = sweepX(-0.1, 0.3, 0.09, 6);
  const all = Cut.preview(path, block(), REACH, 1000);
  assert.equal(all.hits.length, 200);
  const some = Cut.preview(path, block(), REACH, 50);
  assert.equal(some.hits.length, 50);
  assert.deepEqual(Array.from(some.hits), Array.from(all.hits).slice(0, 50), "the first 50 met");
  assert.ok(Cut.preview(path, block(), REACH).hits.length <= Cut.PREVIEW_CAP, "a default cap");
});

let rnd = 7;
const random = () => { rnd = (rnd * 1664525 + 1013904223) >>> 0; return rnd / 4294967296; };

test("preview_matches_touches", () => {
  // random paths near the block: preview meets something exactly when the
  // contact test, run sample to sample as the frame loop does, would fire
  const body = block();
  let met = 0;
  for (let trial = 0; trial < 300; trial++) {
    const at = () => [random() * 0.6 - 0.2, random() * 0.6 - 0.2, random() * 0.6 - 0.2];
    const path = Array.from({ length: 2 + Math.floor(random() * 6) }, () => {
      const base = at(), d = [random() - 0.5, random() - 0.5, random() - 0.5], l = Math.hypot(...d) || 1;
      return { base, tip: base.map((v, k) => v + (0.3 * d[k]) / l) };
    });
    let fires = Cut.touches(path[0], body.world, REACH);
    for (let k = 1; k < path.length && !fires; k++) fires = Cut.firstTouch(path[k - 1], path[k], body.world, REACH) >= 0;
    const r = Cut.preview(path, body, REACH);
    assert.equal(r.first !== -1, fires, `trial ${trial}`);
    if (fires) met++;
  }
  assert.ok(met > 30 && met < 270, `both cases tried (${met} met)`);
});

// fixtures/clone.bin is one body snapshot frame in the server's wire format
// (kind u8 = 1, body u32 LE = 2, count u32 LE, then 6 bytes per voxel),
// captured from a running server: the clone as a fresh arena spawns it. To
// regenerate it, from an empty directory (so the store is fresh) run
// `PORT=18093 cargo run -p duel --manifest-path <repo>/Cargo.toml`, open a
// WebSocket to ws://127.0.0.1:18093/ws with binaryType "arraybuffer", and
// write out verbatim the payload of the first binary message whose bytes
// begin 1, 2 (the snapshot of body 2; it follows the scale, anatomy, tuning
// and arms text frames and body 1's snapshot).
function fixtureClone() {
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = window.Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return set;
}

test("preview_by_bone_meets_what_the_whole_scan_meets", () => {
  // performance pass, slice 6: the preview looks only at the bones whose
  // box a stretch of the path comes near; the same hits, in the same
  // order, the same first meeting, as scanning every voxel
  const body = Cut.rigid(fixtureClone(), skin, VOXEL);
  const weapons = [
    { contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 2 },
    { contact: "blunt", grip_mm: 300, blade_mm: 500, half_thickness_mm: 40 },
  ];
  let met = 0, tried = 0;
  for (let trial = 0; trial < 240; trial++) {
    const zero = Rig.zero(rig);
    for (const k in rig.joints) zero[k] = zero[k].map(() => (random() - 0.5) * 1.2);
    Cut.place(body, Rig.matrices(rig, { pos: [0, 0, 0], yaw: random() * 6.28 }, zero));
    const at = () => [random() * 3 - 1.5, random() * 2.4 - 0.2, random() * 3 - 1.5];
    const path = Array.from({ length: 2 + Math.floor(random() * 8) }, () => {
      const base = at(), d = [random() - 0.5, random() - 0.5, random() - 0.5], l = Math.hypot(...d) || 1;
      return { base, tip: base.map((v, k) => v + (0.9 * d[k]) / l) };
    });
    for (const reach of [Cut.reach(weapons[trial % 2], fixture.voxel_mm), 0.03]) {
      for (const cap of [Cut.PREVIEW_CAP, 1, 5000]) {
        Cut.previewWhole(true);
        const whole = Cut.preview(path, body, reach, cap);
        const wholeLand = Cut.landing(path, body, reach, cap);
        Cut.previewWhole(false);
        const byBone = Cut.preview(path, body, reach, cap);
        const byBoneLand = Cut.landing(path, body, reach, cap);
        assert.deepEqual(Array.from(byBone.hits), Array.from(whole.hits), `trial ${trial}`);
        assert.equal(byBone.first, whole.first);
        assert.equal(byBone.firstAt, whole.firstAt);
        assert.deepEqual(Array.from(byBoneLand.hits), Array.from(wholeLand.hits), `landing, trial ${trial}`);
        assert.equal(byBoneLand.firstAt, wholeLand.firstAt);
        tried++;
        if (whole.hits.length) met++;
      }
    }
  }
  assert.ok(met > tried / 10 && met < tried - tried / 10, `both cases tried (${met} of ${tried} met)`);
});

test("preview_benchmark", (t) => {
  const { Attack } = window;
  const body = Cut.rigid(fixtureClone(), skin, VOXEL);
  assert.ok(body.count > 5000, `a whole body (${body.count} voxels)`);
  Cut.place(body, Rig.matrices(rig, { pos: [0, 0, 4], yaw: 0 }, Rig.zero(rig)));
  const weapon = { contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 2 };
  const reach = Cut.reach(weapon, fixture.voxel_mm);
  const def = { windup_ms: 180, active_ms: 160, recover_ms: 260 };
  // the mean time of a preview in each of several batches: the fastest
  // batch is the cost, a slow one is a busy machine, unless it is very slow
  const time = (path) => {
    for (let i = 0; i < 50; i++) Cut.preview(path, body, reach); // warm up
    const batches = 8, runs = 50, means = [];
    let r;
    for (let b = 0; b < batches; b++) {
      const t0 = performance.now();
      for (let i = 0; i < runs; i++) r = Cut.preview(path, body, reach);
      means.push((performance.now() - t0) / runs);
    }
    return { ms: Math.min(...means), worst: Math.max(...means), hits: r.hits.length };
  };
  const out = {};
  for (const [name, z] of [["in reach", 2.9], ["out of reach", 1.5]]) {
    const root = { pos: [0, 0, z], yaw: Math.PI }; // facing the clone, along +z
    const angles = window.Motion.angles(rig, { pos: root.pos, yaw: root.yaw, speed: 0, stride: 0, air: 0, boost: 0, t: 0 });
    const swing = Attack.start(def, "light", "slash", 0, { pitch: 0 });
    out[name] = time(Attack.path(rig, root, angles, weapon, swing, 0, 16));
    t.diagnostic(`${name}: ${out[name].ms.toFixed(3)} ms per preview (slowest batch ${out[name].worst.toFixed(3)}), ${out[name].hits} voxels met`);
  }
  assert.ok(out["in reach"].hits > 0, "the near swing meets the clone");
  assert.equal(out["out of reach"].hits, 0, "the far one does not");
  for (const name in out) {
    assert.ok(out[name].ms < 0.5, `${name}: fastest batch ${out[name].ms} ms per preview`);
    assert.ok(out[name].worst < 5, `${name}: slowest batch ${out[name].worst} ms per preview`);
  }
});

test("replies_go_to_the_swing_that_sent_the_strike", () => {
  const q = Cut.replies();
  assert.equal(Cut.answered(q), null, "no strike sent: no swing to answer");
  Cut.sent(q, 3);
  Cut.sent(q, 4);
  assert.equal(Cut.answered(q), 3);
  assert.equal(Cut.answered(q), 4);
  assert.equal(Cut.answered(q), null);
  Cut.sent(q, 5);
  Cut.forget(q); // the socket closed: nothing will answer
  assert.equal(Cut.answered(q), null);
});

test("only_a_strike_error_answers_a_strike", () => {
  const q = Cut.replies();
  Cut.sent(q, 3);
  Cut.sent(q, 4);
  // an error from another request (a bad tuning value, say) answers no strike
  assert.equal(Cut.refused(q, "\"banana\" is not an integer"), null);
  assert.equal(Cut.refused(q, "unknown request \"strikes\""), null);
  assert.deepEqual(q.ids, [3, 4], "the queue is untouched");
  // a strike's refusal answers the oldest
  assert.equal(Cut.refused(q, "strike: body 1 cannot strike again for 880 ms"), 3);
  assert.deepEqual(q.ids, [4]);
  assert.equal(Cut.answered(q), 4);
  assert.equal(Cut.refused(q, "strike: too soon"), null, "nothing awaits a reply");
});

test("a reply to the test strike leaves the player's swing pending", () => {
  // the clone's test strike waits in the same queue under Mortal.TEST: the
  // replies come in the order the strikes were sent, whichever is first
  let q = Cut.replies();
  Cut.sent(q, 7);
  Cut.sent(q, Mortal.TEST);
  assert.equal(Cut.answered(q), 7, "the player's swing is answered first");
  assert.equal(Cut.answered(q), Mortal.TEST, "then the test strike");
  assert.equal(Cut.answered(q), null);
  q = Cut.replies();
  Cut.sent(q, Mortal.TEST);
  Cut.sent(q, 7);
  assert.equal(Cut.refused(q, "strike: body 2 cannot strike again for 300 ms"), Mortal.TEST, "the test strike's refusal is its own");
  assert.deepEqual(q.ids, [7], "the player's swing still awaits its reply");
  assert.equal(Cut.answered(q), 7);
});

test("a_late_stop_never_takes_the_blade_back", () => {
  // contact at u 0.4, stopped 500‰ into the rest of the stage: u 0.7
  assert.ok(Math.abs(Cut.stopAt(0.4, 500, 0.5) - 0.7) < 1e-12);
  // the blade is already at 0.85: it stops where it is
  assert.equal(Cut.stopAt(0.4, 500, 0.85), 0.85);
  assert.equal(Cut.stopAt(0.4, 5000, 0.5), 1, "per mille is capped at 1000");
});

test("preview_says_how_far_along_it_first_meets", () => {
  // samples at x −0.1, −0.05, 0, 0.05, 0.1; the block starts at x 0, met
  // 20.8 mm before it: between the second and third samples
  const r = Cut.preview(sweepX(-0.1, 0.1, 0.05, 5), block(), REACH);
  assert.ok(r.firstAt > 1 && r.firstAt < 2, `at ${r.firstAt}`);
  assert.equal(Cut.preview(sweepX(0.1, -0.1, 0.05, 5), block(), REACH).firstAt, 0, "met where it starts");
  assert.equal(Cut.preview(sweepX(-0.1, 0.3, -0.05, 6), block(), REACH).firstAt, Infinity, "never met");
});

test("path_distance_sees_between_samples", () => {
  // two samples 2 m apart: the point between them is 0.3 m from the blade's way
  const d = Cut.pathDistance([vertical(-1, 0), vertical(1, 0)], [0, 0, 0.3]);
  assert.ok(Math.abs(d - 0.3) < 0.03, `distance ${d}`);
  assert.ok(Math.abs(Cut.pathDistance([vertical(0, 0)], [0, 2, 0]) - 1.5) < 1e-9, "one sample: from the tip");
  assert.equal(Cut.pathDistance([], [0, 0, 0]), Infinity);
});

test("nearby_bodies_are_the_targets_nearest_first", () => {
  const path = sweepX(-1, 1, 0, 5);
  const bodies = [
    { id: 2, centre: [0, 0, 0.5], radius: 0.45 }, // 5 cm off
    { id: 1000, centre: [0.5, 0, 0.1], radius: 0.05 }, // 5 cm off as well, on the way
    { id: 1001, centre: [0, 0, 0.02], radius: 0.05 }, // crossed
    { id: 1002, centre: [0, 0, 1], radius: 0.1 }, // far
  ];
  assert.deepEqual(Cut.nearby(path, bodies, 0.06).map((b) => b.id), [1001, 2, 1000]);
  assert.deepEqual(Cut.nearby(path, bodies, 0.06, 2).map((b) => b.id), [1001, 2]);
  const many = Array.from({ length: 12 }, (_, i) => ({ id: 1000 + i, centre: [0, 0, i * 0.001], radius: 0.01 }));
  assert.equal(Cut.nearby(path, many, 0.02).length, 8, "at most 8");
});

test("nearby_culls_bodies_off_the_paths_box", () => {
  const path = sweepX(-1, 1, 0, 5);
  const bodies = [
    { id: 2, centre: [0, 0, 0.3], radius: 0.25 },
    { id: 1000, centre: [5, 0, 0], radius: 0.5 },
    { id: 1001, centre: [0, 3, 0], radius: 1 },
    { id: 1002, centre: [0, 0, 2.5], radius: 2.47 }, // big: its sphere reaches the path
  ];
  assert.deepEqual(Cut.nearby(path, bodies, 0.06).map((b) => b.id), [1002, 2]);
});

test("contact_span_says_which_stretch_of_the_blade_met_voxels", () => {
  // a blade from x = 0 to x = 1 at y = z = 0; voxels at x 0.3..0.5 on it and one far off
  const world = new Float32Array([0.3, 0, 0, 0.4, 0.01, 0, 0.5, 0, -0.01, 0.8, 0.5, 0]);
  const span = Cut.contactSpan({ base: [0, 0, 0], tip: [1, 0, 0] }, world, 4, 0.02);
  assert.ok(Math.abs(span.t0 - 0.3) < 1e-6 && Math.abs(span.t1 - 0.5) < 1e-6, JSON.stringify(span));
  assert.equal(Cut.contactSpan({ base: [0, 1, 0], tip: [1, 1, 0] }, world, 4, 0.02), null);
});

test("a_cut_finishes_as_the_blade_passes_once_answered", () => {
  // strike at 1000 ms; the active stage ends 150 ms after contact
  const c = { activeEnd: 1150, sentAt: 1000, replyAt: null };
  assert.equal(Cut.finishAt(c), 1000 + Cut.REVEAL_AFTER_MS, "no reply yet: the fallback");
  c.replyAt = 1040;
  assert.equal(Cut.finishAt(c), 1150, "answered: at the active stage's end");
  c.replyAt = 1300;
  assert.equal(Cut.finishAt(c), 1350, "answered late: just after the reply");
  assert.equal(Cut.finishAt({ activeEnd: 1150, sentAt: null, replyAt: null }), 1150, "nothing struck");
});

// --- a weapon moving live (the force model, slice 3) ---

test("a_live_moving_weapon_is_written_as_an_l_entry", () => {
  const targets = [{ body: 2, pose: knownPose() }];
  const plain = Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets);
  assert.equal(Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, [{ body: 2, state: { hand: "right", live: { base: [10, -20, 30], tip: [400, -500, 600] } } }]),
    `${plain} w 1 2 L 1 10 -20 30 400 -500 600`);
  assert.throws(() => Cut.request(1, "broadsword", "heavy", "backhand", 0, 0, 300, twoSamples, targets, [{ body: 2, state: { hand: "right", live: { base: [0, NaN, 0], tip: [0, 0, 0] } } }]), /travel/);
});
